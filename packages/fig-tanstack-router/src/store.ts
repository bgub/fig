import { useCallback, useMemo, useSyncExternalStore } from "@bgub/fig";
import {
  createNonReactiveMutableStore,
  createNonReactiveReadonlyStore,
  type GetStoreConfig,
  type RouterReadableStore,
  type RouterWritableStore,
} from "@tanstack/router-core";
import { isServer } from "@tanstack/router-core/isServer";

type StoreObserver<TValue> =
  | ((value: TValue) => void)
  | { next?: (value: TValue) => void };

type StoreSubscription = {
  unsubscribe: () => void;
};

declare module "@tanstack/router-core" {
  interface RouterReadableStore<TValue> {
    subscribe: (observer: StoreObserver<TValue>) => StoreSubscription;
  }
}

interface SourceNode {
  dependents: Set<DerivedNode>;
}

interface NotifiableNode {
  notify: () => void;
}

interface DerivedNode extends SourceNode, NotifiableNode {
  deps: Set<SourceNode>;
  invalidate: () => void;
}

let batchDepth = 0;
let activeDerived: DerivedNode | null = null;
const pendingNotifications = new Set<NotifiableNode>();

function batch(callback: () => void): void {
  batchDepth += 1;
  try {
    callback();
  } finally {
    batchDepth -= 1;
    if (batchDepth === 0) {
      while (pendingNotifications.size > 0) {
        const nodes = Array.from(pendingNotifications);
        pendingNotifications.clear();
        for (const node of nodes) node.notify();
      }
    }
  }
}

function trackSource(node: SourceNode): void {
  if (activeDerived !== null) {
    activeDerived.deps.add(node);
    node.dependents.add(activeDerived);
  }
}

function subscribeListeners<TValue>(
  listeners: Set<(value: TValue) => void>,
  observer: StoreObserver<TValue>,
  onUnsubscribe?: () => void,
): StoreSubscription {
  const listener =
    typeof observer === "function" ? observer : observer.next?.bind(observer);
  if (listener !== undefined) listeners.add(listener);
  return {
    unsubscribe() {
      if (listener !== undefined) listeners.delete(listener);
      onUnsubscribe?.();
    },
  };
}

function createMutableStore<TValue>(
  initialValue: TValue,
): RouterWritableStore<TValue> {
  let value = initialValue;
  const listeners = new Set<(value: TValue) => void>();
  const dependents = new Set<DerivedNode>();
  const node: SourceNode & NotifiableNode = {
    dependents,
    notify() {
      for (const listener of Array.from(listeners)) listener(value);
    },
  };

  return {
    get() {
      trackSource(node);
      return value;
    },
    set(nextOrUpdater: TValue | ((prev: TValue) => TValue)) {
      const next =
        typeof nextOrUpdater === "function"
          ? (nextOrUpdater as (prev: TValue) => TValue)(value)
          : nextOrUpdater;
      if (Object.is(value, next)) return;
      value = next;
      batch(() => {
        if (listeners.size > 0) pendingNotifications.add(node);
        for (const derived of Array.from(dependents)) derived.invalidate();
      });
    },
    subscribe: (observer) => subscribeListeners(listeners, observer),
  };
}

function createReadonlyStore<TValue>(
  read: () => TValue,
): RouterReadableStore<TValue> {
  let value: TValue;
  let lastNotified: TValue;
  let dirty = true;
  let hasNotified = false;
  const listeners = new Set<(value: TValue) => void>();
  const dependents = new Set<DerivedNode>();
  const deps = new Set<SourceNode>();

  function detachDeps(): void {
    for (const dep of deps) dep.dependents.delete(node);
    deps.clear();
  }

  function recompute(): TValue {
    detachDeps();
    const previous = activeDerived;
    activeDerived = node;
    try {
      value = read();
      dirty = false;
    } finally {
      activeDerived = previous;
    }
    return value;
  }

  const node: DerivedNode = {
    dependents,
    deps,
    invalidate() {
      if (dirty) return;
      dirty = true;
      if (listeners.size > 0) pendingNotifications.add(node);
      for (const derived of Array.from(dependents)) derived.invalidate();
    },
    notify() {
      if (listeners.size === 0) return;
      const next = dirty ? recompute() : value;
      if (hasNotified && Object.is(lastNotified, next)) return;
      lastNotified = next;
      hasNotified = true;
      for (const listener of Array.from(listeners)) listener(next);
    },
  };

  return {
    get() {
      trackSource(node);
      return dirty ? recompute() : value;
    },
    subscribe(observer) {
      const current = dirty ? recompute() : value;
      if (listeners.size === 0) {
        lastNotified = current;
        hasNotified = true;
      }
      return subscribeListeners(listeners, observer, () => {
        if (listeners.size === 0 && dependents.size === 0) {
          detachDeps();
          dirty = true;
          hasNotified = false;
        }
      });
    },
  };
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
        createMutableStore,
        createReadonlyStore,
      };

type ReadableRouterStore<TValue> = {
  get: () => TValue;
  subscribe?: (observer: StoreObserver<TValue>) => StoreSubscription;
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
