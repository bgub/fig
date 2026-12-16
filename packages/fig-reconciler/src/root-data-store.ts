import type {
  DataResource,
  DataResourceKey,
  FigDataHydrationEntry,
} from "@bgub/fig";
import {
  type FigDataReads,
  type FigDataStore,
  type FigDataStoreFactory,
  type FigDataStoreHost,
  setCurrentDataStore,
} from "@bgub/fig/internal";

// Renderer bundles do not import @bgub/fig. Resources created by that package
// carry the store factory on this symbol, so a root can buffer hydration data
// until the first real data-resource operation installs the implementation.
const DataStoreFactorySymbol = Symbol.for("fig.data-store-factory");

export function createRootDataStore(host: FigDataStoreHost): FigDataStore {
  let inner: FigDataStore | null = null;
  let buffered: FigDataHydrationEntry[] | null = null;
  // Keys a server stream promised forms for, until a store exists.
  let awaited: DataResourceKey[] | null = null;
  let disposed = false;

  function installStore<TArgs extends unknown[], TValue>(
    resource: DataResource<TArgs, TValue>,
  ): FigDataStore {
    if (inner !== null) return inner;
    if (disposed) {
      throw new Error("Data resource APIs require a live Fig root.");
    }

    const factory = (
      resource as DataResource & Record<symbol, FigDataStoreFactory>
    )[DataStoreFactorySymbol];
    if (factory === undefined) {
      throw new Error("Data resource APIs require @bgub/fig.");
    }

    inner = factory(host);
    if (buffered !== null) inner.hydrate(buffered);
    // After the buffered rows, so a form that already arrived is not awaited.
    if (awaited !== null) inner.awaitTransferForms(awaited);
    buffered = null;
    awaited = null;
    return inner;
  }

  // Public operations can be captured before a resource installs the store.
  // Resolve it on invocation, keeping the handle stable across installation.
  function resourceMethod<
    Key extends "preloadData" | "ensureData" | "invalidateData" | "refreshData",
  >(key: Key): FigDataStore[Key] {
    return (<Args extends unknown[], Value>(
      resource: DataResource<Args, Value>,
      ...args: Args
    ) => installStore(resource)[key](resource, ...args)) as FigDataStore[Key];
  }

  const store: FigDataStore = {
    hydrate(entries: readonly FigDataHydrationEntry[]): void {
      if (inner !== null) {
        inner.hydrate(entries);
        return;
      }
      (buffered ??= []).push(...entries);
    },
    hydrateMissing(entries: readonly FigDataHydrationEntry[]): void {
      if (inner !== null) inner.hydrateMissing(entries);
      // Until a store exists the buffer holds the only values, so rows placed
      // ahead of it fill only keys a later buffered entry does not replace.
      else buffered = [...entries, ...(buffered ?? [])];
    },
    awaitTransferForms(keys: readonly DataResourceKey[]): void {
      if (inner !== null) inner.awaitTransferForms(keys);
      else (awaited ??= []).push(...keys);
    },
    releaseTransferForms(): void {
      if (inner !== null) inner.releaseTransferForms();
      else awaited = null;
    },
    run<T>(callback: () => T): T {
      if (inner !== null) return inner.run(callback);

      const previousStore = setCurrentDataStore(store);
      try {
        return callback();
      } finally {
        setCurrentDataStore(previousStore);
      }
    },
    readData<TArgs extends unknown[], TValue>(
      resource: DataResource<TArgs, TValue>,
      args: TArgs,
      reads?: FigDataReads,
    ): TValue {
      return installStore(resource).readData(resource, args, reads);
    },
    preloadData: resourceMethod("preloadData"),
    ensureData: resourceMethod("ensureData"),
    invalidateData: resourceMethod("invalidateData"),
    refreshData: resourceMethod("refreshData"),
    invalidateDataError(error: unknown): boolean {
      return inner?.invalidateDataError(error) ?? false;
    },
    invalidateDataKey(key: DataResourceKey): void {
      inner?.invalidateDataKey(key);
    },
    invalidateDataPrefix(prefix: DataResourceKey): void {
      inner?.invalidateDataPrefix(prefix);
    },
    areDataDependenciesConsistent(reads: FigDataReads): boolean {
      return inner?.areDataDependenciesConsistent(reads) ?? true;
    },
    commitDataDependencies(
      owner: object,
      previousOwner: object | null,
      reads?: FigDataReads,
    ): boolean {
      return inner?.commitDataDependencies(owner, previousOwner, reads) ?? true;
    },
    holdDataRead(reads: FigDataReads, canonicalKey: string): void {
      if (inner !== null) inner.holdDataRead(reads, canonicalKey);
      else if (!reads.has(canonicalKey)) reads.set(canonicalKey, undefined);
    },
    releaseDataOwner(owner: object): void {
      inner?.releaseDataOwner(owner);
    },
    releaseDataReads(reads: FigDataReads): void {
      inner?.releaseDataReads(reads);
    },
    dispose(): void {
      disposed = true;
      inner?.dispose();
      inner = null;
      buffered = null;
      awaited = null;
    },
    inspectDataEntries() {
      return inner?.inspectDataEntries() ?? [];
    },
    inspectDataDependencyCanonicalKeys(owner: object) {
      return inner?.inspectDataDependencyCanonicalKeys(owner) ?? [];
    },
    snapshot() {
      return inner?.snapshot() ?? buffered?.slice() ?? [];
    },
  };

  return store;
}
