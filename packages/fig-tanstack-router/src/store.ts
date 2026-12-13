import { useCallback, useMemo, useSyncExternalStore } from "@bgub/fig";
import {
  createNonReactiveMutableStore,
  createNonReactiveReadonlyStore,
  type GetStoreConfig,
} from "@tanstack/router-core";
import { batch, createAtom, type Readable } from "@tanstack/store";
import { isServer } from "@tanstack/router-core/isServer";

declare module "@tanstack/router-core" {
  interface RouterReadableStore<TValue> extends Readable<TValue> {}
}

export const getStoreConfig: GetStoreConfig = (options) =>
  (isServer ?? options.isServer ?? typeof document === "undefined")
    ? {
        batch: (callback) => callback(),
        createMutableStore: createNonReactiveMutableStore,
        createReadonlyStore: createNonReactiveReadonlyStore,
      }
    : {
        batch,
        createMutableStore: createAtom,
        createReadonlyStore: createAtom,
      };

type ReadableRouterStore<TValue> = {
  get: () => TValue;
  subscribe?: Readable<TValue>["subscribe"];
};

export function useReadableStore<TValue, TSelected = TValue>(
  store: ReadableRouterStore<TValue>,
  select?: (value: TValue) => TSelected,
  equal: (previous: TSelected, next: TSelected) => boolean = Object.is,
): TSelected {
  // Server routers deliberately use TanStack's non-reactive stores. Reading
  // them directly avoids allocating subscription and memoized snapshot
  // closures that can never observe an update during an SSR render.
  if (store.subscribe === undefined) {
    const value = store.get();
    return (select === undefined ? value : select(value)) as TSelected;
  }

  const subscribe = useCallback(
    (onChange: () => void) => store.subscribe!(onChange).unsubscribe,
    [store],
  );
  const getSnapshot = useMemo(() => {
    let source: TValue | undefined;
    let selected: TSelected;
    let initialized = false;
    return () => {
      const nextSource = store.get();
      if (initialized && Object.is(source, nextSource)) return selected;
      const nextSelected = (
        select === undefined ? nextSource : select(nextSource)
      ) as TSelected;
      source = nextSource;
      if (initialized && equal(selected, nextSelected)) return selected;
      selected = nextSelected;
      initialized = true;
      return selected;
    };
  }, [equal, select, store]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
