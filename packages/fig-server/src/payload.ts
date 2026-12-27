/**
 * Server-side encoding APIs for Fig's server-component payload.
 *
 * @module
 */
import {
  type AwaitedFigNode,
  type FigAssetResource,
  type FigAssetResourceList,
  type FigClientReference,
  type FigContext,
  type FigElement,
  type FigNode,
  Fragment,
  isValidElement,
  type Props,
} from "@bgub/fig";
import {
  assetResourceDestination,
  attachThenableRetry,
  checkpointPayloadGraph,
  clientOnlyHostBehavior,
  createRendererDataStore,
  createPayloadGraphEncodeContext,
  type DataStore,
  type DataStoreEntrySnapshot,
  definePayloadGraphElement,
  definePayloadProperty,
  describeInvalidChild,
  encodeJsonPayloadRow,
  encodePayloadDataEntries,
  encodePayloadValueWithGraph,
  isActivity,
  isAssets,
  isClientReference,
  isContext,
  isErrorBoundary,
  isPlainPayloadValue,
  isPortal,
  isSuspense,
  isThenable,
  isViewTransition,
  jsonPayloadCodec,
  normalizeDataResourceKey,
  type PayloadElementModel,
  type PayloadGraphEncodeContext,
  type PayloadModel,
  type PayloadRow,
  type PayloadSpecialModel,
  type RenderDispatcher,
  readThenable,
  rollbackPayloadGraph,
  serializePayloadArray,
  serializePayloadMap,
  serializePayloadPlainObject,
  serializePayloadSet,
  type SerializedAssetResource,
  setCurrentDataStore,
  setCurrentDispatcher,
  type Thenable,
} from "@bgub/fig/internal";
import { assetList, PayloadAssets } from "./payload-assets.ts";
import {
  type ContextValues,
  type StackFrame,
  cloneContextValues,
  createStaticDispatcher,
  type Deferred,
  deferred,
  noLane,
  noop,
  serverErrorPayload,
  streamFlowBlocked,
  streamHighWaterMark,
  withContextValue,
} from "./shared.ts";
import {
  imagePreloadFromHostProps,
  suppressesImagePreloads,
} from "./image-preloads.ts";
import type { ServerErrorInfo, ServerErrorPayload } from "./types.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** Describes payload render result. */
export interface PayloadRenderResult {
  allReady: Promise<void>;
  contentType: string;
  stream: ReadableStream<Uint8Array>;
}

/** Describes payload component. */
export type PayloadComponent = (
  props: Props & { children?: FigNode },
) => FigNode;

/** Describes payload render options. */
export interface PayloadRenderOptions {
  clientReferenceAssets?: (metadata: { id: string }) => FigAssetResourceList;
  componentAssets?: (
    type: PayloadComponent,
  ) => FigAssetResourceList | undefined;
  /**
   * Encoded bytes the result stream buffers before row flushing pauses until
   * the consumer reads (rendering itself never pauses; encoded rows wait
   * queued). Defaults to 65536; values below 1 are clamped to 1.
   */
  highWaterMark?: number;
  signal?: AbortSignal;
  /**
   * Decides what crosses the wire when a server render throws, mirroring the
   * HTML renderer's contract: the returned payload is authoritative. Without
   * a handler, development includes the error message and production sends
   * an empty payload.
   */
  onError?: (
    error: unknown,
    info: ServerErrorInfo,
  ) => ServerErrorPayload | undefined;
}

class PayloadRequestCancelledError extends Error {
  constructor() {
    super("Payload request cancelled.");
    this.name = "PayloadRequestCancelledError";
  }
}

type PayloadRequest = {
  allReady: Deferred<void>;
  assets: PayloadAssets;
  cleanupAbortListener: (() => void) | null;
  clientReferenceRows: Map<string, number>;
  componentAssets: PayloadRenderOptions["componentAssets"];
  controller: ReadableStreamDefaultController<Uint8Array> | null;
  dataStore: DataStore<object, null>;
  emittedDataKeys: Set<string>;
  // Keys this render read. Only these (and the opted-in dependencies their
  // loads ensured) become data rows, so any new read path must record its
  // keys here or its entries silently stop streaming.
  readDataKeys: Set<string>;
  graph: PayloadGraphEncodeContext;
  nextRowId: number;
  nextUseId: number;
  onError: PayloadRenderOptions["onError"];
  pendingDataSnapshots: Map<string, DataStoreEntrySnapshot>;
  pendingTasks: number;
  pingedTasks: Task[];
  queuedRows: Uint8Array[];
  // Reentrancy guard: enqueueing inside flushRows can synchronously invoke
  // the stream's pull handler, which must not restart the drain — queuedRows
  // is spliced only after the loop, so a reentrant pass would re-enqueue the
  // same rows.
  flushingRows: boolean;
  closed: boolean;
  workScheduled: boolean;
};

type Task = {
  contextValues: ContextValues;
  id: number;
  imagePreloadsSuppressed: boolean;
  stack: StackFrame | null;
} & TaskValue;

type TaskValue =
  | { kind: "node"; value: FigNode }
  | { kind: "node-promise"; value: Thenable<AwaitedFigNode> }
  | { kind: "promise"; value: Thenable };

type RenderFrame = {
  contextValues: ContextValues;
  // Built lazily on the first function component; reused for the whole task
  // (the dispatcher reads context through the frame, so it stays current).
  dispatcher: RenderDispatcher | null;
  // Assets discovered during this attempt whose owning row is not yet known.
  // Assets rows carry `for` — the row id whose reveal depends on them — and
  // the owner is only decided at scope exit: a subtree that completes keeps
  // its assets with the enclosing row, while one that suspends or fails takes
  // the assets discovered inside it to its outlined row. Scope exits happen
  // within the same synchronous attempt, so buffering costs no wire latency.
  pendingAssets: SerializedAssetResource[];
  // Whether the row is data, which cannot hold assets. The elements in it hold
  // what they declare instead.
  data: boolean;
  // What the current element in data declared, delivered before or not.
  heldAssets: FigAssetResource[] | null;
  request: PayloadRequest;
  imagePreloadsSuppressed: boolean;
  stack: StackFrame | null;
};

const errorStacks = new WeakMap<object, StackFrame>();
type TreePropMode = "children" | "suspense" | null;
type OutlineKind = "lazy" | "promise";
type PayloadOutline = ["$l" | "$p", number];

/** Renders to payload stream. */
export function renderToPayloadStream(
  node: FigNode,
  options: PayloadRenderOptions = {},
): PayloadRenderResult {
  throwIfAborted(options.signal);

  const pendingDataSnapshots = new Map<string, DataStoreEntrySnapshot>();
  const request: PayloadRequest = {
    allReady: deferred<void>(),
    assets: new PayloadAssets(options.clientReferenceAssets),
    cleanupAbortListener: null,
    clientReferenceRows: new Map(),
    componentAssets: options.componentAssets,
    controller: null,
    dataStore: createRendererDataStore<object, null>({
      getLane: noLane,
      onEntryChange: (entry: DataStoreEntrySnapshot) => {
        pendingDataSnapshots.set(entry.canonicalKey, entry);
      },
      schedule: noop,
    }),
    emittedDataKeys: new Set(),
    graph: createPayloadGraphEncodeContext(),
    nextRowId: 1,
    nextUseId: 0,
    onError: options.onError,
    pendingDataSnapshots,
    readDataKeys: new Set(),
    pendingTasks: 0,
    pingedTasks: [],
    queuedRows: [],
    flushingRows: false,
    closed: false,
    workScheduled: false,
  };
  // allReady also rejects through the stream when a consumer cancels (the
  // normal client-disconnect path); the pre-attached no-op handler keeps it
  // from becoming an unhandled rejection for callers that do not await it
  // (await-ers still observe the rejection).
  void request.allReady.promise.catch(noop);

  request.pingedTasks.push(
    createTask(
      request,
      0,
      { kind: "node", value: node },
      new Map(),
      false,
      null,
    ),
  );

  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        request.controller = controller;
        flushRows(request);
      },
      pull() {
        // The consumer drained below the high-water mark: resume flushing
        // rows that queued while the flow was blocked.
        flushRows(request);
      },
      cancel(reason) {
        abortPayloadRequest(request, reason);
      },
    },
    new ByteLengthQueuingStrategy({
      highWaterMark: streamHighWaterMark(options.highWaterMark),
    }),
  );

  const signal = options.signal;
  if (signal !== undefined) {
    const abortListener = () => abortPayloadRequest(request, signal.reason);
    signal.addEventListener("abort", abortListener, { once: true });
    request.cleanupAbortListener = () => {
      signal.removeEventListener("abort", abortListener);
      request.cleanupAbortListener = null;
    };
  }

  scheduleWork(request);

  return {
    allReady: request.allReady.promise,
    contentType: jsonPayloadCodec.contentType,
    stream,
  };
}

function createTask(
  request: PayloadRequest,
  id: number,
  value: TaskValue,
  contextValues: ContextValues,
  imagePreloadsSuppressed: boolean,
  stack: StackFrame | null,
): Task {
  request.pendingTasks += 1;
  return { contextValues, id, imagePreloadsSuppressed, stack, ...value };
}

function performWork(request: PayloadRequest): void {
  if (request.closed) return;

  const tasks = request.pingedTasks;
  request.pingedTasks = [];

  for (const task of tasks) retryTask(request, task);

  flushRows(request);
}

function retryTask(request: PayloadRequest, task: Task): void {
  const graphCheckpoint = checkpointPayloadGraph(request.graph);
  const frame: RenderFrame = {
    // Tasks already capture a context snapshot when outlined. Provider
    // mutation is balanced, so retries can use that snapshot directly.
    contextValues: task.contextValues,
    data: false,
    dispatcher: null,
    heldAssets: null,
    pendingAssets: [],
    request,
    imagePreloadsSuppressed: task.imagePreloadsSuppressed,
    stack: task.stack,
  };

  try {
    let value: PayloadModel;
    switch (task.kind) {
      case "node":
        value = serializeNode(task.value, frame);
        break;
      case "node-promise":
        value = serializeNode(readThenable(task.value), frame);
        break;
      case "promise": {
        const resolved = readThenable(task.value);
        frame.data = !isValidElement(resolved);
        value = serializeValue(resolved, frame);
        break;
      }
    }
    flushFrameAssets(frame, task.id);
    emitDataRows(request);
    emitRow(
      request,
      frame.data
        ? { id: task.id, tag: "model", value }
        : { id: task.id, tag: "model", node: true, value },
    );
    finishTask(request);
  } catch (error) {
    // No model row was published for this attempt, so its ids cannot be referenced.
    rollbackPayloadGraph(request.graph, graphCheckpoint);
    if (isThenable(error)) {
      // The retry re-discovers nothing already deduped by request.assets, so
      // this attempt's assets must ship now; the task still settles into id.
      flushFrameAssets(frame, task.id);
      const ping = () => pingTask(request, task);
      attachThenableRetry(error, ping);
      return;
    }

    flushFrameAssets(frame, task.id);
    emitRow(request, {
      id: task.id,
      tag: "error",
      value: errorRowPayload(request, error, task.stack),
    });
    finishTask(request);
  }
}

function finishTask(request: PayloadRequest): void {
  request.pendingTasks -= 1;
  if (request.pendingTasks === 0) request.allReady.resolve(undefined);
}

function emitDataRows(request: PayloadRequest): void {
  if (request.pendingDataSnapshots.size === 0) return;
  const keys: string[] = [];

  for (const snapshot of request.pendingDataSnapshots.values()) {
    // Stream only settled values. A "refreshing" entry exposes a transient stale
    // value while its background refresh is in flight; emitting it would mark the
    // key emitted forever and permanently suppress the fresh value. Skipping it
    // lets the entry stream once its refresh settles.
    if (!snapshot.hasValue || snapshot.status === "refreshing") continue;

    // Keep dependency-only snapshots available in case a later task reads
    // them directly without changing their cached value.
    if (!request.readDataKeys.has(snapshot.canonicalKey)) continue;
    keys.push(snapshot.canonicalKey);
  }

  // Each key, including opted-in sources a read's load ensured, is emitted once;
  // the resource's transfer rule decides what crosses.
  const entries = request.dataStore.snapshotKeys(keys).filter((entry) => {
    const key = normalizeDataResourceKey(entry.key);
    // A transfer that returns undefined must stay pending: its live state
    // can become transferable before a later task reads it again.
    request.pendingDataSnapshots.delete(key);
    if (request.emittedDataKeys.has(key)) return false;
    request.emittedDataKeys.add(key);
    return true;
  });

  if (entries.length > 0) {
    emitRow(request, { tag: "data", value: encodePayloadDataEntries(entries) });
  }
}

function flushFrameAssets(frame: RenderFrame, rowId: number): void {
  if (frame.pendingAssets.length === 0) return;
  const value = frame.pendingAssets;
  frame.pendingAssets = [];
  emitRow(frame.request, { for: rowId, tag: "assets", value });
}

function declareAssets(frame: RenderFrame, value: unknown): void {
  frame.request.assets.append(value, frame.pendingAssets);
  frame.heldAssets?.push(...assetList(value));
}

// Takes the assets that a subtree declared since a checkpoint, because its
// content moves to another row.
function takeAssets(
  frame: RenderFrame,
  pending: number,
  held: number | undefined,
): SerializedAssetResource[] {
  if (held !== undefined) frame.heldAssets!.length = held;
  return frame.pendingAssets.splice(pending);
}

function createPayloadDispatcher(frame: RenderFrame): RenderDispatcher {
  const dispatcher = createStaticDispatcher({
    contextValues: frame.contextValues,
    externalStoreError:
      "useSyncExternalStore requires getServerSnapshot during payload render.",
    readBrowser() {
      throw new Error(
        "readBrowser cannot be used during payload render: serialized components do not run in the browser. Move browser-only behavior into a client reference.",
      );
    },
    readPromise: readThenable,
    readData(resource, args) {
      frame.request.readDataKeys.add(
        normalizeDataResourceKey(resource.key(...args)),
      );
      return frame.request.dataStore.readData(resource, args);
    },
    useId() {
      const id = `fig-pl-${frame.request.nextUseId.toString(32)}`;
      frame.request.nextUseId += 1;
      return id;
    },
    updateError: "State updates are not allowed during payload render.",
  });

  // Serialized components are render-only: they never re-run on the client,
  // so state, effects, and interactivity are meaningless there — dev throws
  // at first use instead of silently freezing initial state into the wire.
  // Reads stay server-safe: readContext/readData/readPromise,
  // useMemo, useId, and useSyncExternalStore's getServerSnapshot path (a
  // read, not a subscription — the static dispatcher already requires it).
  if (__DEV__) {
    const throwClientApi = (hook: string) => (): never => {
      throw new Error(
        `${hook} cannot be used during payload render: serialized components are render-only. Move state, effects, and interactivity into a client reference.`,
      );
    };
    dispatcher.useState = throwClientApi("useState");
    dispatcher.useOptimistic = throwClientApi("useOptimistic");
    dispatcher.useActionState = throwClientApi("useActionState");
    dispatcher.useTransition = throwClientApi("useTransition");
    dispatcher.useStableEvent = throwClientApi("useStableEvent");
    dispatcher.useReactive = throwClientApi("useReactive");
    dispatcher.useBeforePaint = throwClientApi("useBeforePaint");
    dispatcher.useBeforeLayout = throwClientApi("useBeforeLayout");
  }

  return dispatcher;
}

function serializeNode(node: FigNode, frame: RenderFrame): PayloadModel {
  if (Array.isArray(node)) {
    return serializeTreeArray(node, frame);
  }

  if (node === null || node === undefined || typeof node === "boolean") {
    return node === undefined ? ["$u"] : node;
  }

  if (typeof node === "string") return node;
  if (typeof node === "number")
    return encodePayloadValueWithGraph(node, frame.request.graph);

  if (isPortal(node)) return null;
  if (isValidElement(node)) return serializeElement(node, frame, false);
  if (isThenable(node)) {
    return outlineTask(
      frame,
      { kind: "node-promise", value: node },
      "promise",
      node,
    );
  }

  throw invalidChildError(node);
}

function serializeNodeOrLazy(
  node: FigNode,
  frame: RenderFrame,
  preserveElementIdentity = false,
): PayloadModel {
  if (typeof node === "string" || node === null || typeof node === "boolean")
    return node;
  const graphCheckpoint = checkpointPayloadGraph(frame.request.graph);
  const assetCheckpoint = frame.pendingAssets.length;
  const heldCheckpoint = frame.heldAssets?.length;
  try {
    if (!isValidElement(node)) return serializeNode(node, frame);
    return serializeElement(node, frame, preserveElementIdentity);
  } catch (error) {
    rollbackPayloadGraph(frame.request.graph, graphCheckpoint);
    // Assets discovered inside this subtree belong to the outlined row, not
    // the enclosing one: gating the enclosing row would hold the whole tree's
    // reveal on stylesheets only the hole's content needs.
    const scopedAssets = takeAssets(frame, assetCheckpoint, heldCheckpoint);
    if (isThenable(error)) {
      return outlineTask(
        frame,
        { kind: "node", value: node },
        "lazy",
        error,
        scopedAssets,
      );
    }
    return outlineError(frame, error, scopedAssets);
  }
}

function serializeElement(
  element: FigElement,
  frame: RenderFrame,
  preserveIdentity: boolean,
): PayloadModel {
  const type = element.type;

  if (typeof type === "string") {
    return serializeHostElement(element, type, frame, preserveIdentity);
  }

  if (type === Fragment) {
    return serializeElementModel(
      element,
      ["$fragment"],
      frame,
      preserveIdentity,
      "children",
    );
  }

  if (isClientReference(type)) {
    const clientId = emitClientReference(frame.request, type);
    return serializeElementModel(
      element,
      ["$c", clientId],
      frame,
      preserveIdentity,
    );
  }

  if (isContext(type)) {
    return serializeContextProvider(type, element.props, frame);
  }

  if (isAssets(type)) {
    return serializeAssets(element.props, frame);
  }

  if (isSuspense(type)) {
    return serializeElementModel(
      element,
      ["$suspense"],
      frame,
      preserveIdentity,
      "suspense",
    );
  }

  if (isErrorBoundary(type)) {
    return serializeNode(element.props.children, frame);
  }

  if (isActivity(type)) {
    return serializeElementModel(
      element,
      ["$activity"],
      frame,
      preserveIdentity,
      "children",
    );
  }

  if (isViewTransition(type)) {
    return serializeElementModel(
      element,
      ["$view-transition"],
      frame,
      preserveIdentity,
      "children",
    );
  }

  if (typeof type === "function") {
    return serializeFunctionComponent(type, element.props, frame);
  }

  throw new Error("Unsupported Fig element type during payload render.");
}

function serializeHostElement(
  element: FigElement,
  type: string,
  frame: RenderFrame,
  preserveIdentity: boolean,
): PayloadModel {
  const preload = imagePreloadFromHostProps(
    type,
    element.props,
    frame.imagePreloadsSuppressed,
  );
  if (preload !== null) {
    frame.request.assets.append(preload, frame.pendingAssets);
  }

  if (frame.imagePreloadsSuppressed || !suppressesImagePreloads(type)) {
    return serializeElementModel(
      element,
      type,
      frame,
      preserveIdentity,
      "children",
    );
  }
  frame.imagePreloadsSuppressed = true;
  try {
    return serializeElementModel(
      element,
      type,
      frame,
      preserveIdentity,
      "children",
    );
  } finally {
    frame.imagePreloadsSuppressed = false;
  }
}

function serializeElementModel(
  element: FigElement,
  type: PayloadElementModel[1],
  frame: RenderFrame,
  preserveIdentity: boolean,
  treeProps: TreePropMode = null,
): PayloadElementModel | ["$r", number] {
  const id = preserveIdentity
    ? definePayloadGraphElement(frame.request.graph, element)
    : undefined;
  if (typeof id === "object") return id;
  const props = serializeProps(
    element.props,
    frame,
    treeProps,
    typeof type === "string",
  );
  return id === undefined
    ? ["$", type, element.key, props]
    : ["$", type, element.key, props, id];
}

function serializeFunctionComponent(
  type: PayloadComponent,
  props: Props,
  frame: RenderFrame,
): PayloadModel {
  const assetCheckpoint = frame.pendingAssets.length;
  const heldCheckpoint = frame.heldAssets?.length;
  declareAssets(frame, frame.request.componentAssets?.(type));
  frame.dispatcher ??= createPayloadDispatcher(frame);
  const previousDispatcher = setCurrentDispatcher(frame.dispatcher);
  const previousDataStore = setCurrentDataStore(frame.request.dataStore);
  const previousStack = frame.stack;
  if (__DEV__ || frame.request.onError !== undefined) {
    frame.stack = { name: type.name || "Anonymous", parent: previousStack };
  }

  try {
    if (
      __DEV__ &&
      "$$typeof" in type &&
      type.$$typeof === Symbol.for("fig.data-resource")
    ) {
      throw new Error(
        "Payload components cannot be rendered inside Payload. Render the underlying server component directly, or mount separate Payload components from the client tree.",
      );
    }
    const result = type(props);
    if (isThenable(result)) {
      const scopedAssets = takeAssets(frame, assetCheckpoint, heldCheckpoint);
      return outlineTask(
        frame,
        { kind: "node-promise", value: result },
        "promise",
        result,
        scopedAssets,
      );
    }
    return serializeNode(result, frame);
  } catch (error) {
    recordErrorStack(error, frame.stack);
    throw error;
  } finally {
    frame.stack = previousStack;
    setCurrentDataStore(previousDataStore);
    setCurrentDispatcher(previousDispatcher);
  }
}

function serializeContextProvider(
  context: FigContext<unknown>,
  props: Props,
  frame: RenderFrame,
): PayloadModel {
  return withContextValue(frame.contextValues, context, props.value, () =>
    serializeNode(props.children, frame),
  );
}

function serializeAssets(props: Props, frame: RenderFrame): PayloadModel {
  // Buffered, not emitted: the owning row id is decided at scope exit (see
  // RenderFrame.pendingAssets). Dedupe happens here, so a retried subtree
  // does not re-buffer assets an earlier attempt already shipped.
  declareAssets(frame, props.assets);
  return serializeNode(props.children, frame);
}

function serializeProps(
  props: Props,
  frame: RenderFrame,
  treeProps: TreePropMode,
  hostElement = false,
): Record<string, PayloadModel> {
  const clientOnlyBehavior = hostElement
    ? clientOnlyHostBehavior(props)
    : undefined;
  if (clientOnlyBehavior !== undefined) {
    throw new Error(
      `Client-only host behavior from ${clientOnlyBehavior} cannot be ` +
        "serialized in a payload; move it into a client reference.",
    );
  }

  const value: Record<string, PayloadModel> = {};
  for (const name in props) {
    if (!Object.hasOwn(props, name)) continue;
    // A host `mix` already resolved into these props at element creation;
    // the marker itself holds descriptors (functions) and stays server-side.
    // Component `mix` props still serialize (and fail loudly on functions).
    if (hostElement && name === "mix") continue;
    const child = props[name];
    if (
      typeof child === "string" ||
      child === null ||
      typeof child === "boolean"
    ) {
      definePayloadProperty(value, name, child);
      continue;
    }
    const isTreeProp =
      treeProps !== null &&
      (name === "children" ||
        (treeProps === "suspense" && name === "fallback"));
    definePayloadProperty(
      value,
      name,
      isTreeProp
        ? serializeTreeProp(child, frame)
        : serializeValue(child, frame),
    );
  }
  return value;
}

function serializeTreeProp(value: FigNode, frame: RenderFrame): PayloadModel {
  if (Array.isArray(value)) return serializeTreeArray(value, frame);
  return serializeNodeOrLazy(value, frame);
}

function serializeTreeArray(
  value: FigNode[],
  frame: RenderFrame,
): PayloadModel[] {
  // Flat lists keep holes as null on the wire. Flattening turns them into
  // explicit undefined children, including holes before the first nested list.
  const serialized: PayloadModel[] = [];
  const length = value.length;
  let nested = false;
  for (let i = 0; i < length; i++) {
    if (Array.isArray(value[i])) {
      nested = true;
      break;
    }
  }
  if (nested) {
    appendTreeArray(value, frame, serialized);
  } else {
    for (let i = 0; i < length; i++) {
      serialized[i] = i in value ? serializeNodeOrLazy(value[i], frame) : null;
    }
  }
  // Escape after flattening and rendering: a component can produce slot zero.
  const first = serialized[0];
  return typeof first === "string" && first.charCodeAt(0) === 36
    ? ["$e", serialized]
    : serialized;
}

// Payload flattens nested child arrays without dropping empty children or
// merging text; the client performs normal child collection after decoding.
function appendTreeArray(
  children: FigNode[],
  frame: RenderFrame,
  output: PayloadModel[],
): void {
  for (const child of children) {
    if (Array.isArray(child)) appendTreeArray(child, frame, output);
    else output.push(serializeNodeOrLazy(child, frame));
  }
}

function serializeValue(value: unknown, frame: RenderFrame): PayloadModel {
  // Scalar values return from the shared encoder before any graph access, so
  // reusing the request graph here is free (no per-value context allocation).
  if (isPlainPayloadValue(value)) {
    return encodePayloadValueWithGraph(value, frame.request.graph);
  }

  if (isClientReference(value)) {
    return ["$c", emitClientReference(frame.request, value)];
  }

  if (isValidElement(value)) {
    return frame.data && frame.heldAssets === null
      ? serializeDataElement(value, frame)
      : serializeNodeOrLazy(value, frame, true);
  }
  if (isPortal(value)) return null;
  if (isThenable(value)) {
    return outlineTask(frame, { kind: "promise", value }, "promise", value);
  }
  if (typeof value === "function") {
    throw new Error("Functions cannot be passed to client references.");
  }

  if (typeof value === "object" && value !== null) {
    if (value instanceof Date) {
      return encodePayloadValueWithGraph(value, frame.request.graph);
    }
    if (value instanceof Map) {
      return serializePayloadMap(value, frame.request.graph, ([key, item]) => [
        serializeValue(key, frame),
        serializeValue(item, frame),
      ]);
    }
    if (value instanceof Set) {
      return serializePayloadSet(value, frame.request.graph, (item) =>
        serializeValue(item, frame),
      );
    }

    if (Array.isArray(value)) {
      return serializePayloadArray(value, frame.request.graph, (item) =>
        serializeValue(item, frame),
      );
    }

    return serializePayloadPlainObject(value, frame.request.graph, (child) =>
      serializeValue(child, frame),
    );
  }

  throw new Error(`Cannot serialize ${typeof value} into the payload.`);
}

// The row still delivers and gates the assets, but its data must decode as it
// is. So the element holds them, including any that another row delivered:
// otherwise its shape would depend on what else the page declares.
function serializeDataElement(
  element: FigElement,
  frame: RenderFrame,
): PayloadModel {
  const checkpoint = frame.pendingAssets.length;
  const held: FigAssetResource[] = [];
  frame.heldAssets = held;
  let model: PayloadModel;
  try {
    model = serializeNodeOrLazy(element, frame, true);
  } finally {
    frame.heldAssets = null;
  }
  if (held.length === 0) return model;

  // The row has no use for metadata, which only its owner publishes.
  const pending = frame.pendingAssets.splice(checkpoint);
  frame.pendingAssets.push(
    ...pending.filter(
      (resource) =>
        assetResourceDestination(resource as FigAssetResource) === "stream",
    ),
  );
  const assets: SerializedAssetResource[] = [];
  new PayloadAssets().append(held, assets);
  const holder: PayloadElementModel = [
    "$",
    ["$assets"],
    element.key,
    { assets: assets as unknown as PayloadModel, children: model },
  ];
  // Later references to the element must resolve to the one with the assets.
  if (Array.isArray(model) && model[0] === "$" && model.length === 5) {
    holder.push(model.pop() as number);
  }
  return holder;
}

function outlineTask(
  frame: RenderFrame,
  value: TaskValue,
  referenceKind: OutlineKind,
  wakeable: Thenable,
  scopedAssets: SerializedAssetResource[] = [],
): PayloadSpecialModel {
  const request = frame.request;
  const outline = createOutline(request, referenceKind, scopedAssets);
  const task = createTask(
    request,
    outline[1],
    value,
    cloneContextValues(frame.contextValues),
    frame.imagePreloadsSuppressed,
    stackForError(wakeable, frame.stack),
  );

  const ping = () => pingTask(request, task);
  attachThenableRetry(wakeable, ping);

  return outline;
}

function outlineError(
  frame: RenderFrame,
  error: unknown,
  scopedAssets: SerializedAssetResource[],
): PayloadSpecialModel {
  const request = frame.request;
  const outline = createOutline(request, "lazy", scopedAssets);
  // Assets first so a decoder that drops gates on error rows sees the row
  // order it expects; the assets still preload even though the row failed.
  emitRow(request, {
    id: outline[1],
    tag: "error",
    value: errorRowPayload(request, error, frame.stack),
  });
  return outline;
}

function createOutline(
  request: PayloadRequest,
  kind: OutlineKind,
  assets: SerializedAssetResource[],
): PayloadOutline {
  const outline: PayloadOutline = [
    kind === "lazy" ? "$l" : "$p",
    request.nextRowId++,
  ];
  if (assets.length > 0) {
    emitRow(request, { for: outline[1], tag: "assets", value: assets });
  }
  return outline;
}

// The onError return value is authoritative, like the HTML renderer's
// reportBoundaryError: message crosses the wire only when the handler says
// so. Without a handler, development keeps the real message for debugging
// (payload errors never re-execute on the client, so the wire is the only
// surface) and production sends an empty payload.
function errorRowPayload(
  request: PayloadRequest,
  error: unknown,
  stack: StackFrame | null,
): ServerErrorPayload {
  return serverErrorPayload(
    error,
    stackForError(error, stack),
    request.onError,
  );
}

function recordErrorStack(error: unknown, stack: StackFrame | null): void {
  if (stack === null) return;
  if (typeof error !== "object" || error === null) return;
  if (!errorStacks.has(error)) errorStacks.set(error, stack);
}

function stackForError(
  error: unknown,
  fallback: StackFrame | null,
): StackFrame | null {
  if (typeof error !== "object" || error === null) return fallback;
  return errorStacks.get(error) ?? fallback;
}

function clientReferenceExportName(id: string): string | undefined {
  const hashIndex = id.lastIndexOf("#");
  if (hashIndex === -1) return undefined;
  return id.slice(hashIndex + 1) || undefined;
}

function emitClientReference(
  request: PayloadRequest,
  reference: FigClientReference,
): number {
  const existing = request.clientReferenceRows.get(reference.id);
  if (existing !== undefined) return existing;

  // Resolve assets BEFORE reserving the row id and recording the mapping. A lazy
  // resource thunk (bundler-manifest resolution) may throw; reserving first would
  // leave a row id mapped but never emitted, so a later retry returns the cached
  // id and the client suspends on a chunk that never arrives. Resolving first
  // lets the throw propagate as an ordinary serialization error with no poisoned
  // mapping, so the reference can be retried cleanly.
  const assets = request.assets.serializeClientReference(reference);
  const value: Extract<PayloadRow, { tag: "client" }>["value"] = {
    id: reference.id,
  };
  // Kept when empty: the decoder must know that the reference declares assets.
  if (assets !== undefined) value.assets = assets;
  // The "<module>#<export>" authoring convention is split here, once, so the
  // wire is self-describing and the client never string-parses ids.
  const exportName = clientReferenceExportName(reference.id);
  if (exportName !== undefined) value.exportName = exportName;
  if (reference.ssr !== undefined) value.ssr = true;
  const id = request.nextRowId++;
  request.clientReferenceRows.set(reference.id, id);
  emitRow(request, {
    id,
    tag: "client",
    value,
  });
  return id;
}

function emitRow(request: PayloadRequest, row: PayloadRow): void {
  request.queuedRows.push(encodeJsonPayloadRow(row));
  flushRows(request);
}

function pingTask(request: PayloadRequest, task: Task): void {
  if (request.closed) return;
  request.pingedTasks.push(task);
  scheduleWork(request);
}

function scheduleWork(request: PayloadRequest): void {
  // Many thenables settling in one tick ping many tasks; one performWork
  // pass drains them all, so schedule at most one.
  if (request.workScheduled) return;
  request.workScheduled = true;
  queueMicrotask(() => {
    request.workScheduled = false;
    performWork(request);
  });
}

function flushRows(request: PayloadRequest): void {
  if (request.controller === null || request.closed) return;
  if (request.flushingRows) return;

  request.flushingRows = true;
  try {
    // Row-granular gating: rows already encode one complete wire row each,
    // so stopping between rows keeps every chunk parse-safe for consumers
    // that interleave per chunk.
    let flushed = 0;
    while (
      flushed < request.queuedRows.length &&
      !streamFlowBlocked(request.controller)
    ) {
      request.controller.enqueue(request.queuedRows[flushed]);
      flushed += 1;
    }
    if (flushed === request.queuedRows.length) request.queuedRows.length = 0;
    else if (flushed > 0) {
      request.queuedRows = request.queuedRows.slice(flushed);
    }
  } finally {
    request.flushingRows = false;
  }

  // Deliberately not conditioned on flow: close() only marks the end of the
  // queue, so a full queue with no rows left to write still closes here.
  if (request.pendingTasks === 0 && request.queuedRows.length === 0) {
    request.closed = true;
    request.cleanupAbortListener?.();
    try {
      request.dataStore.dispose();
    } catch (error) {
      request.controller.error(error);
      return;
    }
    request.controller.close();
  }
}

function closeWithError(request: PayloadRequest, error: unknown): void {
  if (request.closed) return;
  request.cleanupAbortListener?.();
  request.closed = true;
  try {
    request.dataStore.dispose();
  } catch {
    // Preserve the failure that caused teardown; disposal already ran cleanup.
  }
  request.allReady.reject(error);
  request.controller?.error(error);
}

function abortPayloadRequest(request: PayloadRequest, reason?: unknown): void {
  closeWithError(request, reason ?? new PayloadRequestCancelledError());
}

function invalidChildError(value: unknown): Error {
  return new Error(
    `Invalid Fig child in payload render: ${describeInvalidChild(value)}.`,
  );
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new PayloadRequestCancelledError();
}
