/**
 * Client-side decoding and reference types for Fig's server-component payload.
 *
 * @module
 */
import type { FigDataHydrationEntry } from "./data.ts";
import {
  Activity,
  Assets,
  type AwaitedFigNode,
  createElement,
  type ElementType,
  FigElementSymbol,
  type FigNode,
  Fragment,
  type Key,
  type Props,
  Suspense,
  ViewTransition,
} from "./element.ts";
import { readPromise } from "./hooks.ts";
import {
  createPayloadClientReferenceResolver,
  type PayloadClientReference,
  type PayloadClientReferenceResolver,
  type ElementDelivery,
  holdAssets,
  noAssets,
  elementDelivery,
  resolveClientComponent,
  type ResolveClientReference,
} from "./payload-client-reference.ts";
import {
  decodePayloadArray,
  decodePayloadDataEntries,
  decodePayloadRecord,
  decodePayloadValueTag,
  errorFromPayloadValue,
  isPayloadSpecialModel,
  jsonPayloadCodec,
  PayloadDecodeRefs,
  type PayloadElementModel,
  type PayloadModel,
  type PayloadRow,
  type PayloadSpecialModel,
  type SerializedAssetResource,
} from "./payload-format.ts";
import {
  assetResourceDestination,
  type FigAssetResource,
  isFigAssetResource,
} from "./resource.ts";
import { isThenable, trackThenable } from "./thenables.ts";

export {
  createPayloadClientReferenceResolver,
  type PayloadClientReference,
  type PayloadClientReferenceResolver,
  type ResolveClientReference,
};

/** Describes payload decode completion. */
export type PayloadDecodeCompletion =
  | { status: "aborted" }
  | { status: "complete" }
  | { status: "failed"; error: unknown };

/** Describes payload decode options. */
export interface PayloadDecodeOptions {
  /**
   * Receives decoded `data` rows for hydration into a data store. The
   * capability itself is expected to be generation-guarded and to ignore
   * entries after its caller loses authority.
   */
  hydrate?: (entries: readonly FigDataHydrationEntry[]) => void;
  /**
   * Observes every outlined hole rejection — an `error` row or a stream
   * failure stranding referenced rows, before or after the root fulfills.
   * Abort cancellation is excluded. Called once per rejected hole; the
   * observer is never awaited and cannot break decoding.
   */
  onHoleError?: (error: unknown) => unknown;
  /**
   * Observes the end of ingestion: called exactly once when the stream
   * settles as complete, failed, or aborted. Post-root failures reject the
   * holes they strand, but a failure with no pending slot is otherwise
   * invisible — this is the hook for reporting it. The callback is never
   * awaited, and its exceptions and rejections are swallowed, so an
   * observer cannot block or break decode teardown.
   */
  onStreamDone?: (result: PayloadDecodeCompletion) => unknown;
  /**
   * Called with delivery asset resources as soon as their rows arrive
   * (e.g. fig-dom's insertAssetResources). A returned promise gates the
   * reveal of only the content that declared a dependency on those assets;
   * gate settlement — fulfilled or rejected — releases the reveal, so a
   * failed asset never blocks content.
   */
  prepareAssets?: (
    assets: readonly FigAssetResource[],
  ) => void | PromiseLike<void>;
  /**
   * Retains delivery asset dependencies as `assets(...)` declarations on
   * their decoded owners. Document metadata is always retained because its
   * owner may mutate the document only when it commits. Server document
   * renderers enable this option to retain delivery assets too.
   */
  retainAssets?: boolean;
  /**
   * Resolves client-reference rows to components. A plain function keeps
   * identity for components it returns directly: asynchronously resolved
   * references decode to per-decode wrappers and remount on re-decode. A stateful resolver
   * (created by `createPayloadClientReferenceResolver`) keeps every
   * resolvable reference's identity stable across the decodes sharing it.
   */
  resolveClientReference?: ResolveClientReference;
  signal?: AbortSignal;
}

class PayloadDecodeAbortedError extends Error {
  constructor(reason?: unknown) {
    super(
      "Payload decode aborted.",
      reason === undefined ? undefined : { cause: reason },
    );
    this.name = "PayloadDecodeAbortedError";
  }
}

/**
 * Decode a payload row stream. The returned promise resolves with the
 * decoded root FigNode as soon as the root row decodes (and rejects only
 * when the stream fails before producing a root value, or with the root
 * row's own error); decoding continues in the background, filling outlined
 * holes as their rows arrive. Post-root failures reject the holes they
 * strand and report through `onStreamDone`. Aborting `options.signal`
 * ignores remaining rows and rejects unresolved holes with an internal
 * cancellation reason.
 */
export function decodePayloadStream(
  stream: ReadableStream<Uint8Array>,
  options: PayloadDecodeOptions = {},
): Promise<AwaitedFigNode> {
  const { signal } = options;
  const chunks = new Map<number, DecodeChunk>();
  const refs = new PayloadDecodeRefs();
  // Assets and reveal gates declared for a row that has not arrived yet.
  const deliveries = new Map<number, RowDelivery>();
  // Reveals arrived rows still waiting on asset gates.
  const gated = new Set<() => void>();
  const reader = stream.getReader();
  const rowDecoder = jsonPayloadCodec.createDecoder(handleRow);
  const root = getChunk(0);
  let done = false;

  function abort(): void {
    // Gates may never settle. Reveal what arrived instead of waiting.
    for (const reveal of gated) reveal();
    if (done) return;
    const error = new PayloadDecodeAbortedError(signal!.reason);
    void reader.cancel(error).catch(noop);
    finish({ status: "aborted" }, error);
  }

  async function ingest(): Promise<void> {
    try {
      for (;;) {
        const result = await reader.read();
        if (done) return;
        if (result.done) break;
        rowDecoder.decode(result.value);
      }
      rowDecoder.flush();
      // The server closes the stream only after every outlined row has
      // been written, so any unresolved reference is truncation.
      for (const chunk of chunks.values()) {
        if (!chunk.arrived)
          throw new Error(
            "Payload stream ended before all referenced rows arrived.",
          );
      }
      finish({ status: "complete" });
    } catch (error) {
      if (done) return;
      void reader.cancel(error).catch(noop);
      finish({ status: "failed", error }, error);
    }
  }

  function finish(result: PayloadDecodeCompletion, error?: unknown): void {
    for (const chunk of chunks.values()) {
      if (!chunk.arrived) rejectChunk(chunk, error);
    }
    // An observer of those rejections can abort, which finishes first.
    if (done) return;
    done = true;
    // No more rows can reference this graph. Drop partial definitions on
    // failure as well as completed ones retained by lazy holes.
    refs.clear();
    stopListening();
    notifyObserver(options.onStreamDone, result);
  }

  // Keep the abort listener while arrived chunks still wait on asset gates
  // so aborting after EOF still releases them.
  function stopListening(): void {
    if (done && gated.size === 0) signal?.removeEventListener("abort", abort);
  }

  function handleRow(row: PayloadRow): void {
    if (done) return;

    switch (row.tag) {
      case "model": {
        const chunk = getChunk(row.id);
        const delivery = takeDelivery(row.id);
        const decoded = decodeModel(row.value);
        // Rendered content always gets the element, even if it holds nothing.
        // What this decode retains must not change the shape of the tree: useId
        // depends on it, and a refresh would remount the content.
        // Data stays as it is, and its elements hold their own assets.
        const wrap = (value: unknown) =>
          row.node === true
            ? holdAssets(delivery?.assets, value as FigNode)
            : value;
        const settle = () => {
          if (!isThenable(decoded)) {
            settleChunk(chunk, "fulfilled", wrap(decoded));
            return;
          }
          // Wait for the content itself. Otherwise the shape would depend on
          // whether it arrived before this row was read.
          chunk.awaits = getChunk((row.value as ["$p", number])[1]);
          for (let next = chunk.awaits; next; next = next.awaits!) {
            if (next !== chunk) continue;
            chunk.awaits = undefined;
            rejectChunk(
              chunk,
              new Error("Payload rows wait for each other in a cycle."),
            );
            return;
          }
          decoded.then(
            (value) => settleChunk(chunk, "fulfilled", wrap(value)),
            (error) => settleChunk(chunk, "rejected", error),
          );
        };
        chunk.arrived = true;
        if (!delivery?.gates.length) {
          settle();
          return;
        }
        const reveal = () => {
          if (!gated.delete(reveal)) return;
          settle();
          stopListening();
        };
        gated.add(reveal);
        void Promise.all(delivery.gates).then(reveal);
        return;
      }
      case "client": {
        const chunk = getChunk(row.id);
        const { id, exportName, ssr } = row.value;
        const reference: PayloadClientReference = { id };
        if (exportName !== undefined) reference.exportName = exportName;
        if (ssr === true) reference.ssr = true;
        const assets = decodeAssetResources(row.value.assets);
        if (assets.length > 0) reference.assets = assets;
        const retained = retainedAssets(assets);
        const gate = prepareAssets(assets);
        const delivery =
          retained.length > 0 || gate !== undefined
            ? { assets: retained, gate }
            : null;
        // The resolver can abort the decode, which must still reject this chunk.
        const component = resolveClientComponent(
          options.resolveClientReference,
          reference,
          row.value.assets !== undefined,
        );
        chunk.arrived = true;
        chunk.client = { delivery };
        settleChunk(chunk, "fulfilled", component);
        return;
      }
      case "error":
        // Reveal-gating a failure is pointless; drop any gates aimed here.
        takeDelivery(row.id);
        rejectChunk(getChunk(row.id), errorFromPayloadValue(row.value));
        return;
      case "data":
        options.hydrate?.(decodePayloadDataEntries(row.value));
        return;
      case "assets": {
        const assets = decodeAssetResources(row.value);
        const gate = prepareAssets(assets);
        if (row.for === undefined) return;
        const delivery = takeDelivery(row.for) ?? { assets: [], gates: [] };
        deliveries.set(row.for, delivery);
        delivery.assets.push(...retainedAssets(assets));
        if (gate !== undefined) delivery.gates.push(gate);
      }
    }
  }

  function takeDelivery(id: number): RowDelivery | undefined {
    const delivery = deliveries.get(id);
    deliveries.delete(id);
    return delivery;
  }

  // Never rejects and never blocks content on a failed asset: a rejected
  // prepareAssets result (or synchronous throw) settles the gate.
  function prepareAssets(
    assets: readonly FigAssetResource[],
  ): Promise<void> | undefined {
    const delivery = assets.filter(
      (resource) => assetResourceDestination(resource) === "stream",
    );
    if (delivery.length === 0) return undefined;
    try {
      const result = options.prepareAssets?.(delivery);
      if (!isThenable(result)) return undefined;
      const gate = Promise.resolve(result).then(noop, noop);
      trackThenable(gate);
      return gate;
    } catch {
      return undefined;
    }
  }

  function retainedAssets(
    assets: readonly FigAssetResource[],
  ): readonly FigAssetResource[] {
    if (options.retainAssets === true) return assets;
    const retained = assets.filter(
      (resource) => assetResourceDestination(resource) === "head",
    );
    return retained.length > 0 ? retained : noAssets;
  }

  function getChunk(id: number): DecodeChunk {
    let chunk = chunks.get(id);
    if (chunk === undefined) {
      chunk = {
        arrived: false,
        promise: null,
        settle: null,
        status: "pending",
        value: undefined,
      };
      chunks.set(id, chunk);
    }
    return chunk;
  }

  function rejectChunk(chunk: DecodeChunk, error: unknown): void {
    chunk.arrived = true;
    if (chunk.status !== "pending") return;
    settleChunk(chunk, "rejected", error);
    if (chunk !== root && !(error instanceof PayloadDecodeAbortedError)) {
      notifyObserver(options.onHoleError, error);
    }
  }

  function decodeModel(model: PayloadModel): unknown {
    if (model === null || typeof model !== "object") return model;
    if (!Array.isArray(model)) return decodePayloadRecord(model, decodeModel);
    return isPayloadSpecialModel(model)
      ? decodeSpecialModel(model)
      : decodePayloadArray(model, decodeModel);
  }

  function decodeSpecialModel(
    model: PayloadElementModel | PayloadSpecialModel,
  ): unknown {
    switch (model[0]) {
      case "$": {
        const type = model[1];
        const raw = model[3];
        const key = model[2] ?? null;
        // A freshly parsed JSON record cannot be shared or have a custom prototype.
        if (
          typeof type === "string" &&
          model[4] === undefined &&
          raw !== null &&
          typeof raw === "object" &&
          !Array.isArray(raw) &&
          !Object.hasOwn(raw, "key")
        ) {
          return {
            $$typeof: FigElementSymbol,
            type,
            key,
            props: decodePayloadRecord(raw, decodeModel),
          };
        }
        const element: DecodingElement = {
          $$typeof: FigElementSymbol,
          type:
            typeof type === "string" ? type : decodeElementType(type, chunks),
          key,
          props: raw ?? {},
        };
        // Register before walking props so a descendant can refer to this element.
        if (model[4] !== undefined) {
          return refs.define(model[4], element, (value) =>
            decodeElementProps(value, model),
          );
        }
        decodeElementProps(element, model);
        return element;
      }
      case "$l":
        // Abort and truncation must also reject holes that were never read.
        return createElement(PayloadHole, { chunk: getChunk(model[1]) });
      case "$p":
        return chunkPromise(getChunk(model[1]));
      case "$c":
      case "$activity":
      case "$assets":
      case "$fragment":
      case "$suspense":
      case "$view-transition":
        return decodeElementType(model, chunks);
      default:
        return decodePayloadValueTag(model, refs, decodeModel);
    }
  }

  function decodeElementProps(
    element: DecodingElement,
    model: PayloadElementModel,
  ): void {
    const raw = model[3];
    const decoded = decodeModel(raw ?? null) ?? {};
    const prototype = Object.getPrototypeOf(decoded);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(
        "Invalid Payload element props. Expected a plain object.",
      );
    }
    // Only graph definitions and references can share props. Delivery gates
    // belong to individual elements, so give each one its own props identity.
    let props: Props = Array.isArray(raw) ? { ...decoded } : decoded;
    if (Object.hasOwn(props, "key")) {
      const { key, ...rest } = props;
      if (element.key === null && key !== undefined) element.key = key;
      props = rest;
    }
    element.props = props;
    if (element.type === Assets) {
      props.assets = retainedAssets(
        decodeAssetResources(props.assets as SerializedAssetResource[]),
      );
    }
    const type = model[1];
    if (typeof type !== "string" && type[0] === "$c") {
      const delivery = chunks.get(type[1])!.client!.delivery;
      if (delivery !== null) elementDelivery.set(props, delivery);
    }
  }

  void ingest();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  return chunkPromise(root) as Promise<AwaitedFigNode>;
}

interface DecodeChunk {
  // The chunk's row has been ingested (decoded or rejected); reveal may still
  // be waiting on an asset gate. Truncation and abort reject only chunks
  // whose rows never arrived.
  arrived: boolean;
  // The row this one resolves to, while it waits.
  awaits?: DecodeChunk;
  // Client rows only. `delivery` is null when the row declared no assets.
  client?: { delivery: ElementDelivery | null };
  // Materialized lazily: most rows settle synchronously at arrival and are
  // only ever read through value, so eagerly allocating a promise and
  // its controls per row would be waste.
  promise: Promise<unknown> | null;
  settle: (() => void) | null;
  status: "pending" | "fulfilled" | "rejected";
  // The decoded value, or the error of a rejected chunk.
  value: unknown;
}

interface RowDelivery {
  assets: FigAssetResource[];
  gates: Promise<void>[];
}

type DecodingElement = {
  $$typeof: symbol;
  key: Key | null;
  props: Props;
  type: ElementType<any>;
};

const noop = (): void => undefined;

function notifyObserver<T>(
  observer: ((value: T) => unknown) | undefined,
  value: T,
): void {
  try {
    const result = observer?.(value);
    if (isThenable(result)) void Promise.resolve(result).then(noop, noop);
  } catch {
    // Observers cannot break decode teardown or create unhandled rejections.
  }
}

function decodeAssetResources(
  serialized: readonly SerializedAssetResource[] = [],
): FigAssetResource[] {
  return serialized.filter(isFigAssetResource);
}

function settleChunk(
  chunk: DecodeChunk,
  status: "fulfilled" | "rejected",
  value: unknown,
): void {
  if (chunk.status !== "pending") return;
  chunk.awaits = undefined;
  chunk.status = status;
  chunk.value = value;
  chunk.settle?.();
}

// Materializes (and registers with the thenable registry) on first access:
// a settled chunk becomes an already-settled promise, a pending one gets
// live resolvers that settleChunk drives.
function chunkPromise(chunk: DecodeChunk): Promise<unknown> {
  if (chunk.promise === null) {
    chunk.promise = new Promise((resolve, reject) => {
      chunk.settle = () =>
        (chunk.status === "fulfilled" ? resolve : reject)(chunk.value);
      if (chunk.status !== "pending") chunk.settle();
    });
    trackThenable(chunk.promise);
  }
  return chunk.promise;
}

function decodeElementType(
  type: Exclude<PayloadElementModel[1], string>,
  chunks: Map<number, DecodeChunk>,
): ElementType<any> {
  if (Array.isArray(type)) {
    if (
      type[0] === "$c" &&
      type.length === 2 &&
      Number.isSafeInteger(type[1])
    ) {
      const chunk = chunks.get(type[1]);
      if (chunk?.status !== "fulfilled") {
        throw new Error(
          `Payload model referenced client row ${type[1]} before it arrived.`,
        );
      }
      if (!chunk.client)
        throw new Error("Invalid Payload element type. Expected a client row.");
      return chunk.value as ElementType<any>;
    }
    if (type.length === 1) {
      switch (type[0]) {
        case "$activity":
          return Activity;
        case "$assets":
          return Assets;
        case "$fragment":
          return Fragment;
        case "$suspense":
          return Suspense;
        case "$view-transition":
          return ViewTransition;
      }
    }
  }
  throw new Error("Invalid Payload element type.");
}

function PayloadHole({ chunk }: { chunk: DecodeChunk }): FigNode {
  if (chunk.status === "rejected") throw chunk.value;
  return (
    chunk.status === "pending" ? readPromise(chunkPromise(chunk)) : chunk.value
  ) as FigNode;
}
