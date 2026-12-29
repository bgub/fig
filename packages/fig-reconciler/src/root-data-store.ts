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
  withDataStore,
} from "@bgub/fig/internal";

// Renderer bundles do not import @bgub/fig. Resources created by that package
// carry the store factory on this symbol, so a root can buffer hydration data
// until the first real data-resource operation installs the implementation.
const DataStoreFactorySymbol = Symbol.for("fig.data-store-factory");

type PendingOp = (store: FigDataStore) => void;

export function createRootDataStore(host: FigDataStoreHost): FigDataStore {
  let inner: FigDataStore | null = null;
  let buffered: FigDataHydrationEntry[] | null = null;
  // Ordered pre-install operations replayed once the first resource installs
  // the real store, preserving hydrate/await/invalidate ordering.
  let pending: PendingOp[] | null = null;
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
    buffered = null;
    // Clear `pending` after installing `inner` so replay is non-reentrant;
    // callbacks fired during replay observe the live store directly.
    if (pending !== null) {
      const ops = pending;
      pending = null;
      for (const op of ops) op(inner);
    }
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
      if (inner !== null) inner.hydrate(entries);
      else if (!disposed) {
        const copy = entries.slice();
        (buffered ??= []).push(...copy);
        (pending ??= []).push((s) => s.hydrate(copy));
      }
    },
    hydrateMissing(entries: readonly FigDataHydrationEntry[]): void {
      if (inner !== null) inner.hydrateMissing(entries);
      else if (!disposed) {
        const copy = entries.slice();
        // Until a store exists the buffer holds the only values, so rows placed
        // ahead of it fill only keys a later buffered entry does not replace.
        buffered = [...copy, ...(buffered ?? [])];
        (pending ??= []).push((s) => s.hydrateMissing(copy));
      }
    },
    awaitTransferForms(keys: readonly DataResourceKey[]): void {
      if (inner !== null) inner.awaitTransferForms(keys);
      else if (!disposed) {
        const copy = keys.slice();
        (pending ??= []).push((s) => s.awaitTransferForms(copy));
      }
    },
    releaseTransferForms(): void {
      if (inner !== null) inner.releaseTransferForms();
      else pending?.push((s) => s.releaseTransferForms());
    },
    run<T>(callback: () => T): T {
      return withDataStore(inner ?? store, callback);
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
      if (inner !== null) inner.invalidateDataKey(key);
      else pending?.push((s) => s.invalidateDataKey(key));
    },
    invalidateDataPrefix(prefix: DataResourceKey): void {
      if (inner !== null) inner.invalidateDataPrefix(prefix);
      else pending?.push((s) => s.invalidateDataPrefix(prefix));
    },
    areDataDependenciesConsistent(reads: FigDataReads): boolean {
      return inner?.areDataDependenciesConsistent(reads) ?? true;
    },
    commitDataDependencies(owner: object, reads?: FigDataReads): boolean {
      return inner?.commitDataDependencies(owner, reads) ?? true;
    },
    holdDataRead(reads: FigDataReads, canonicalKey: string): void {
      inner?.holdDataRead(reads, canonicalKey);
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
      pending = null;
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
