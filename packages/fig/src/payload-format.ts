import type { FigDataHydrationEntry } from "./data.ts";
import type { Key } from "./element.ts";
import type {
  MetaResource,
  ModulePreloadResource,
  PreconnectResource,
  PreloadResource,
  ScriptResource,
  StylesheetResource,
  TitleResource,
} from "./resource.ts";

// Asset resources represented as descriptor data. Optional fields stay optional
// on the wire; omitted `undefined` values are part of the payload contract, not
// a serializer implementation detail. Delivery assets prepare eagerly at row
// arrival; document metadata stays attached to its owning decoded row until
// that row commits.
/** Describes serialized asset resource. */
export type SerializedAssetResource =
  | {
      crossorigin?: StylesheetResource["crossorigin"];
      href: string;
      kind: "stylesheet";
      media?: string;
      precedence?: string;
    }
  | {
      as: string;
      crossorigin?: PreloadResource["crossorigin"];
      fetchpriority?: PreloadResource["fetchpriority"];
      href?: string;
      imagesizes?: PreloadResource["imagesizes"];
      imagesrcset?: PreloadResource["imagesrcset"];
      kind: "preload";
      referrerpolicy?: PreloadResource["referrerpolicy"];
      type?: string;
    }
  | {
      crossorigin?: ModulePreloadResource["crossorigin"];
      fetchpriority?: ModulePreloadResource["fetchpriority"];
      href: string;
      kind: "modulepreload";
    }
  | {
      async?: boolean;
      crossorigin?: ScriptResource["crossorigin"];
      defer?: boolean;
      kind: "script";
      module?: boolean;
      src: string;
    }
  | {
      crossorigin?: PreconnectResource["crossorigin"];
      href: string;
      kind: "preconnect";
    }
  | {
      kind: "title";
      value: TitleResource["value"];
    }
  | {
      charset?: MetaResource["charset"];
      content?: MetaResource["content"];
      "http-equiv"?: MetaResource["http-equiv"];
      key?: string;
      kind: "meta";
      name?: MetaResource["name"];
      property?: MetaResource["property"];
    };

/** The `error` row value under the server's `onError` contract. */
export interface PayloadErrorValue {
  digest?: string;
  message?: string;
}

/**
 * Semantic payload row before the internal codec turns it into bytes.
 */
export type PayloadRow =
  | { for?: number; tag: "assets"; value: SerializedAssetResource[] }
  | {
      id: number;
      tag: "client";
      value: {
        id: string;
        assets?: SerializedAssetResource[];
        exportName?: string;
        ssr?: true;
      };
    }
  | { tag: "data"; value: PayloadDataHydrationEntry[] }
  | { id: number; tag: "error"; value: PayloadErrorValue }
  | { id: number; tag: "model"; value: PayloadModel };

/**
 * Transport-safe model value used inside internal payload rows. This is an
 * implementation format, not an application data format.
 */
export type PayloadModel =
  | null
  | boolean
  | number
  | string
  | PayloadModel[]
  | { [key: string]: PayloadModel };

// Only model arrays reserve their first slot. The lists inside container
// tuples are structural, so their first item is always ordinary user data.
export type PayloadElementModel = [
  "$",
  type:
    | string
    | ["$c", number]
    | ["$fragment"]
    | ["$activity"]
    | ["$suspense"]
    | ["$view-transition"],
  key: Key | null,
  props:
    | Record<string, PayloadModel>
    | PayloadObjectModel
    | PayloadReferenceModel
    | null,
  ...identity: [] | [id: number],
];

export type PayloadSpecialModel =
  | ["$l" | "$p", number]
  | Exclude<PayloadElementModel[1], string>
  | PayloadValueSpecialModel;

type PayloadObjectModel = ["$o", number, Record<string, PayloadModel>];
type PayloadReferenceModel = ["$r", number];

type PayloadValueSpecialModel =
  | ["$u"]
  | ["$n", "Infinity" | "-Infinity" | "-0" | "NaN"]
  | ["$b" | "$d" | "$s", string]
  | PayloadReferenceModel
  | PayloadObjectModel
  | ["$a" | "$t", number, PayloadModel[]]
  | ["$m", number, Array<[PayloadModel, PayloadModel]>]
  | ["$e", PayloadModel[]];

/** Describes payload data hydration entry. */
export type PayloadDataHydrationEntry = Omit<FigDataHydrationEntry, "value"> & {
  value: PayloadModel;
};

export interface PayloadCodec {
  /**
   * Opaque implementation id, e.g. "json2" or "binary". Fig checks this id at
   * transport boundaries; the encoded byte layout is not a public contract.
   */
  readonly id: string;
  readonly contentType: string;
  /**
   * Creates a streaming row decoder. The decoder calls `onRow` for each
   * complete semantic row. If `onRow` throws, the decoder must propagate that
   * error; when it can already see more complete sibling rows in the same
   * input chunk, it should process those siblings before rethrowing so
   * notifications already implied by earlier rows are not lost.
   */
  createDecoder(onRow: (row: PayloadRow) => void): PayloadRowDecoder;
  encodeRow(row: PayloadRow): Uint8Array;
}

export interface PayloadRowDecoder {
  decode(chunk: Uint8Array): void;
  flush(): void;
}

const textEncoder = new TextEncoder();

/**
 * Readable development-oriented codec: one JSON payload row per newline.
 */
export const jsonPayloadCodec: PayloadCodec = {
  id: "json2",
  contentType: "text/x-fig-payload; codec=json2; charset=utf-8",
  createDecoder(onRow) {
    return createJsonPayloadDecoder(onRow);
  },
  encodeRow(row) {
    return textEncoder.encode(`${JSON.stringify(row)}\n`);
  },
};

function createJsonPayloadDecoder(
  onRow: (row: PayloadRow) => void,
): PayloadRowDecoder {
  const decoder = new TextDecoder();
  let buffer = "";
  let searchStart = 0;

  function processBufferedLines(): void {
    let lineStart = 0;
    let firstError: unknown;

    for (;;) {
      const newlineIndex = buffer.indexOf("\n", searchStart);
      if (newlineIndex === -1) {
        searchStart = buffer.length;
        break;
      }
      try {
        processPayloadLine(buffer.slice(lineStart, newlineIndex), onRow);
      } catch (error) {
        firstError ??= error;
      }
      lineStart = newlineIndex + 1;
      searchStart = lineStart;
    }

    if (firstError !== undefined) {
      buffer = "";
      searchStart = 0;
      throw firstError;
    }
    if (lineStart > 0) {
      buffer = buffer.slice(lineStart);
      searchStart -= lineStart;
    }
  }

  return {
    decode(chunk) {
      buffer += decoder.decode(chunk, { stream: true });
      processBufferedLines();
    },
    flush() {
      buffer += decoder.decode();
      if (buffer.length > 0) {
        const line = buffer;
        buffer = "";
        searchStart = 0;
        processPayloadLine(line, onRow);
      }
    },
  };
}

function processPayloadLine(
  line: string,
  onRow: (row: PayloadRow) => void,
): void {
  if (line.length > 0) onRow(JSON.parse(line) as PayloadRow);
}

/**
 * Extract the codec id from a payload content-type header, or null when the
 * header carries no codec parameter.
 */
export function payloadCodecIdFromContentType(
  contentTypeHeader: string,
): string | null {
  const parts = contentTypeHeader.split(";").slice(1);
  for (const part of parts) {
    const [name, rawValue] = part.split("=");
    if (name.trim().toLowerCase() !== "codec") continue;
    const value = rawValue?.trim();
    if (value === undefined || value.length === 0) return null;
    return value.replace(/^"|"$/g, "");
  }
  return null;
}

/**
 * Throw when a response content-type declares a codec other than the one this
 * client decodes with. A missing header or codec parameter passes: transports
 * that strip content types stay usable, and mismatches still fail fast when
 * declared.
 */
export function assertPayloadCodecMatches(
  codec: PayloadCodec,
  contentTypeHeader: string | null,
): void {
  if (contentTypeHeader === null) return;
  const received = payloadCodecIdFromContentType(contentTypeHeader);
  if (received === null || received === codec.id) return;
  throw new Error(
    `Payload codec mismatch: producer used "${received}" but this client expects "${codec.id}".`,
  );
}

/** Decode an `error` row value into a digest-carrying Error. */
export function errorFromPayloadValue(value: PayloadErrorValue): Error & {
  digest?: string;
} {
  const error = new Error(value.message ?? "The server render failed.");
  return value.digest === undefined
    ? error
    : Object.assign(error, { digest: value.digest });
}

/** Describes payload graph encode context. */
export interface PayloadGraphEncodeContext {
  // Ids are dense and monotonic: id = position in `defined` + 1, so rollback
  // is popping the stack. A reverse id→object map would be redundant state.
  defined: object[];
  ids: WeakMap<object, number>;
  sortKeys?: boolean;
}

// Definitions precede references, including back edges in a cyclic graph.
// Stream rows share one table; each standalone value or data batch gets its own.
export class PayloadDecodeRefs {
  private readonly values: unknown[] = [undefined];

  define<T>(id: number, value: T, fill: (value: T) => void): T {
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error("Invalid Payload object id.");
    if (Object.hasOwn(this.values, id) && this.values[id] !== undefined)
      return this.values[id] as T;
    this.values[id] = value;
    try {
      fill(value);
      return value;
    } catch (error) {
      this.values[id] = undefined;
      throw error;
    }
  }

  read(id: number): unknown {
    if (
      !Number.isSafeInteger(id) ||
      !Object.hasOwn(this.values, id) ||
      this.values[id] === undefined
    ) {
      throw new Error(`Payload referenced unknown object id ${id}.`);
    }
    return this.values[id];
  }
}

/** Creates payload graph encode context. */
export function createPayloadGraphEncodeContext(): PayloadGraphEncodeContext {
  return { defined: [], ids: new WeakMap() };
}

/** Checks whether plain payload value. */
export function isPlainPayloadValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint" ||
    typeof value === "symbol"
  );
}

/**
 * Encode ordinary data values into PayloadModel. Server component references
 * such as Fig elements, promises, and client references are handled by the
 * payload renderer before ordinary values reach this helper.
 */
export function encodePayloadValue(value: unknown): PayloadModel {
  return encodePayloadValueWithGraph(value, createPayloadGraphEncodeContext());
}

/** Encodes payload value with graph. */
export function encodePayloadValueWithGraph(
  value: unknown,
  graph: PayloadGraphEncodeContext,
): PayloadModel {
  if (value === null) return null;
  if (value === undefined) return ["$u"];

  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return encodePayloadNumber(value);
  if (typeof value === "bigint") {
    return ["$b", value.toString()];
  }
  if (typeof value === "symbol") {
    const key = Symbol.keyFor(value);
    if (key === undefined) {
      throw new Error("Only global Symbol.for symbols can be serialized.");
    }
    return ["$s", key];
  }
  if (typeof value === "function") {
    throw new Error("Functions cannot be serialized into the payload.");
  }

  const encode = (child: unknown) => encodePayloadValueWithGraph(child, graph);
  if (Array.isArray(value)) {
    return serializePayloadArray(value, graph, encode);
  }
  if (value instanceof Date) {
    const json = value.toJSON();
    if (json === null) {
      throw new Error("Invalid Date values cannot be serialized.");
    }
    return ["$d", json];
  }
  if (value instanceof Map) {
    return serializePayloadMap(value, graph, ([key, item]) => [
      encode(key),
      encode(item),
    ]);
  }
  if (value instanceof Set) {
    return serializePayloadSet(value, graph, encode);
  }

  return serializePayloadPlainObject(value as object, graph, encode);
}

/** Serializes payload map. */
export function serializePayloadMap(
  value: Map<unknown, unknown>,
  graph: PayloadGraphEncodeContext,
  encodeEntry: (entry: [unknown, unknown]) => [PayloadModel, PayloadModel],
): PayloadModel {
  const id = definePayloadGraphElement(graph, value);
  if (typeof id !== "number") return id;
  return ["$m", id, Array.from(value, encodeEntry)];
}

/** Serializes payload set. */
export function serializePayloadSet(
  value: Set<unknown>,
  graph: PayloadGraphEncodeContext,
  encodeItem: (value: unknown) => PayloadModel,
): PayloadModel {
  const id = definePayloadGraphElement(graph, value);
  if (typeof id !== "number") return id;
  return ["$t", id, Array.from(value, encodeItem)];
}

/** Checkpoint payload graph. */
export function checkpointPayloadGraph(
  graph: PayloadGraphEncodeContext,
): number {
  return graph.defined.length;
}

/** Rollback payload graph. */
export function rollbackPayloadGraph(
  graph: PayloadGraphEncodeContext,
  checkpoint: number,
): void {
  while (graph.defined.length > checkpoint) {
    graph.ids.delete(graph.defined.pop() as object);
  }
}

/** Define payload graph element. */
export function definePayloadGraphElement(
  graph: PayloadGraphEncodeContext,
  value: object,
): number | PayloadReferenceModel {
  const existing = graph.ids.get(value);
  if (existing !== undefined) return ["$r", existing];
  const id = graph.defined.push(value);
  graph.ids.set(value, id);
  return id;
}

/** Serializes payload array. */
export function serializePayloadArray<T>(
  value: readonly T[],
  graph: PayloadGraphEncodeContext,
  encodeChild: (value: T) => PayloadModel,
): PayloadModel {
  const id = definePayloadGraphElement(graph, value);
  if (typeof id !== "number") return id;
  const items: PayloadModel[] = [];
  const length = value.length;
  for (let i = 0; i < length; i++) {
    items[i] = i in value ? encodeChild(value[i]) : ["$h"];
  }
  return ["$a", id, items];
}

/** Serializes payload plain object. */
export function serializePayloadPlainObject(
  value: object,
  graph: PayloadGraphEncodeContext,
  encodeChild: (value: unknown) => PayloadModel,
): PayloadModel {
  const id = definePayloadGraphElement(graph, value);
  if (typeof id !== "number") return id;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(
      `Cannot serialize ${prototype.constructor?.name ?? "object"} into the payload.`,
    );
  }
  const record = value as Record<string, unknown>;
  const encoded: Record<string, PayloadModel> = {};
  const keys = Object.keys(record);
  if (graph.sortKeys) keys.sort();
  for (const name of keys) {
    definePayloadProperty(encoded, name, encodeChild(record[name]));
  }
  return ["$o", id, encoded];
}

function encodePayloadNumber(value: number): number | PayloadSpecialModel {
  if (Number.isNaN(value)) return ["$n", "NaN"];
  if (value === Infinity) return ["$n", "Infinity"];
  if (value === -Infinity) return ["$n", "-Infinity"];
  if (Object.is(value, -0)) return ["$n", "-0"];
  return value;
}

/** Decode a fresh model, consuming its arrays and records in place. */
export function decodePayloadValue(model: PayloadModel): unknown {
  return createValueDecoder()(model);
}

function createValueDecoder(): (model: PayloadModel) => unknown {
  const refs = new PayloadDecodeRefs();
  function decode(model: PayloadModel): unknown {
    if (model === null || typeof model !== "object") return model;
    if (!Array.isArray(model)) return decodePayloadRecord(model, decode);
    return isPayloadSpecialModel(model)
      ? decodePayloadValueTag(model, refs, decode)
      : decodePayloadArray(model, decode);
  }
  return decode;
}

export function isPayloadSpecialModel(
  model: PayloadModel[],
): model is PayloadElementModel | PayloadSpecialModel {
  return typeof model[0] === "string" && model[0].startsWith("$");
}

export function decodePayloadValueTag(
  model: PayloadSpecialModel | PayloadElementModel,
  refs: PayloadDecodeRefs,
  decodeChild: (model: PayloadModel) => unknown,
): unknown {
  switch (model[0]) {
    case "$a":
      return refs.define(model[1], model[2], (items) =>
        decodePayloadArray(items, decodeChild),
      );
    case "$b":
      return BigInt(model[1]);
    case "$d":
      return new Date(model[1]);
    case "$e":
      return decodePayloadArray(model[1], decodeChild);
    case "$m":
      return refs.define(model[1], new Map(), (value) => {
        for (const [key, item] of model[2]) {
          value.set(decodeChild(key), decodeChild(item));
        }
      });
    case "$n":
      return Number(model[1]);
    case "$o":
      return refs.define(model[1], model[2], (record) =>
        decodePayloadRecord(record, decodeChild),
      );
    case "$r":
      return refs.read(model[1]);
    case "$t":
      return refs.define(model[1], new Set(), (value) => {
        for (const item of model[2]) value.add(decodeChild(item));
      });
    case "$s":
      return Symbol.for(model[1]);
    case "$u":
      return undefined;
    default:
      throw new Error(`Unknown Payload value tag ${model[0]}.`);
  }
}

export function decodePayloadArray(
  items: PayloadModel[],
  decodeChild: (model: PayloadModel) => unknown,
): unknown[] {
  const decoded: unknown[] = items;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (Array.isArray(item) && item[0] === "$h") {
      // Restore the hole without shifting later indices or changing length.
      Reflect.deleteProperty(decoded, i);
    } else {
      decoded[i] = decodeChild(item);
    }
  }
  return decoded;
}

export function decodePayloadRecord(
  value: Record<string, PayloadModel>,
  decodeChild: (model: PayloadModel) => unknown,
): Record<string, unknown> {
  for (const name in value) {
    if (!Object.hasOwn(value, name)) continue;
    const raw = value[name];
    if (raw === null || typeof raw !== "object") continue;
    const decoded = decodeChild(raw);
    if (decoded !== raw) definePayloadProperty(value, name, decoded);
  }
  return value;
}

// "__proto__" must go through defineProperty so a hostile payload key defines
// an own property instead of mutating the prototype chain via the setter
// path; every other key gets the identical own data property from plain
// assignment at a fraction of the cost (this is the decode inner loop).
export function definePayloadProperty(
  target: Record<string, unknown>,
  name: string,
  value: unknown,
): void {
  if (name === "__proto__") {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      value,
      writable: true,
    });
    return;
  }
  target[name] = value;
}

/** Encodes payload data entries. */
export function encodePayloadDataEntries(
  entries: readonly FigDataHydrationEntry[],
): PayloadDataHydrationEntry[] {
  const graph = createPayloadGraphEncodeContext();
  return entries.map((entry) => ({
    ...entry,
    value: encodePayloadValueWithGraph(entry.value, graph),
  }));
}

/** Decodes payload data entries. */
export function decodePayloadDataEntries(
  entries: readonly PayloadDataHydrationEntry[],
): FigDataHydrationEntry[] {
  const decode = createValueDecoder();
  return entries.map((entry) => ({
    ...entry,
    value: decode(entry.value),
  }));
}
