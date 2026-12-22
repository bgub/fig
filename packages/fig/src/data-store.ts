import {
  type DataRefreshResult,
  type DataResource,
  type DataResourceKey,
  type DataResourceKeyInput,
  type DataResourceLoadContext,
  type DataResourceLoader,
  type DataResourceWatchContext,
  type DataResourceWatcher,
  type DataStore,
  DataStoreControllerSymbol,
  type DataStoreControllerState,
  type DataStoreEntrySnapshot,
  type DataStoreHost,
  dataResourceKeysForError,
  defineLoadContextCapabilities,
  type FigDataEntryStatus,
  type FigDataHydrationEntry,
  type FigDataReads,
  type FigDataStoreController,
  type FigDataStoreFactory,
  type FigDataStoreHandle,
  type FigDataStoreOptions,
  isMissingCapability,
  isObjectLike,
  markDataResourceError,
  resolveCurrentDataStore,
  withDataStore,
} from "./data.ts";
import { readBrowser } from "./hooks.ts";
import { isThenable } from "./thenables.ts";

declare const __FIG_DEV__: boolean | undefined;

/**
 * Describes data resource options. `TForm` is inferred from `transfer` and
 * types the `transferred` value `load` receives.
 */
export interface DataResourceOptions<
  TArgs extends unknown[],
  TValue,
  TForm = unknown,
> {
  key: (...args: TArgs) => DataResourceKey;
  debugArgs?: (...args: TArgs) => DataResourceKeyInput;
  equals?: (previous: TValue, next: TValue) => boolean;
  inactiveRetentionMs?: number;
  load?: DataResourceLoader<TArgs, TValue, TForm>;
  // Returning `undefined` sends nothing.
  transfer?: false | ((value: TValue) => TForm | undefined);
  watch?: DataResourceWatcher<TArgs, TValue>;
}

interface Entry<Owner extends object> {
  canonicalKey: string;
  // The load that produced `value` (null when hydrated or watch-published) —
  // retained after settlement so loaders streaming into their value (e.g.
  // payload holes) learn when a successor publishes, server hydration replaces
  // them, the entry evicts, or the store disposes.
  valueLoad: PendingLoad<unknown> | null;
  // Non-subscribing owners: awaiting ensureData callers, dependent signals, or
  // speculative render read sets.
  retainers: Set<object>;
  error: unknown;
  fingerprint: string | null;
  invalidationVersion: number;
  inactiveRetentionMs: number | undefined;
  // Single mutually-exclusive retention timer: either preload or inactive.
  timer: TimerHandle | null;
  isPreloadTimer: boolean;
  // "form" while `value` holds a transfer form: one hydrated and awaiting its
  // resource, or the live value's own, frozen by `dispose`. "discarded" once a
  // hydrated form is invalidated; `stale` alone does not mean that, since a
  // watch that fails or stops sets it too.
  transferred: false | "form" | "discarded";
  // A transfer form waiting for the next load (`UNSET` when none).
  seed: unknown;
  key: DataResourceKey;
  pending: PendingLoad<unknown> | null;
  // Recorded failure from a failed refresh (`UNSET` when no failure recorded;
  // distinguishes an `undefined` rejection reason from no failure).
  refreshError: unknown;
  resource: DataResource<unknown[], unknown> | null;
  stale: boolean;
  status: FigDataEntryStatus;
  subscribers: Set<Owner>;
  // Always `undefined` unless `entryHasValue(entry)`.
  value: unknown;
  watchController: AbortController | null;
  watchSource: WatchSource | null;
}

interface WatchSource {
  args: unknown[];
  resource: DataResource<unknown[], unknown>;
}

interface PendingLoad<T> {
  controller: AbortController | null;
  // Errors rejected by streamed holes inside this load's value; allocated
  // lazily on first attribution.
  errors?: WeakSet<object>;
  promise: Promise<DataRefreshResult<T>>;
  resolve: (result: DataRefreshResult<T>) => void;
  watch?: true;
  returnedThenable?: true;
}

type AbortReason = "superseded" | "store-disposed" | "evicted";
type WatchAbortReason = AbortReason | "released";

// A transfer form a server stream promised to send later.
interface AwaitedForm {
  // The key was invalidated or got a value first, so the form is out of date:
  // drop it on arrival, and do not make new loads wait for it.
  discarded: boolean;
  // Resumes the parked load waiting for the form (null if none yet). Returns
  // false when that load is no longer current.
  resume: ((value: unknown) => boolean) | null;
}

const DataResourceSymbol = Symbol.for("fig.data-resource");
const DataStoreFactorySymbol = Symbol.for("fig.data-store-factory");
const UNSET = Symbol();
const DEFAULT_INACTIVE_RETENTION_MS = 5 * 60 * 1000;
const DEFAULT_PRELOAD_RETENTION_MS = 30 * 1000;
const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

type TimerHandle = ReturnType<typeof setTimeout>;

const dataStoreFactory: FigDataStoreFactory = createRendererDataStore;

/** Data resource. */
export function dataResource<TArgs extends unknown[], TValue, TForm = unknown>(
  options: DataResourceOptions<TArgs, TValue, TForm>,
): DataResource<TArgs, TValue> {
  if (typeof options.transfer === "function" && options.load === undefined) {
    throw new Error(
      "A data resource with a transfer function requires a loader.",
    );
  }
  const resource: {
    $$typeof: symbol;
    [DataStoreFactorySymbol]: FigDataStoreFactory;
    debugArgs?: (...args: TArgs) => DataResourceKeyInput;
    equals?: (previous: TValue, next: TValue) => boolean;
    inactiveRetentionMs?: number;
    key: (...args: TArgs) => DataResourceKey;
    load?: DataResourceLoader<TArgs, TValue>;
    transfer?: false | ((value: TValue) => TForm | undefined);
    watch?: DataResourceWatcher<TArgs, TValue>;
  } = {
    $$typeof: DataResourceSymbol,
    [DataStoreFactorySymbol]: dataStoreFactory,
    equals: options.equals,
    inactiveRetentionMs: options.inactiveRetentionMs,
    key: options.key,
    // Erase the form type at the store boundary. This assumes matching
    // server/client resource definitions; hydration does not validate forms.
    load: options.load as DataResourceLoader<TArgs, TValue> | undefined,
    transfer: options.transfer,
    watch: options.watch,
  };
  if (__DEV__ && options.debugArgs !== undefined) {
    resource.debugArgs = options.debugArgs;
  }
  return resource;
}

/** Reads data store. */
export function readDataStore(): FigDataStoreHandle {
  return resolveCurrentDataStore(
    "readDataStore() must be called synchronously while Fig is executing — " +
      "during render, an event handler, an action, or an effect. Capture " +
      "the handle there and use it after awaits.",
  );
}

/** Creates data store. */
export function createDataStore(
  options: FigDataStoreOptions = {},
): FigDataStoreController {
  const state: DataStoreControllerState = { host: null };
  const store = createRendererDataStore<object, unknown>({
    getLane: () => state.host?.getLane() ?? null,
    schedule: (owner, lane) => state.host?.schedule(owner, lane),
    get watchSources() {
      return state.host?.watchSources === true;
    },
  });
  Object.defineProperty(store, DataStoreControllerSymbol, { value: state });
  if (options.initialData !== undefined) store.hydrate(options.initialData);
  return store;
}

/** Normalizes data resource key. */
export function normalizeDataResourceKey(key: DataResourceKey): string {
  if (!Array.isArray(key) || typeof key[0] !== "string") {
    throw new Error(
      "Data resource keys must be arrays starting with a string.",
    );
  }
  return __DEV__ ? encodeKeyValueDev(key, "key") : encodeValue(key);
}

/** Creates renderer data store. */
export function createRendererDataStore<Owner extends object, Lane>(
  host: DataStoreHost<Owner, Lane>,
): DataStore<Owner, Lane> {
  const entryMap = new Map<string, Entry<Owner>>();
  // By canonical key. A discarded form stays until it arrives or the stream
  // ends, so it outlives the entry's loads, values, and eviction.
  const awaitedForms = new Map<string, AwaitedForm>();
  const ownerKeyMap = new WeakMap<object, Set<string>>();
  const inactiveRetentionMs =
    host.inactiveRetentionMs ?? DEFAULT_INACTIVE_RETENTION_MS;
  const preloadRetentionMs =
    host.preloadRetentionMs ?? DEFAULT_PRELOAD_RETENTION_MS;
  let disposed = false;
  let pendingWatchReconciles: Set<Entry<Owner>> | null = null;

  function areDataDependenciesConsistent(reads: FigDataReads): boolean {
    for (const [key, snapshot] of reads) {
      if (snapshot === undefined) continue;
      const entry = entryMap.get(key);
      if (
        entry === undefined ||
        !entryHasValue(entry) ||
        !Object.is(snapshot.value, entry.value)
      ) {
        return false;
      }
    }
    return true;
  }

  function commitDataDependencies(
    owner: Owner,
    previousOwner: object | null,
    reads?: FigDataReads,
  ): boolean {
    const nextKeys =
      reads !== undefined && reads.size > 0 ? new Set(reads.keys()) : null;
    const ownerKeys = ownerKeyMap.get(owner) ?? null;
    const previousOwnerKeys =
      previousOwner === null || previousOwner === owner
        ? null
        : (ownerKeyMap.get(previousOwner) ?? null);

    if (nextKeys === null && ownerKeys === null && previousOwnerKeys === null) {
      return true;
    }

    if (previousOwnerKeys !== null) ownerKeyMap.delete(previousOwner!);
    if (nextKeys !== null) ownerKeyMap.set(owner, nextKeys);
    else if (ownerKeys !== null) ownerKeyMap.delete(owner);

    // Install additions and transfer retained keys before releasing drops so
    // retained entries never dip to zero subscribers and reentrant cleanup
    // sees the new subscriptions already live.
    if (nextKeys !== null) {
      for (const key of nextKeys) {
        const entry = entryMap.get(key);
        if (entry === undefined) continue;
        const sizeBefore = entry.subscribers.size;
        clearTimer(entry);
        entry.subscribers.add(owner);
        if (previousOwnerKeys !== null) {
          entry.subscribers.delete(previousOwner as Owner);
        }
        entry.retainers.delete(reads!);
        const changed = entry.subscribers.size !== sizeBefore;
        if (changed) notifyEntryChange(entry);
        if (changed || entry.watchController === null) {
          scheduleWatchReconcile(entry);
        }
      }
    }

    const dropped = new Set<Entry<Owner>>();
    const dropKeys = (keys: Set<string> | null, subscriber: Owner): void => {
      if (keys === null) return;
      for (const key of keys) {
        if (nextKeys?.has(key) === true) continue;
        const entry = entryMap.get(key);
        if (entry?.subscribers.delete(subscriber) === true) dropped.add(entry);
      }
    };
    dropKeys(ownerKeys, owner);
    dropKeys(previousOwnerKeys, previousOwner as Owner);

    for (const entry of dropped) {
      notifyEntryChange(entry);
      scheduleInactiveCleanup(entry);
      scheduleWatchReconcile(entry);
    }
    for (const entry of dropped) abortOrphanedLoad(entry);

    // Cleanup and subscription callbacks can change an entry before this owner
    // subscribes. Check after installing every subscription so no notification
    // can fall between the catch-up check and subscription establishment.
    const consistent =
      reads === undefined || areDataDependenciesConsistent(reads);
    reads?.clear();
    return consistent;
  }

  function releaseDataOwner(owner: object): void {
    commitDataDependencies(owner as Owner, null);
  }

  function abortOrphanedLoad(entry: Entry<Owner>): void {
    if (
      entry.pending !== null &&
      !entryHasValue(entry) &&
      !entry.isPreloadTimer &&
      !isHeld(entry)
    ) {
      evictEntry(entry, "evicted");
    }
  }

  function dispose(): void {
    disposed = true;
    awaitedForms.clear();

    // Freeze each transfer form before retiring live values so a server
    // render's post-close getData() still sees the last live state.
    let failure: unknown = UNSET;
    for (const entry of entryMap.values()) {
      try {
        const transferred = transferValue(entry);
        if (transferred === UNSET) continue;
        entry.value = transferred;
        entry.transferred = "form";
      } catch (error) {
        if (failure === UNSET) failure = error;
      }
    }

    for (const entry of entryMap.values()) {
      clearTimer(entry, true);
      abortEntryGenerations(entry, "store-disposed");
      notifyEntryChange(entry);
    }
    if (failure !== UNSET) throw failure;
  }

  function hydrateEntries(
    rows: readonly FigDataHydrationEntry[],
    replaceValues: boolean,
  ): void {
    if (disposed) return;

    // Validate every key before writing any row.
    const keys = rows.map((row) => normalizeDataResourceKey(row.key));
    for (const [index, row] of rows.entries()) {
      // Retiring an earlier entry can dispose the store through an abort listener.
      if (disposed) return;
      hydrateOne(row, keys[index]!, replaceValues);
    }
  }

  function hydrateOne(
    hydrated: FigDataHydrationEntry,
    storeKey: string,
    replaceValues: boolean,
  ): void {
    const current = entryMap.get(storeKey);
    const awaited = awaitedForms.get(storeKey);
    const resume = awaited?.resume;
    if (awaited !== undefined) {
      awaited.resume = null;
      if (replaceValues) {
        // An explicit hydrate supersedes the streamed form, which may still come.
        awaited.discarded = true;
      } else {
        awaitedForms.delete(storeKey);
        if (awaited.discarded) {
          resume?.(UNSET);
          return;
        }
      }
    }

    if (current !== undefined) {
      // A live parked load consumes this form as its seed; a stale callback
      // returns false so normal hydration still applies without stranding seed.
      if (resume != null && resume(hydrated.value)) return;
      if (replaceValues || !entryHasValue(current)) {
        current.key = hydrated.key;
        settleValue(current, hydrated.value, false, true, host.getLane());
      }
      return;
    }

    const entry = createEntry<Owner>(
      storeKey,
      hydrated.key,
      null,
      "fulfilled",
      hydrated.value,
    );
    entry.transferred = "form";
    entryMap.set(storeKey, entry);
    notifyEntryChange(entry);
  }

  function awaitTransferForms(keys: readonly DataResourceKey[]): void {
    if (disposed) return;
    for (const key of keys) {
      const canonical = normalizeDataResourceKey(key);
      if (awaitedForms.has(canonical)) continue;
      const entry = entryMap.get(canonical);
      awaitedForms.set(canonical, {
        discarded: entry !== undefined && entryHasValue(entry),
        resume: null,
      });
    }
  }

  function releaseTransferForms(): void {
    for (const key of [...awaitedForms.keys()]) {
      const resume = awaitedForms.get(key)?.resume;
      awaitedForms.delete(key);
      resume?.(UNSET);
    }
  }

  function discardAwaitedForm(canonicalKey: string): void {
    const awaited = awaitedForms.get(canonicalKey);
    if (awaited !== undefined) awaited.discarded = true;
  }

  function snapshot(): FigDataHydrationEntry[] {
    return snapshotKeys(entryMap.keys());
  }

  function snapshotKeys(
    canonicalKeys: Iterable<string>,
    deferred?: FigDataHydrationEntry[],
  ): FigDataHydrationEntry[] {
    const result: FigDataHydrationEntry[] = [];
    collectSnapshot(canonicalKeys, result, deferred ?? result);
    return result;
  }

  function snapshotDependencies(
    canonicalKeys: Iterable<string>,
  ): FigDataHydrationEntry[] {
    const dependencies: FigDataHydrationEntry[] = [];
    collectSnapshot(canonicalKeys, null, dependencies);
    return dependencies;
  }

  function collectSnapshot(
    canonicalKeys: Iterable<string>,
    requestedRows: FigDataHydrationEntry[] | null,
    dependencyRows: FigDataHydrationEntry[],
  ): void {
    const sources = new Map<object, Entry<Owner>[]>();
    for (const entry of entryMap.values()) {
      for (const retainer of entry.retainers) {
        const retained = sources.get(retainer);
        if (retained === undefined) sources.set(retainer, [entry]);
        else retained.push(entry);
      }
    }
    const visited = new Set<Entry<Owner>>();
    const requested = new Set(canonicalKeys);
    const visit = (entry: Entry<Owner> | undefined) => {
      if (entry === undefined || visited.has(entry)) return;
      visited.add(entry);
      const signal = entry.valueLoad?.controller?.signal;
      if (signal !== undefined) sources.get(signal)?.forEach(visit);
      const rows = requested.has(entry.canonicalKey)
        ? requestedRows
        : typeof entry.resource?.transfer === "function"
          ? dependencyRows
          : null;
      if (rows === null) return;
      const transferred = transferValue(entry);
      if (transferred !== UNSET) {
        rows.push({ key: entry.key, value: transferred });
      }
    };
    for (const key of requested) visit(entryMap.get(key));
  }

  function inspectDataEntries(): DataStoreEntrySnapshot[] {
    return Array.from(entryMap.values(), snapshotEntry);
  }

  function inspectDataDependencyCanonicalKeys(owner: object): string[] {
    if (!__DEV__) return [];
    const keys = ownerKeyMap.get(owner);
    if (keys === undefined) return [];
    return [...keys].filter((key) => entryMap.has(key));
  }

  function invalidateData<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    ...args: TArgs
  ): void {
    if (disposed) return;
    // Not `entryFor`, which would take an unread form out of the entry and let a
    // late streamed row fill it again.
    const canonical = normalizeDataResourceKey(resource.key(...args));
    const entry = entryMap.get(canonical);
    if (entry === undefined) {
      discardAwaitedForm(canonical);
      return;
    }
    if (__DEV__) {
      const fingerprint = fingerprintFor(resource, args);
      diagnoseEntryDrift(entry, resource, canonical, fingerprint);
    }
    // Snapshots need the resource's `transfer` to leave out a discarded form.
    entry.resource ??= resource as DataResource<unknown[], unknown>;
    invalidateEntry(entry);
  }

  function invalidateDataError(error: unknown): boolean {
    if (disposed) return false;
    const keys = dataResourceKeysForError(error);
    if (keys === undefined) return false;

    const list: Entry<Owner>[] = [];
    for (const key of keys) {
      const canonical = normalizeDataResourceKey(key);
      discardAwaitedForm(canonical);
      const entry = entryMap.get(canonical);
      if (entry !== undefined) list.push(entry);
    }
    invalidateEntries(list, error);
    return true;
  }

  function invalidateDataKey(key: DataResourceKey): void {
    if (disposed) return;
    const canonical = normalizeDataResourceKey(key);
    const entry = entryMap.get(canonical);
    if (entry !== undefined) invalidateEntry(entry);
    else discardAwaitedForm(canonical);
  }

  function invalidateDataPrefix(prefix: DataResourceKey): void {
    if (disposed) return;
    const prefixCanonical = normalizeDataResourceKey(prefix);
    for (const key of awaitedForms.keys()) {
      if (canonicalKeyStartsWith(key, prefixCanonical)) discardAwaitedForm(key);
    }
    const list: Entry<Owner>[] = [];
    for (const entry of entryMap.values()) {
      if (canonicalKeyStartsWith(entry.canonicalKey, prefixCanonical)) {
        list.push(entry);
      }
    }
    invalidateEntries(list);
  }

  function ensureData<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    ...args: TArgs
  ): Promise<TValue> {
    return ensureDataUntil(resource, args, undefined);
  }

  async function ensureDataUntil<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    until: AbortSignal | undefined,
  ): Promise<TValue> {
    for (;;) {
      if (until?.aborted === true) throw until.reason;
      if (disposed) {
        throw new Error(
          "ensureData() requires a live data store; this store was disposed.",
        );
      }

      const entry = entryFor(resource, args, true, until);
      // Reentrant onEntryChange callbacks inside entryFor may have
      // synchronously retired `until` or disposed the store.
      if (until !== undefined && (until as AbortSignal).aborted) {
        if (
          entry.status === "pending" &&
          entry.pending === null &&
          entry.seed === UNSET &&
          !isHeld(entry) &&
          !entry.isPreloadTimer
        ) {
          evictEntry(entry, "evicted");
        }
        throw until.reason;
      }
      if (disposed) continue;
      clearTimer(entry);
      retainPreload(entry);
      recordWatchSource(entry, resource, args);
      if (until !== undefined) {
        // A cached or hydrated entry returns at once, so acquiring the
        // signal-owned hold must itself restart a push-only watch the hold wants.
        if (!entry.retainers.has(until)) {
          entry.retainers.add(until);
          until.addEventListener("abort", () => releaseRetainer(entry, until), {
            once: true,
          });
        }
        scheduleWatchReconcile(entry);
      }

      if (entryHasValue(entry)) {
        revalidateIfStale(entry, resource, args);
        return entry.value as TValue;
      }

      if (entry.status === "rejected") throw entry.error;

      // Without a signal, hold the entry only while this call awaits it.
      const retainer = {};
      if (until === undefined) entry.retainers.add(retainer);
      try {
        const settled =
          entry.pending !== null
            ? entry.pending.promise
            : startLoad(entry, resource, args);
        if (until === undefined) {
          await settled;
        } else {
          // `startLoad` can synchronously abort `until` (via abort listeners,
          // onEntryChange, load(), or isThenable) before our listener attaches.
          if ((until as AbortSignal).aborted) throw until.reason;
          await new Promise<void>((resolve, reject) => {
            const abort = () => reject(until.reason);
            until.addEventListener("abort", abort, { once: true });
            void settled.then(() => {
              until.removeEventListener("abort", abort);
              resolve();
            });
          });
        }
      } finally {
        entry.retainers.delete(retainer);
        // Hand retention back to the normal preload window so a reader
        // (the route component about to render) can still claim the entry.
        if (hasEntry(entry)) {
          retainPreload(entry);
          scheduleWatchReconcile(entry);
        }
      }
    }
  }

  function preloadData<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    ...args: TArgs
  ): void {
    if (disposed || resource.load === undefined) return;
    const entry = entryFor(resource, args, true);
    clearTimer(entry);
    retainPreload(entry);
    if (entry.pending !== null) return;
    if (entry.status === "fulfilled" && !entry.stale) return;
    void startLoad(entry, resource, args);
  }

  function readData<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    reads?: FigDataReads,
  ): TValue {
    const entry = entryFor(resource, args, true);
    clearTimer(entry, true);
    if (reads !== undefined) holdDataRead(reads, entry.canonicalKey);
    recordWatchSource(entry, resource, args);
    revalidateIfStale(entry, resource, args);

    if (entry.status === "pending" && entry.pending === null) {
      const seeded = __DEV__ && entry.seed !== UNSET;
      void startLoad(entry, resource, args);
      if (
        __DEV__ &&
        seeded &&
        (entry.pending as PendingLoad<TValue> | null)?.returnedThenable === true
      ) {
        throw new Error(
          `Data resource "${entry.canonicalKey}" was read in render with a transferred value, but its load returned a promise for it. Return the value synchronously when \`transferred\` is set (a load declared \`async\` always returns a promise).`,
        );
      }
    }

    let value: TValue;
    if (entryHasValue(entry)) {
      value = entry.value as TValue;
    } else if (entry.status === "rejected") {
      if (isMissingCapability(entry.error)) readBrowser(entry.error.reason);
      throw entry.error;
    } else if (entry.pending === null) {
      throw new Error(
        `Data resource "${entry.canonicalKey}" has no pending load.`,
      );
    } else {
      throw entry.pending.promise;
    }

    if (reads !== undefined && reads.get(entry.canonicalKey) === undefined) {
      reads.set(entry.canonicalKey, { value });
    }
    return value;
  }

  function refreshData<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    ...args: TArgs
  ): Promise<DataRefreshResult<TValue>> {
    if (disposed) {
      return Promise.resolve(abortedRefreshResult(null, "store-disposed"));
    }

    if (resource.load === undefined) {
      const entry = entryFor(resource, args, false);
      return Promise.resolve(unsupportedRefreshResult<TValue>(entry));
    }

    const entry = entryFor(resource, args, true);
    clearTimer(entry);

    if (entry.pending !== null && entry.status !== "refreshing") {
      return entry.pending.promise as Promise<DataRefreshResult<TValue>>;
    }

    return startLoad(entry, resource, args);
  }

  function run<T>(callback: () => T): T {
    return withDataStore(store, callback);
  }

  function entryFor<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    create: true,
    until?: AbortSignal,
  ): Entry<Owner>;
  function entryFor<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    create: false,
  ): Entry<Owner> | null;
  function entryFor<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    create: boolean,
    until?: AbortSignal,
  ): Entry<Owner> | null {
    const rawKey = resource.key(...args);
    const key = normalizeDataResourceKey(rawKey);
    until?.throwIfAborted();
    const fingerprint = __DEV__ ? fingerprintFor(resource, args) : null;
    const current = entryMap.get(key);

    if (current !== undefined) {
      if (resource.inactiveRetentionMs !== undefined) {
        current.inactiveRetentionMs = resource.inactiveRetentionMs;
      }
      if (__DEV__) diagnoseEntryDrift(current, resource, key, fingerprint);
      current.resource ??= resource as DataResource<unknown[], unknown>;
      if (current.transferred && typeof resource.transfer === "function") {
        // An invalidated form is out of date, so the next load starts without it.
        if (current.transferred === "form") current.seed = current.value;
        current.transferred = false;
        current.value = undefined;
        current.status = "pending";
      }
      return current;
    }

    if (!create) return null;

    const entry = createEntry<Owner>(
      key,
      rawKey,
      resource as DataResource<unknown[], unknown>,
      "pending",
      undefined,
    );
    if (__DEV__) entry.fingerprint = fingerprint;
    entry.inactiveRetentionMs = resource.inactiveRetentionMs;
    if (disposed) return entry;

    entryMap.set(key, entry);
    notifyEntryChange(entry);
    return entry;
  }

  function revalidateIfStale<TArgs extends unknown[], TValue>(
    entry: Entry<Owner>,
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
  ): void {
    if (
      entry.status !== "fulfilled" ||
      !entry.stale ||
      entry.pending !== null ||
      entry.refreshError !== UNSET ||
      resource.load === undefined
    ) {
      return;
    }
    void startLoad(entry, resource, args);
  }

  function dependentHandle(signal: AbortSignal): FigDataStoreHandle {
    return {
      ...publicHandle,
      ensureData: (resource, ...args) =>
        ensureDataUntil(resource, args, signal),
    };
  }

  function keepEqualValue(entry: Entry<Owner>, stale: boolean): void {
    settleFulfilled(entry, stale);
    notifyEntryChange(entry);
    scheduleInactiveCleanup(entry);
  }

  function settleValue<TValue>(
    entry: Entry<Owner>,
    value: TValue,
    stale: boolean,
    transferred: boolean,
    lane: Lane,
    load: PendingLoad<TValue> | null = null,
  ): void {
    clearTimer(entry);
    discardAwaitedForm(entry.canonicalKey);
    const prevLoad = entry.valueLoad;
    const prevPending = entry.pending;
    entry.valueLoad = load as PendingLoad<unknown> | null;
    entry.value = value;
    entry.transferred = transferred && "form";
    entry.seed = UNSET;
    settleFulfilled(entry, stale);
    if (load !== null) {
      load.resolve({ status: "fulfilled", value });
    } else {
      prevPending?.resolve(abortedRefreshResult(entry, "superseded"));
    }
    publish(entry, lane);
    // Abort listeners may synchronously refresh this key; publish first.
    if (load === null) prevPending?.controller?.abort("superseded");
    prevLoad?.controller?.abort("superseded");
  }

  function failEntry(
    entry: Entry<Owner>,
    error: unknown,
    pending: PendingLoad<unknown> | null,
    lane: Lane,
  ): void {
    if (pending !== null) entry.pending = null;
    if (entryHasValue(entry)) {
      entry.refreshError = error;
      entry.stale = true;
      // A watch failure may arrive while a refresh load is still in flight.
      if (entry.pending === null) entry.status = "fulfilled";
      pending?.resolve({
        error,
        staleValue: entry.value,
        status: "rejected",
      });
    } else {
      entry.error = error;
      entry.status = "rejected";
      markDataResourceError(error, entry.key);
      pending?.resolve({ error, status: "rejected" });
    }
    publish(entry, lane);
    pending?.controller?.abort(error);
  }

  function scheduleWatchReconcile(entry: Entry<Owner>): void {
    if (entry.watchSource === null && entry.watchController === null) return;
    if (pendingWatchReconciles !== null) {
      pendingWatchReconciles.add(entry);
      return;
    }
    const batch = new Set([entry]);
    pendingWatchReconciles = batch;
    queueMicrotask(() => {
      pendingWatchReconciles = null;
      for (const pending of batch) reconcileWatch(pending);
    });
  }

  function wantsWatch(entry: Entry<Owner>): boolean {
    const source = entry.watchSource;
    if (
      source === null ||
      disposed ||
      host.watchSources !== true ||
      !hasEntry(entry)
    ) {
      return false;
    }
    return (
      entry.subscribers.size > 0 ||
      (source.resource.load === undefined &&
        entry.status !== "rejected" &&
        isHeld(entry))
    );
  }

  function reconcileWatch(entry: Entry<Owner>): void {
    const wanted = wantsWatch(entry);
    if (wanted && entry.watchController === null) startWatch(entry);
    else if (!wanted && entry.watchController !== null) {
      stopWatch(entry, "released");
    }
    if (!wanted && entry.pending?.watch === true && !isHeld(entry)) {
      evictEntry(entry, "evicted");
    }
  }

  function holdDataRead(reads: FigDataReads, canonicalKey: string): void {
    if (!reads.has(canonicalKey)) reads.set(canonicalKey, undefined);
    entryMap.get(canonicalKey)?.retainers.add(reads);
  }

  function releaseDataReads(reads: FigDataReads): void {
    for (const key of reads.keys()) {
      const entry = entryMap.get(key);
      if (entry !== undefined) releaseRetainer(entry, reads);
    }
  }

  function releaseRetainer(entry: Entry<Owner>, owner: object): void {
    if (!entry.retainers.delete(owner) || !hasEntry(entry)) return;
    scheduleInactiveCleanup(entry);
    scheduleWatchReconcile(entry);
  }

  function startWatch(entry: Entry<Owner>): void {
    const source = entry.watchSource!;
    const controller = new AbortController();
    entry.watchController = controller;
    notifyEntryChange(entry);
    const live = () =>
      !disposed && !controller.signal.aborted && hasEntry(entry);
    const context: DataResourceWatchContext<unknown> = {
      data: dependentHandle(controller.signal),
      signal: controller.signal,
      publish: (value) => {
        if (!live()) return;
        const equals = source.resource.equals ?? Object.is;
        const hasTransferForm =
          entry.transferred && typeof source.resource.transfer === "function";
        if (!hasTransferForm && entryHasValue(entry)) {
          const previousPending = entry.pending;
          const previousValue = entry.value;
          const previousLoad = entry.valueLoad;
          const equal = equals(previousValue, value);
          // Revalidate after custom `equals` regardless of its return value:
          // it may synchronously stop the watch, dispose the store, hydrate
          // another value, or start a newer refresh.
          if (
            !live() ||
            entry.pending !== previousPending ||
            !entryHasValue(entry) ||
            !Object.is(entry.value, previousValue) ||
            entry.valueLoad !== previousLoad
          ) {
            return;
          }
          if (equal) {
            keepEqualValue(entry, false);
            abortPending(entry, previousPending, "superseded");
            return;
          }
        }
        settleValue(entry, value, false, false, host.getLane());
        scheduleWatchReconcile(entry);
      },
      fail: (error) => {
        if (!live()) return;
        failEntry(
          entry,
          error,
          entryHasValue(entry) ? null : entry.pending,
          host.getLane(),
        );
      },
      refresh: () =>
        live()
          ? refreshData(source.resource, ...source.args)
          : Promise.resolve(
              abortedRefreshResult(
                entry,
                disposed
                  ? "store-disposed"
                  : controller.signal.reason === "released"
                    ? "released"
                    : "evicted",
              ),
            ),
      invalidate: () => {
        if (live()) invalidateEntry(entry);
      },
    };
    try {
      source.resource.watch!(...source.args, context);
    } catch (error) {
      context.fail(error);
      // Without a visible value the entry rejects into an ErrorBoundary;
      // retire the dead controller so retrying after invalidation restarts it.
      if (!entryHasValue(entry) && entry.watchController === controller) {
        entry.watchController = null;
        notifyEntryChange(entry);
        controller.abort(error);
      }
    }
  }

  function stopWatch(entry: Entry<Owner>, reason: WatchAbortReason): void {
    const controller = entry.watchController;
    if (controller === null) return;
    entry.watchController = null;
    if (reason === "released" && entryHasValue(entry)) entry.stale = true;
    notifyEntryChange(entry);
    controller.abort(reason);
  }

  function startLoad<TArgs extends unknown[], TValue>(
    entry: Entry<Owner>,
    resource: DataResource<TArgs, TValue>,
    args: TArgs,
    lane: Lane = host.getLane(),
  ): Promise<DataRefreshResult<TValue>> {
    const load = resource.load;

    if (
      load === undefined &&
      resource.watch !== undefined &&
      host.watchSources === true
    ) {
      const pending = createPendingLoad<TValue>(null);
      pending.watch = true;
      entry.pending = pending as PendingLoad<unknown>;
      notifyEntryChange(entry);
      scheduleWatchReconcile(entry);
      return pending.promise;
    }

    if (disposed) {
      return Promise.resolve(abortedRefreshResult(entry, "store-disposed"));
    }

    if (load === undefined) {
      const error = new Error(
        `Data resource "${entry.canonicalKey}" has no loader and no hydrated value.`,
      );
      entry.error = error;
      entry.status = "rejected";
      markDataResourceError(error, entry.key);
      notifyEntryChange(entry);
      return Promise.resolve(unsupportedRefreshResult<TValue>(entry));
    }

    // A key whose form is still wanted has no value and no other pending load
    // (every caller joins one instead of starting over).
    const awaited = awaitedForms.get(entry.canonicalKey);
    if (awaited?.discarded === false) {
      const parked = createPendingLoad<TValue>(null);
      entry.pending = parked as PendingLoad<unknown>;
      entry.status = "pending";
      awaited.resume = (value) => {
        if (entry.pending !== parked) return false;
        entry.pending = null;
        if (value !== UNSET) entry.seed = value;
        void startLoad(entry, resource, args, lane).then(parked.resolve);
        return true;
      };
      notifyEntryChange(entry);
      return parked.promise;
    }

    const previousPending = entry.pending;
    const controller = new AbortController();
    const invalidationVersion = entry.invalidationVersion;
    const pending = createPendingLoad<TValue>(controller);

    entry.pending = pending as PendingLoad<unknown>;
    entry.status = entryHasValue(entry) ? "refreshing" : "pending";
    abortPending(entry, previousPending, "superseded");
    notifyEntryChange(entry);
    if (controller.signal.aborted) return pending.promise;

    const reject = (error: unknown): void => {
      if (entry.pending !== pending) return;
      failEntry(entry, error, pending as PendingLoad<unknown>, lane);
    };
    const fulfill = (value: TValue): void => {
      if (entry.pending !== pending) return;
      const equals = resource.equals ?? Object.is;
      let equal: boolean;
      try {
        equal = entryHasValue(entry) && equals(entry.value as TValue, value);
      } catch (error) {
        reject(error);
        return;
      }
      // Custom `equals` may synchronously start a superseding refresh, hydrate
      // over this entry, evict it, or dispose the store.
      if (entry.pending !== pending) return;
      const stale = entry.invalidationVersion !== invalidationVersion;
      if (equal) {
        keepEqualValue(entry, stale);
        pending.resolve({ status: "fulfilled", value: entry.value as TValue });
        controller.abort("superseded");
        return;
      }
      settleValue(entry, value, stale, false, lane, pending);
    };

    const context: DataResourceLoadContext = {
      data: dependentHandle(controller.signal),
      signal: controller.signal,
      transferred: entry.seed === UNSET ? undefined : entry.seed,
    };
    entry.seed = UNSET;
    defineLoadContextCapabilities(context, {
      key: entry.key,
      attributeError: (error) => {
        if (disposed || controller.signal.aborted) return;
        markDataResourceError(error, entry.key);
        if (isObjectLike(error)) (pending.errors ??= new WeakSet()).add(error);
      },
      hydrate: (rows) => {
        if (disposed || controller.signal.aborted) return;
        // Validate every key before writing any row.
        const keys = rows.map((row) => normalizeDataResourceKey(row.key));
        if (__DEV__ && keys.includes(entry.canonicalKey)) {
          warn(
            `Data rows targeting the loading key ${entry.canonicalKey} were skipped: a loader cannot hydrate its own entry.`,
          );
        }
        for (const [index, row] of rows.entries()) {
          if (disposed || controller.signal.aborted) return;
          const key = keys[index]!;
          if (key !== entry.canonicalKey) hydrateOne(row, key, true);
        }
      },
    });

    let loaded: TValue | PromiseLike<TValue>;
    try {
      loaded = load(...args, context);
    } catch (error) {
      if (isMissingCapability(error)) reject(error);
      else void Promise.resolve().then(() => reject(error));
      return pending.promise;
    }

    let thenable: boolean;
    try {
      thenable = isThenable(loaded);
    } catch (error) {
      reject(error);
      return pending.promise;
    }

    if (thenable) {
      if (__DEV__) pending.returnedThenable = true;
      void Promise.resolve(loaded).then(fulfill, reject);
    } else {
      fulfill(loaded as TValue);
    }
    return pending.promise;
  }

  function publish(entry: Entry<Owner>, lane: Lane): void {
    notifyEntryChange(entry);
    scheduleInactiveCleanup(entry);
    scheduleSubscribers(entry, lane);
  }

  function scheduleSubscribers(entry: Entry<Owner>, lane: Lane): void {
    for (const subscriber of entry.subscribers) host.schedule(subscriber, lane);
  }

  function abortEntryGenerations(
    entry: Entry<Owner>,
    reason: AbortReason,
  ): void {
    const { pending, valueLoad } = entry;
    entry.valueLoad = null;
    entry.pending = null;
    abortPending(entry, pending, reason);
    valueLoad?.controller?.abort(reason);
    stopWatch(entry, reason);
  }

  function retainPreload(entry: Entry<Owner>): void {
    if (disposed || !Number.isFinite(preloadRetentionMs)) return;
    clearTimer(entry, true);
    entry.isPreloadTimer = true;
    entry.timer = scheduleStoreTimer(() => {
      entry.timer = null;
      entry.isPreloadTimer = false;
      // At most one applies: a pending entry is never inactive.
      scheduleInactiveCleanup(entry);
      abortOrphanedLoad(entry);
    }, preloadRetentionMs);
  }

  function scheduleInactiveCleanup(entry: Entry<Owner>): void {
    const retention = entry.inactiveRetentionMs ?? inactiveRetentionMs;
    if (disposed || isActive(entry) || !Number.isFinite(retention)) return;
    clearTimer(entry);
    entry.timer = scheduleStoreTimer(() => {
      entry.timer = null;
      if (!isActive(entry)) evictEntry(entry, "evicted");
    }, retention);
  }

  function hasEntry(entry: Entry<Owner>): boolean {
    return entryMap.get(entry.canonicalKey) === entry;
  }

  function evictEntry(entry: Entry<Owner>, reason: AbortReason): void {
    if (!hasEntry(entry)) return;
    clearTimer(entry, true);
    entryMap.delete(entry.canonicalKey);
    abortEntryGenerations(entry, reason);
    host.onEntryEvict?.(snapshotEntry(entry));
  }

  function notifyEntryChange(entry: Entry<Owner>): void {
    host.onEntryChange?.(snapshotEntry(entry));
  }

  function invalidateEntry(
    entry: Entry<Owner>,
    lane: Lane = host.getLane(),
    attributedError?: unknown,
  ): void {
    discardAwaitedForm(entry.canonicalKey);
    entry.invalidationVersion += 1;
    entry.stale = true;
    entry.seed = UNSET;
    if (entry.transferred === "form") entry.transferred = "discarded";
    entry.refreshError = UNSET;
    let retiredLoad: PendingLoad<unknown> | null = null;
    if (
      isObjectLike(attributedError) &&
      entry.valueLoad?.errors?.has(attributedError) === true
    ) {
      retiredLoad = entry.valueLoad;
      entry.valueLoad = null;
      entry.value = undefined;
      entry.transferred = false;
      entry.error = undefined;
      entry.status = "pending";
    } else if (entry.status === "rejected") {
      entry.error = undefined;
      entry.status = "pending";
    }
    notifyEntryChange(entry);
    scheduleSubscribers(entry, lane);
    retiredLoad?.controller?.abort(attributedError);
  }

  function invalidateEntries(
    list: readonly Entry<Owner>[],
    attributedError?: unknown,
  ): void {
    if (list.length === 0) return;
    const lane = host.getLane();
    for (const entry of list) invalidateEntry(entry, lane, attributedError);
  }

  const publicHandle: FigDataStoreHandle = {
    ensureData,
    hydrate: (rows) => hydrateEntries(rows, true),
    invalidateData,
    invalidateDataError,
    invalidateDataKey,
    invalidateDataPrefix,
    preloadData,
    refreshData,
    run,
  };

  const store: DataStore<Owner, Lane> = {
    ...publicHandle,
    areDataDependenciesConsistent,
    awaitTransferForms,
    commitDataDependencies,
    dispose,
    holdDataRead,
    host,
    hydrateMissing: (rows) => hydrateEntries(rows, false),
    inspectDataDependencyCanonicalKeys,
    inspectDataEntries,
    readData,
    releaseDataOwner,
    releaseDataReads,
    releaseTransferForms,
    snapshot,
    snapshotDependencies,
    snapshotKeys,
  };

  return store;
}

function createEntry<Owner extends object>(
  canonicalKey: string,
  key: DataResourceKey,
  resource: DataResource<unknown[], unknown> | null,
  status: FigDataEntryStatus,
  value: unknown,
): Entry<Owner> {
  return {
    canonicalKey,
    error: undefined,
    fingerprint: null,
    inactiveRetentionMs: undefined,
    invalidationVersion: 0,
    isPreloadTimer: false,
    key,
    pending: null,
    refreshError: UNSET,
    resource,
    retainers: new Set(),
    seed: UNSET,
    stale: false,
    status,
    subscribers: new Set(),
    timer: null,
    transferred: false,
    value,
    valueLoad: null,
    watchController: null,
    watchSource: null,
  };
}

function recordWatchSource<
  Owner extends object,
  TArgs extends unknown[],
  TValue,
>(
  entry: Entry<Owner>,
  resource: DataResource<TArgs, TValue>,
  args: TArgs,
): void {
  if (resource.watch === undefined || entry.watchSource !== null) return;
  entry.watchSource = {
    args,
    resource: resource as DataResource<unknown[], unknown>,
  };
}

function settleFulfilled<Owner extends object>(
  entry: Entry<Owner>,
  stale: boolean,
): void {
  entry.error = undefined;
  entry.pending = null;
  entry.refreshError = UNSET;
  entry.stale = stale;
  entry.status = "fulfilled";
}

function clearTimer<Owner extends object>(
  entry: Entry<Owner>,
  clearPreload = false,
): void {
  if (entry.timer === null || (entry.isPreloadTimer && !clearPreload)) return;
  clearTimeout(entry.timer);
  entry.timer = null;
  entry.isPreloadTimer = false;
}

function snapshotEntry<Owner extends object>(
  entry: Entry<Owner>,
): DataStoreEntrySnapshot {
  const snapshot: DataStoreEntrySnapshot = {
    canonicalKey: entry.canonicalKey,
    error: entry.status === "rejected" ? entry.error : undefined,
    hasValue: entryHasValue(entry),
    key: entry.key,
    pending: entry.pending !== null,
    refreshError: entry.refreshError === UNSET ? undefined : entry.refreshError,
    stale: entry.stale,
    status: entry.status,
    subscriberCount: entry.subscribers.size,
    value: entry.value,
  };
  if (entry.watchController !== null) snapshot.watching = true;
  return snapshot;
}

function canonicalKeyStartsWith(key: string, prefix: string): boolean {
  if (key === prefix) return true;
  const arrayPrefix = prefix.slice(0, -1);
  return key.startsWith(arrayPrefix) && key[arrayPrefix.length] === ",";
}

function isHeld<Owner extends object>(entry: Entry<Owner>): boolean {
  return entry.subscribers.size > 0 || entry.retainers.size > 0;
}

function isActive<Owner extends object>(entry: Entry<Owner>): boolean {
  return isHeld(entry) || entry.pending !== null || entry.isPreloadTimer;
}

function transferValue<Owner extends object>(entry: Entry<Owner>): unknown {
  const transfer = entry.resource?.transfer;
  if (!entryHasValue(entry) || transfer === false) return UNSET;
  if (transfer === undefined) return entry.value;
  if (entry.transferred === "discarded") return UNSET;
  if (entry.transferred === "form") return entry.value;
  const value = transfer(entry.value);
  return value === undefined ? UNSET : value;
}

function entryHasValue<Owner extends object>(entry: Entry<Owner>): boolean {
  return entry.status === "fulfilled" || entry.status === "refreshing";
}

function abortPending<Owner extends object>(
  entry: Entry<Owner>,
  pending: PendingLoad<unknown> | null,
  reason: AbortReason,
): void {
  if (pending === null) return;
  pending.resolve(abortedRefreshResult(entry, reason));
  pending.controller?.abort(reason);
}

function abortedRefreshResult<T, Owner extends object = object>(
  entry: Entry<Owner> | null,
  reason: WatchAbortReason,
): DataRefreshResult<T> {
  return {
    reason,
    staleValue: entry?.value as T | undefined,
    status: "aborted",
  };
}

function unsupportedRefreshResult<T, Owner extends object = object>(
  entry: Entry<Owner> | null,
): DataRefreshResult<T> {
  return {
    reason: "no-client-loader",
    staleValue: entry?.value as T | undefined,
    status: "unsupported",
  };
}

function fingerprintFor<TArgs extends unknown[], TValue>(
  resource: DataResource<TArgs, TValue>,
  args: TArgs,
): string | null {
  if (resource.debugArgs !== undefined) {
    return encodeKeyValueDev(resource.debugArgs(...args), "debugArgs");
  }
  try {
    return encodeValue(args);
  } catch {
    return null;
  }
}

function diagnoseEntryDrift<
  Owner extends object,
  TArgs extends unknown[],
  TValue,
>(
  entry: Entry<Owner>,
  resource: DataResource<TArgs, TValue>,
  key: string,
  fingerprint: string | null,
): void {
  if (entry.resource !== null && entry.resource !== resource) {
    warn(`Data resource key ${key} was read by multiple resource definitions.`);
  }
  if (
    entry.fingerprint !== null &&
    fingerprint !== null &&
    entry.fingerprint !== fingerprint
  ) {
    warn(
      `Data resource key ${key} was read with different argument fingerprints.`,
    );
  }
}

function warn(message: string): void {
  if (typeof console !== "undefined") console.warn(message);
}

function encodeKeyValueDev(value: unknown, root: string): string {
  try {
    return encodeValue(value);
  } catch (error) {
    if (error instanceof Error && !(error instanceof RangeError)) {
      const path = findInvalidKeyPath(value, root);
      if (path !== null) {
        throw new Error(`${error.message.slice(0, -1)} at ${path}.`);
      }
    }
    throw error;
  }
}

function findInvalidKeyPath(value: unknown, path: string): string | null {
  if (value === null) return null;

  switch (typeof value) {
    case "string":
    case "boolean":
      return null;
    case "number":
      return Number.isFinite(value) ? null : path;
    case "object": {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
          const invalid = findInvalidKeyPath(value[i], `${path}[${i}]`);
          if (invalid !== null) return invalid;
        }
        return null;
      }
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) return path;
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record).sort()) {
        const invalid = findInvalidKeyPath(record[key], `${path}.${key}`);
        if (invalid !== null) return invalid;
      }
      return null;
    }
    default:
      return path;
  }
}

function encodeValue(value: unknown): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error("Invalid number in data resource key.");
      }
      return String(value);
    case "object": {
      if (Array.isArray(value)) {
        let out = "[";
        for (let i = 0; i < value.length; i += 1) {
          if (i > 0) out += ",";
          out += encodeValue(value[i]);
        }
        return `${out}]`;
      }
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new Error("Invalid data resource key value.");
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      let out = "{";
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i]!;
        const child = record[key];
        if (child === undefined) {
          throw new Error("Invalid undefined data resource key value.");
        }
        if (i > 0) out += ",";
        out += `${JSON.stringify(key)}:${encodeValue(child)}`;
      }
      return `${out}}`;
    }
    default:
      throw new Error("Invalid data resource key value.");
  }
}

function createPendingLoad<T>(
  controller: AbortController | null,
): PendingLoad<T> {
  let resolve!: (result: DataRefreshResult<T>) => void;
  const promise = new Promise<DataRefreshResult<T>>((settle) => {
    resolve = settle;
  });
  return { controller, promise, resolve };
}

function scheduleStoreTimer(callback: () => void, delay: number): TimerHandle {
  // Longer delays overflow setTimeout and fire at once.
  const timer = setTimeout(callback, Math.min(Math.max(0, delay), 0x7fffffff));
  const unref = (timer as { unref?: () => void }).unref;
  if (unref !== undefined) unref.call(timer);
  return timer;
}
