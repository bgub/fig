import type {
  DataResource,
  DataResourceLoadContext,
  DataResourceWatchContext,
  FigDataReads,
  FigDataStoreHandle,
} from "./data.ts";
import { describe, expect, it, vi } from "vitest";
import { dataResource } from "./index.ts";
import { createRendererDataStore } from "./internal.ts";

const flushMicrotasks = () =>
  new Promise<void>((resolve) => setTimeout(resolve));

function clientStore(schedule = vi.fn()) {
  return createRendererDataStore<object, null>({
    getLane: () => null,
    schedule,
    watchSources: true,
  });
}

function read<TArgs extends unknown[], T>(
  store: ReturnType<typeof clientStore>,
  owner: object,
  resource: DataResource<TArgs, T>,
  args: TArgs,
): T {
  const reads: FigDataReads = new Map();
  try {
    return store.readData(resource, args, reads);
  } finally {
    store.commitDataDependencies(owner, reads);
  }
}

function watched<T>(load?: () => T | Promise<T>) {
  const contexts: DataResourceWatchContext<T>[] = [];
  const resource = dataResource<[string], T>({
    key: (id) => ["watched", id],
    load: load === undefined ? undefined : () => load(),
    watch: (_id, context) => {
      contexts.push(context);
    },
  });
  return { contexts, resource };
}

describe("watched data resources", () => {
  it("starts a watch only after a committed read, never during render or preload", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore();
    store.hydrate([{ key: ["watched", "a"], value: "hydrated" }]);

    const speculative: FigDataReads = new Map();
    expect(store.readData(resource, ["a"], speculative)).toBe("hydrated");
    store.preloadData(resource, "a");
    await store.ensureData(resource, "a");
    await flushMicrotasks();
    expect(contexts).toHaveLength(0);

    store.commitDataDependencies({}, speculative);
    expect(contexts).toHaveLength(0);
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);
    expect(store.inspectDataEntries()[0]?.watching).toBe(true);
    store.dispose();
  });

  it("never starts watches in stores without watch support (server)", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    store.hydrate([{ key: ["watched", "a"], value: "hydrated" }]);
    const reads: FigDataReads = new Map();
    store.readData(resource, ["a"], reads);
    store.commitDataDependencies({}, reads);
    await flushMicrotasks();
    expect(contexts).toHaveLength(0);
    store.dispose();
  });

  it("publishes pushed values to subscribers after hydration commits", async () => {
    const schedule = vi.fn();
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore(schedule);
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "server" }]);

    expect(read(store, owner, resource, ["a"])).toBe("server");
    await flushMicrotasks();
    contexts[0]?.publish("local");

    expect(schedule).toHaveBeenCalledWith(owner, null);
    expect(read(store, owner, resource, ["a"])).toBe("local");
    store.dispose();
  });

  it("treats a published value as live, not as a transfer form", async () => {
    const contexts: DataResourceWatchContext<{ rows: string[] }>[] = [];
    const transferred: unknown[] = [];
    const resource = dataResource<[], { rows: string[] }>({
      key: () => ["watched-transfer"],
      load: (context) => {
        transferred.push(context.transferred);
        return { rows: (context.transferred as string[] | undefined) ?? [] };
      },
      transfer: (value) => value.rows,
      watch: (context) => {
        contexts.push(context);
      },
    });
    const store = clientStore();
    const owner = {};
    expect(read(store, owner, resource, [])).toEqual({ rows: [] });
    await flushMicrotasks();
    contexts[0]?.publish({ rows: ["updated"] });

    // The snapshot sends the transfer form of the published value...
    expect(store.snapshot()).toEqual([
      { key: ["watched-transfer"], value: ["updated"] },
    ]);
    // ...and a later read renders it rather than reloading from it.
    expect(read(store, owner, resource, [])).toEqual({ rows: ["updated"] });
    await store.refreshData(resource);
    expect(transferred).toEqual([undefined, undefined]);
    store.dispose();
  });

  it("replaces an unconsumed transfer form before comparing watch values", async () => {
    const contexts: DataResourceWatchContext<{ rows: string[] }>[] = [];
    const load = vi.fn(
      ({ transferred }: DataResourceLoadContext<string[]>) => ({
        rows: transferred ?? [],
      }),
    );
    const equals = vi.fn(
      (previous: { rows: string[] }, next: { rows: string[] }) =>
        previous.rows.join(",") === next.rows.join(","),
    );
    const resource = dataResource<[], { rows: string[] }, string[]>({
      key: () => ["watched-transfer-replacement"],
      load,
      equals,
      transfer: (value) => value.rows,
      watch: (context) => contexts.push(context),
    });
    const schedule = vi.fn();
    const store = clientStore(schedule);
    const owner = {};
    read(store, owner, resource, []);
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);

    store.hydrate([{ key: resource.key(), value: ["server"] }]);
    const published = { rows: ["local"] };
    contexts[0]!.publish(published);
    expect(equals).not.toHaveBeenCalled();
    expect(read(store, owner, resource, [])).toBe(published);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.snapshot()).toEqual([
      { key: resource.key(), value: ["local"] },
    ]);

    // Once a live value is installed, equal publications still retain it.
    schedule.mockClear();
    contexts[0]!.publish({ rows: ["local"] });
    expect(equals).toHaveBeenCalledTimes(1);
    expect(schedule).not.toHaveBeenCalled();
    expect(read(store, owner, resource, [])).toBe(published);

    await store.refreshData(resource);
    expect(load.mock.calls.map(([context]) => context.transferred)).toEqual([
      undefined,
      undefined,
    ]);
    store.dispose();
  });

  it("keeps one watch through owner churn and stops it on release", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore();
    const first = {};
    const second = {};
    store.hydrate([{ key: ["watched", "a"], value: "v" }]);

    read(store, first, resource, ["a"]);
    await flushMicrotasks();
    // A replacement owner subscribes in the same turn the old one leaves.
    store.releaseDataOwner(first);
    read(store, second, resource, ["a"]);
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.signal.aborted).toBe(false);

    store.releaseDataOwner(second);
    await flushMicrotasks();
    expect(contexts[0]?.signal.reason).toBe("released");
    const [entry] = store.inspectDataEntries();
    expect(entry?.stale).toBe(true);
    expect(entry?.watching).toBeUndefined();

    // Publishing after release is inert.
    contexts[0]?.publish("late");
    expect(store.inspectDataEntries()[0]?.value).toBe("v");
    store.dispose();
  });

  it("aborts the watch with the eviction and disposal reasons", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore();
    store.hydrate([{ key: ["watched", "a"], value: "v" }]);
    read(store, {}, resource, ["a"]);
    await flushMicrotasks();
    store.dispose();
    expect(contexts[0]?.signal.reason).toBe("store-disposed");
  });

  it("lets a publish supersede an in-flight load", async () => {
    let resolveLoad: (value: string) => void = () => undefined;
    const { contexts, resource } = watched(
      () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const store = clientStore();
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "old" }]);
    read(store, owner, resource, ["a"]);
    await flushMicrotasks();

    const refresh = store.refreshData(resource, "a");
    contexts[0]?.publish("pushed");
    expect(await refresh).toMatchObject({ status: "aborted" });
    resolveLoad("loaded");
    await flushMicrotasks();
    expect(read(store, owner, resource, ["a"])).toBe("pushed");
    store.dispose();
  });

  it("skips publishes the resource considers equal", async () => {
    const schedule = vi.fn();
    const contexts: DataResourceWatchContext<{ n: number }>[] = [];
    const resource = dataResource<[], { n: number }>({
      key: () => ["equal"],
      equals: (a, b) => a.n === b.n,
      load: () => ({ n: 1 }),
      watch: (context) => {
        contexts.push(context);
      },
    });
    const store = clientStore(schedule);
    const owner = {};
    store.hydrate([{ key: ["equal"], value: { n: 1 } }]);
    const first = read(store, owner, resource, []);
    await flushMicrotasks();
    schedule.mockClear();

    contexts[0]?.publish({ n: 1 });
    expect(schedule).not.toHaveBeenCalled();
    expect(read(store, owner, resource, [])).toBe(first);

    contexts[0]?.publish({ n: 2 });
    expect(schedule).toHaveBeenCalledTimes(1);
    store.dispose();
  });

  it("suspends a push-only read until the first publish", async () => {
    const { contexts, resource } = watched<string>();
    const store = clientStore();
    const owner = {};

    let thrown: unknown;
    try {
      read(store, owner, resource, ["a"]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Promise);
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);

    contexts[0]?.publish("first");
    await thrown;
    expect(read(store, owner, resource, ["a"])).toBe("first");
    await flushMicrotasks();
    // The committed reader now owns the same watch.
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.signal.aborted).toBe(false);
    store.dispose();
  });

  it("treats failures like refresh failures", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore();
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "visible" }]);
    read(store, owner, resource, ["a"]);
    await flushMicrotasks();

    const error = new Error("socket closed");
    contexts[0]?.fail(error);
    expect(read(store, owner, resource, ["a"])).toBe("visible");
    expect(store.inspectDataEntries()[0]?.refreshError).toBe(error);

    const pushOnly = watched<string>();
    try {
      read(store, owner, pushOnly.resource, ["b"]);
    } catch {}
    await flushMicrotasks();
    pushOnly.contexts[0]?.fail(error);
    expect(() => read(store, owner, pushOnly.resource, ["b"])).toThrow(error);
    store.dispose();
  });

  it("converts a synchronously throwing watch into a failure", async () => {
    const error = new Error("boom");
    let starts = 0;
    const resource = dataResource<[], string>({
      key: () => ["throws"],
      load: () => "loaded",
      watch: () => {
        starts += 1;
        throw error;
      },
    });
    const owner = {};
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => {
        queueMicrotask(() => {
          if (starts < 5) read(store, subscriber, resource, []);
        });
      },
      watchSources: true,
    });
    store.hydrate([{ key: ["throws"], value: "visible" }]);
    read(store, owner, resource, []);
    await flushMicrotasks();
    await flushMicrotasks();
    await flushMicrotasks();
    expect(starts).toBe(1);
    expect(store.inspectDataEntries()[0]?.refreshError).toBe(error);
    store.dispose();
  });

  it("does not restart a rejected push-only watch while another retainer remains", async () => {
    let starts = 0;
    const resource = dataResource<[], string>({
      key: () => ["push-retained-throw"],
      watch: () => {
        starts += 1;
        throw new Error("boom");
      },
    });
    const store = clientStore();
    const firstReads: FigDataReads = new Map();
    const secondReads: FigDataReads = new Map();
    let pending: Promise<unknown> | undefined;
    try {
      store.readData(resource, [], firstReads);
    } catch (thrown) {
      pending = thrown as Promise<unknown>;
    }
    try {
      store.readData(resource, [], secondReads);
    } catch {}
    await pending;
    expect(starts).toBe(1);

    // Releasing one retainer while another remains must not auto-retry the
    // rejected watch without an explicit invalidation.
    store.releaseDataReads(firstReads);
    await flushMicrotasks();
    expect(starts).toBe(1);
    store.releaseDataReads(secondReads);
    store.dispose();
  });

  it("exposes refresh and invalidate bound to the watched key", async () => {
    let loads = 0;
    const { contexts, resource } = watched(() => `load ${++loads}`);
    const store = clientStore();
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "hydrated" }]);
    read(store, owner, resource, ["a"]);
    await flushMicrotasks();

    await contexts[0]?.refresh();
    expect(read(store, owner, resource, ["a"])).toBe("load 1");

    contexts[0]?.invalidate();
    expect(store.inspectDataEntries()[0]?.stale).toBe(true);
    store.dispose();
  });

  it("keeps the visible value when a reload is equal", async () => {
    const schedule = vi.fn();
    const signals: AbortSignal[] = [];
    let version = 1;
    const resource = dataResource<[], { n: number }>({
      key: () => ["equal-reload"],
      equals: (a, b) => a.n === b.n,
      load: ({ signal }) => {
        signals.push(signal);
        return { n: version };
      },
    });
    const store = clientStore(schedule);
    const owner = {};
    await store.ensureData(resource);
    const first = read(store, owner, resource, []);
    store.invalidateData(resource);
    schedule.mockClear();

    const result = await store.refreshData(resource);
    expect(result).toEqual({ status: "fulfilled", value: first });
    expect(schedule).not.toHaveBeenCalled();
    expect(read(store, owner, resource, [])).toBe(first);
    expect(store.inspectDataEntries()[0]?.stale).toBe(false);
    // The original generation stays authoritative; the equal one retires.
    expect(signals[0]?.aborted).toBe(false);
    expect(signals[1]?.reason).toBe("superseded");

    version = 2;
    await store.refreshData(resource);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(read(store, owner, resource, [])).toEqual({ n: 2 });
    expect(signals[0]?.reason).toBe("superseded");
    store.dispose();
  });

  it("re-reads a notification-only source through refresh", async () => {
    const schedule = vi.fn();
    const rows = ["a"];
    const notify = new EventTarget();
    const resource = dataResource<[], string[]>({
      key: () => ["notified"],
      equals: (a, b) => a.join() === b.join(),
      load: () => [...rows],
      watch: ({ refresh, signal }) => {
        notify.addEventListener("change", refresh, { signal });
      },
    });
    const store = clientStore(schedule);
    const owner = {};
    await store.ensureData(resource);
    read(store, owner, resource, []);
    await flushMicrotasks();
    schedule.mockClear();

    // A change notification for rows this key does not show re-renders nothing.
    notify.dispatchEvent(new Event("change"));
    await flushMicrotasks();
    expect(schedule).not.toHaveBeenCalled();

    rows.push("b");
    notify.dispatchEvent(new Event("change"));
    await flushMicrotasks();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(read(store, owner, resource, [])).toEqual(["a", "b"]);
    store.dispose();
  });

  it("treats identical values as unchanged by default", async () => {
    const schedule = vi.fn();
    const shared = { n: 1 };
    const contexts: DataResourceWatchContext<{ n: number }>[] = [];
    const resource = dataResource<[], { n: number }>({
      key: () => ["identical"],
      load: () => shared,
      watch: (context) => {
        contexts.push(context);
      },
    });
    const store = clientStore(schedule);
    const owner = {};
    await store.ensureData(resource);
    read(store, owner, resource, []);
    await flushMicrotasks();
    schedule.mockClear();

    contexts[0]?.publish(shared);
    await store.refreshData(resource);
    expect(schedule).not.toHaveBeenCalled();

    contexts[0]?.publish({ n: 1 });
    expect(schedule).toHaveBeenCalledTimes(1);
    store.dispose();
  });
});

describe("per-resource retention", () => {
  function retained(inactiveRetentionMs?: number) {
    const signals: AbortSignal[] = [];
    const resource = dataResource<[], string>({
      key: () => ["retained", String(inactiveRetentionMs)],
      inactiveRetentionMs,
      load: ({ signal }) => {
        signals.push(signal);
        return "value";
      },
    });
    return { resource, signals };
  }

  it("overrides the store's inactive retention for its own entries", async () => {
    vi.useFakeTimers();
    try {
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        inactiveRetentionMs: 60_000,
        schedule: () => undefined,
        watchSources: true,
      });
      const short = retained(1_000);
      const forever = retained(Number.POSITIVE_INFINITY);
      const fallback = retained();
      for (const { resource } of [short, forever, fallback]) {
        const owner = {};
        read(store, owner, resource, []);
        store.releaseDataOwner(owner);
      }

      vi.advanceTimersByTime(1_000);
      expect(short.signals[0]?.reason).toBe("evicted");
      expect(fallback.signals[0]?.aborted).toBe(false);

      vi.advanceTimersByTime(59_000);
      expect(fallback.signals[0]?.reason).toBe("evicted");

      vi.advanceTimersByTime(24 * 60 * 60 * 1_000);
      expect(forever.signals[0]?.aborted).toBe(false);
      expect(store.inspectDataEntries()).toHaveLength(1);
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies to hydrated entries once a resource reads them", () => {
    vi.useFakeTimers();
    try {
      const store = clientStore();
      const { resource } = retained(500);
      store.hydrate([{ key: ["retained", "500"], value: "server" }]);
      const owner = {};
      read(store, owner, resource, []);
      store.releaseDataOwner(owner);
      vi.advanceTimersByTime(500);
      expect(store.inspectDataEntries()).toHaveLength(0);
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("watch review fixes", () => {
  it("keeps the visible generation when an equal publish lands during a refresh", async () => {
    const schedule = vi.fn();
    const signals: AbortSignal[] = [];
    const shared = { rows: ["a"] };
    let resolveRefresh: (value: { rows: string[] }) => void = () => undefined;
    const contexts: DataResourceWatchContext<{ rows: string[] }>[] = [];
    const resource = dataResource<[], { rows: string[] }>({
      key: () => ["equal-during-refresh"],
      load: ({ signal }) => {
        signals.push(signal);
        if (signals.length === 1) return shared;
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      },
      watch: (context) => {
        contexts.push(context);
      },
    });
    const store = clientStore(schedule);
    const owner = {};
    await store.ensureData(resource);
    read(store, owner, resource, []);
    await flushMicrotasks();
    schedule.mockClear();

    const refresh = store.refreshData(resource);
    contexts[0]?.publish(shared);

    expect(await refresh).toMatchObject({
      status: "aborted",
      reason: "superseded",
    });
    expect(signals[0]?.aborted).toBe(false);
    expect(signals[1]?.reason).toBe("superseded");
    expect(schedule).not.toHaveBeenCalled();
    resolveRefresh({ rows: ["late"] });
    await flushMicrotasks();
    expect(read(store, owner, resource, [])).toBe(shared);
    store.dispose();
  });

  it("clears failure state when an equal value is published", async () => {
    const { contexts, resource } = watched(() => "loaded");
    const store = clientStore();
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "visible" }]);
    read(store, owner, resource, ["a"]);
    await flushMicrotasks();

    contexts[0]?.fail(new Error("socket closed"));
    expect(store.inspectDataEntries()[0]).toMatchObject({ stale: true });
    contexts[0]?.publish("visible");
    const [entry] = store.inspectDataEntries();
    expect(entry?.refreshError).toBeUndefined();
    expect(entry?.stale).toBe(false);
    store.dispose();
  });

  it("stops a push-only watch when the read that started it is discarded", async () => {
    const store = clientStore();
    const { contexts, resource } = watched<string>();
    const reads: FigDataReads = new Map();
    let suspended: unknown;
    try {
      store.readData(resource, ["a"], reads);
    } catch (thenable) {
      suspended = thenable;
    }
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);

    // The render attempt is thrown away without committing.
    store.releaseDataReads(reads);
    await flushMicrotasks();
    expect(contexts[0]?.signal.reason).toBe("released");
    expect(store.inspectDataEntries()).toHaveLength(0);
    // The suspended reader is woken rather than left waiting forever.
    await expect(suspended).resolves.toMatchObject({ status: "aborted" });
    store.dispose();
  });

  it("lets a fallback boundary hold a slow push-only watch indefinitely", async () => {
    vi.useFakeTimers();
    try {
      const schedule = vi.fn();
      const store = clientStore(schedule);
      const { contexts, resource } = watched<string>();
      const child = {};
      const boundary = {};
      const childReads: FigDataReads = new Map();
      expect(() => store.readData(resource, ["a"], childReads)).toThrow();
      // Suspense takes the suspended read over, discards the child's attempt,
      // and commits its fallback.
      const boundaryReads: FigDataReads = new Map();
      for (const [key] of childReads) store.holdDataRead(boundaryReads, key);
      store.releaseDataReads(childReads);
      store.commitDataDependencies(boundary, boundaryReads);
      await vi.advanceTimersByTimeAsync(10 * 60 * 1_000);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]?.signal.aborted).toBe(false);

      // The first value wakes the boundary; the revealed child subscribes and
      // the boundary lets go, without restarting the watch.
      contexts[0]?.publish("first");
      expect(schedule).toHaveBeenCalledWith(boundary, null);
      expect(read(store, child, resource, ["a"])).toBe("first");
      store.commitDataDependencies(boundary);
      await vi.advanceTimersByTimeAsync(0);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]?.signal.aborted).toBe(false);

      store.releaseDataOwner(child);
      await vi.advanceTimersByTimeAsync(0);
      expect(contexts[0]?.signal.reason).toBe("released");
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops a held push-only watch when its fallback boundary unmounts", async () => {
    const store = clientStore();
    const { contexts, resource } = watched<string>();
    const boundary = {};
    const childReads: FigDataReads = new Map();
    expect(() => store.readData(resource, ["a"], childReads)).toThrow();
    const boundaryReads: FigDataReads = new Map();
    for (const [key] of childReads) store.holdDataRead(boundaryReads, key);
    store.releaseDataReads(childReads);
    store.commitDataDependencies(boundary, boundaryReads);
    await flushMicrotasks();
    expect(contexts[0]?.signal.aborted).toBe(false);

    store.releaseDataOwner(boundary);
    await flushMicrotasks();
    // Nothing else waits for a value, so the entry itself is discarded.
    expect(contexts[0]?.signal.reason).toBe("evicted");
    expect(store.inspectDataEntries()).toHaveLength(0);
    store.dispose();
  });

  it("resolves watch refresh() with the refresh outcome", async () => {
    let loads = 0;
    const { contexts, resource } = watched(() => `load ${++loads}`);
    const store = clientStore();
    const owner = {};
    store.hydrate([{ key: ["watched", "a"], value: "hydrated" }]);
    read(store, owner, resource, ["a"]);
    await flushMicrotasks();

    expect(await contexts[0]?.refresh()).toEqual({
      status: "fulfilled",
      value: "load 1",
    });
    store.releaseDataOwner(owner);
    await flushMicrotasks();
    expect(await contexts[0]?.refresh()).toMatchObject({
      status: "aborted",
      reason: "released",
    });

    const pushOnly = watched<string>();
    try {
      read(store, owner, pushOnly.resource, ["b"]);
    } catch {}
    await flushMicrotasks();
    expect(await pushOnly.contexts[0]?.refresh()).toMatchObject({
      status: "unsupported",
    });
    store.dispose();
  });
});

describe("data handle in load and watch", () => {
  function connectionAndRows() {
    const connectionSignals: AbortSignal[] = [];
    const connection = dataResource<[string], { rows: string[] }>({
      key: (user) => ["connection", user],
      inactiveRetentionMs: 1_000,
      load: (_user, { signal }) => {
        connectionSignals.push(signal);
        return { rows: ["a", "b"] };
      },
    });
    const rows = dataResource<[string], string[]>({
      key: (user) => ["rows", user],
      inactiveRetentionMs: 1_000,
      load: async (user, { data }) =>
        (await data.ensureData(connection, user)).rows,
      watch: (user, { data, publish, signal }) => {
        void data.ensureData(connection, user).then((open) => {
          if (!signal.aborted) publish(open.rows);
        });
      },
    });
    return { connection, connectionSignals, rows };
  }

  it("keeps an ensured dependency cached while the dependent is visible", async () => {
    vi.useFakeTimers();
    try {
      const store = clientStore();
      const { connectionSignals, rows } = connectionAndRows();
      const owner = {};
      await store.ensureData(rows, "ben");
      expect(read(store, owner, rows, ["ben"])).toEqual(["a", "b"]);
      await vi.advanceTimersByTimeAsync(60_000);
      // Nothing reads the connection directly, but the rows still need it.
      expect(connectionSignals[0]?.aborted).toBe(false);

      store.releaseDataOwner(owner);
      // Rows evict after their retention, which releases the connection,
      // which then evicts after its own retention.
      await vi.advanceTimersByTimeAsync(1_000);
      expect(connectionSignals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(connectionSignals[0]?.reason).toBe("evicted");
      expect(store.inspectDataEntries()).toHaveLength(0);
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs dependent loads against the request store on the server", async () => {
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    const { rows } = connectionAndRows();
    expect(await store.ensureData(rows, "ben")).toEqual(["a", "b"]);
    expect(
      store
        .snapshot()
        .map((entry) => entry.key[0])
        .sort(),
    ).toEqual(["connection", "rows"]);
    store.dispose();
  });
});

describe("ownership across cancellation and eviction", () => {
  it("ends a dependent's wait when its parent stops", async () => {
    const store = clientStore();
    const feed = watched<string>();
    const parentContexts: DataResourceWatchContext<string>[] = [];
    const parent = dataResource<[], string>({
      key: () => ["parent"],
      load: () => "parent",
      watch: (context) => {
        parentContexts.push(context);
      },
    });
    const owner = {};
    await store.ensureData(parent);
    read(store, owner, parent, []);
    await flushMicrotasks();
    const wait = parentContexts[0]?.data.ensureData(feed.resource, "a");
    await flushMicrotasks();
    expect(feed.contexts).toHaveLength(1);

    store.releaseDataOwner(owner);
    await expect(wait).rejects.toBe("released");
    await flushMicrotasks();
    // Nothing else waited for the feed, so its watch stopped with it.
    expect(feed.contexts[0]?.signal.aborted).toBe(true);
    expect(
      store.inspectDataEntries().some((entry) => entry.key[0] === "watched"),
    ).toBe(false);
    store.dispose();
  });

  it("rejects a retired watch's dependency read without creating an entry", async () => {
    const store = clientStore();
    const { contexts, resource } = watched(() => "parent");
    const load = vi.fn(() => "value");
    const dependency = dataResource({
      key: () => ["late-dependency"],
      load,
    });
    const owner = {};
    try {
      read(store, owner, resource, ["parent"]);
      await flushMicrotasks();
      const context = contexts[0]!;
      store.releaseDataOwner(owner);
      await flushMicrotasks();
      expect(context.signal.reason).toBe("released");

      await expect(context.data.ensureData(dependency)).rejects.toBe(
        "released",
      );
      expect(load).not.toHaveBeenCalled();
      expect(
        store
          .inspectDataEntries()
          .filter((entry) => entry.key[0] === "late-dependency"),
      ).toEqual([]);
    } finally {
      store.dispose();
    }
  });

  it("rejects a retired loader's dependency read without creating an entry", async () => {
    const store = clientStore();
    const contexts: DataResourceLoadContext[] = [];
    const parent = dataResource({
      key: () => ["parent"],
      load: (context) => {
        contexts.push(context);
        return contexts.length;
      },
    });
    const load = vi.fn(() => "value");
    const dependency = dataResource({
      key: () => ["late-dependency"],
      load,
    });
    try {
      await expect(store.ensureData(parent)).resolves.toBe(1);
      const context = contexts[0]!;
      await expect(store.refreshData(parent)).resolves.toEqual({
        status: "fulfilled",
        value: 2,
      });
      expect(context.signal.reason).toBe("superseded");

      await expect(context.data.ensureData(dependency)).rejects.toBe(
        "superseded",
      );
      expect(load).not.toHaveBeenCalled();
      expect(
        store
          .inspectDataEntries()
          .filter((entry) => entry.key[0] === "late-dependency"),
      ).toEqual([]);
    } finally {
      store.dispose();
    }
  });

  it("does not cancel other callers waiting on the same dependency", async () => {
    const store = clientStore();
    const feed = watched<string>();
    const parentContexts: DataResourceWatchContext<string>[] = [];
    const parent = dataResource<[], string>({
      key: () => ["parent"],
      load: () => "parent",
      watch: (context) => {
        parentContexts.push(context);
      },
    });
    const other = store.ensureData(feed.resource, "a");
    const owner = {};
    await store.ensureData(parent);
    read(store, owner, parent, []);
    await flushMicrotasks();
    const parentWait = parentContexts[0]?.data.ensureData(feed.resource, "a");

    store.releaseDataOwner(owner);
    await expect(parentWait).rejects.toBe("released");
    await flushMicrotasks();
    expect(feed.contexts).toHaveLength(1);
    expect(feed.contexts[0]?.signal.aborted).toBe(false);
    feed.contexts[0]?.publish("value");
    await expect(other).resolves.toBe("value");
    store.dispose();
  });

  it.each(["published", "hydrated"])(
    "restarts a push-only dependency's watch when a dependent acquires its %s value",
    async (origin) => {
      const store = clientStore();
      const feed = watched<string>();
      if (origin === "published") {
        const first = store.ensureData(feed.resource, "a");
        await flushMicrotasks();
        feed.contexts[0]?.publish("cached");
        await first;
        await flushMicrotasks();
        // The caller finished, so the watch stopped and left a stale value.
        expect(feed.contexts[0]?.signal.reason).toBe("released");
      } else {
        store.hydrate([{ key: ["watched", "a"], value: "cached" }]);
      }
      const watchesBefore = feed.contexts.length;

      const parentContexts: DataResourceWatchContext<string>[] = [];
      const parent = dataResource<[], string>({
        key: () => ["parent"],
        load: () => "parent",
        watch: (context) => {
          parentContexts.push(context);
        },
      });
      const owner = {};
      await store.ensureData(parent);
      read(store, owner, parent, []);
      await flushMicrotasks();
      await expect(
        parentContexts[0]?.data.ensureData(feed.resource, "a"),
      ).resolves.toBe("cached");
      await flushMicrotasks();
      expect(feed.contexts).toHaveLength(watchesBefore + 1);
      const restarted = feed.contexts.at(-1);
      expect(restarted?.signal.aborted).toBe(false);
      restarted?.publish("fresh");
      expect(
        store.inspectDataEntries().find((e) => e.key[0] === "watched"),
      ).toMatchObject({ value: "fresh", watching: true });

      // Retiring the dependent releases the watch again.
      store.releaseDataOwner(owner);
      await flushMicrotasks();
      expect(restarted?.signal.reason).toBe("released");
      store.dispose();
    },
  );

  it("does not evict an entry an uncommitted render still holds", async () => {
    const store = clientStore();
    const { contexts, resource } = watched<string>();
    const boundary = {};
    const pendingReads: FigDataReads = new Map();
    expect(() => store.readData(resource, ["a"], pendingReads)).toThrow();
    // A committed boundary also waits on the key...
    const boundaryReads: FigDataReads = new Map();
    for (const [key] of pendingReads) store.holdDataRead(boundaryReads, key);
    store.commitDataDependencies(boundary, boundaryReads);
    await flushMicrotasks();

    // ...and goes away while the other render is still in progress.
    store.releaseDataOwner(boundary);
    await flushMicrotasks();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.signal.aborted).toBe(false);
    expect(store.inspectDataEntries()).toHaveLength(1);

    store.releaseDataReads(pendingReads);
    await flushMicrotasks();
    expect(contexts[0]?.signal.aborted).toBe(true);
    expect(store.inspectDataEntries()).toHaveLength(0);
    store.dispose();
  });

  it("keeps a held value through inactive cleanup", async () => {
    vi.useFakeTimers();
    try {
      const store = clientStore();
      const contexts: DataResourceWatchContext<string>[] = [];
      const resource = dataResource<[], string>({
        key: () => ["held-value"],
        inactiveRetentionMs: 0,
        watch: (context) => {
          contexts.push(context);
        },
      });
      const reads: FigDataReads = new Map();
      expect(() => store.readData(resource, [], reads)).toThrow();
      await vi.advanceTimersByTimeAsync(0);
      contexts[0]?.publish("value");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.inspectDataEntries()[0]?.value).toBe("value");

      store.releaseDataReads(reads);
      await vi.advanceTimersByTimeAsync(0);
      expect(store.inspectDataEntries()).toHaveLength(0);
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each([false, true])(
  "settles comparator failures with an async loader: %s",
  async (asyncLoader) => {
    const error = new Error("comparison failed");
    const signals: AbortSignal[] = [];
    let comparisonFails = true;
    let version = 0;
    const resource = dataResource<[], { version: number }>({
      key: () => ["throwing-comparator"],
      load: ({ signal }) => {
        signals.push(signal);
        const value = { version: ++version };
        return asyncLoader ? Promise.resolve(value) : value;
      },
      equals: (previous, next) => {
        if (comparisonFails) throw error;
        return previous.version === next.version;
      },
    });
    const store = clientStore();
    try {
      const original = await store.ensureData(resource);
      expect(await store.refreshData(resource)).toEqual({
        status: "rejected",
        error,
        staleValue: original,
      });
      expect(store.inspectDataEntries()[0]).toMatchObject({
        status: "fulfilled",
        stale: true,
        refreshError: error,
      });
      expect(await store.ensureData(resource)).toBe(original);
      expect(signals).toHaveLength(2);
      expect(signals[0]?.aborted).toBe(false);
      expect(signals[1]?.reason).toBe(error);

      comparisonFails = false;
      expect(await store.refreshData(resource)).toEqual({
        status: "fulfilled",
        value: { version: 3 },
      });
      expect(signals[0]?.reason).toBe("superseded");
      expect(store.inspectDataEntries()[0]?.refreshError).toBeUndefined();
    } finally {
      store.dispose();
    }
  },
);

it("keeps a pending load through read handoff until its committed owner leaves", async () => {
  let signal: AbortSignal | undefined;
  const resource = dataResource<[], string>({
    key: () => ["abandoned-loader"],
    load: (context) => {
      signal = context.signal;
      return new Promise<string>(() => undefined);
    },
  });
  const store = clientStore();
  try {
    const first: FigDataReads = new Map();
    const second: FigDataReads = new Map();
    expect(() => store.readData(resource, [], first)).toThrow();
    expect(() => store.readData(resource, [], second)).toThrow();
    store.releaseDataReads(first);
    await flushMicrotasks();
    expect(signal?.aborted).toBe(false);
    const owner = {};
    store.commitDataDependencies(owner, second);
    store.releaseDataReads(second);
    await flushMicrotasks();
    expect(signal?.aborted).toBe(false);
    store.releaseDataOwner(owner);
    await flushMicrotasks();
    expect(signal?.reason).toBe("evicted");
    expect(store.inspectDataEntries()).toEqual([]);
  } finally {
    store.dispose();
  }
});

it("releases repeated dependency acquisitions only with their owning generations", async () => {
  vi.useFakeTimers();
  const store = clientStore();
  let dependencySignal: AbortSignal | undefined;
  const dependency = dataResource<[], string>({
    key: () => ["shared-retained-dependency"],
    inactiveRetentionMs: 0,
    load: ({ signal }) => {
      dependencySignal = signal;
      return "connection";
    },
  });
  const parent = dataResource<[string], string>({
    key: (id) => ["retaining-parent", id],
    inactiveRetentionMs: 0,
    load: async (id, { data }) => {
      await data.ensureData(dependency);
      await data.ensureData(dependency);
      return id;
    },
  });
  try {
    await Promise.all([
      store.ensureData(parent, "a"),
      store.ensureData(parent, "b"),
    ]);
    const first = {};
    const second = {};
    read(store, first, parent, ["a"]);
    read(store, second, parent, ["b"]);
    // Expire the preload window; only the parent generations now retain it.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dependencySignal?.aborted).toBe(false);

    store.releaseDataOwner(first);
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencySignal?.aborted).toBe(false);
    expect(store.inspectDataEntries()).toHaveLength(2);

    store.releaseDataOwner(second);
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencySignal?.reason).toBe("evicted");
    expect(store.inspectDataEntries()).toEqual([]);
  } finally {
    store.dispose();
    vi.useRealTimers();
  }
});

it("acquires dependent entries once and skips lookup when already aborted", async () => {
  const store = clientStore();
  let keyCalls = 0;
  let capturedData: FigDataStoreHandle | undefined;
  let parentSignal: AbortSignal | undefined;
  const dependency = dataResource<[string], string>({
    key: (id) => {
      keyCalls += 1;
      return ["single-lookup-dep", id];
    },
    load: (id) => `dep:${id}`,
  });
  const parent = dataResource<[], string>({
    key: () => ["single-lookup-parent"],
    load: async ({ data, signal }) => {
      capturedData = data;
      parentSignal = signal;
      return await data.ensureData(dependency, "one");
    },
  });
  try {
    // Cache miss: one lookup to acquire/start, one re-inspection after await.
    expect(await store.ensureData(parent)).toBe("dep:one");
    expect(keyCalls).toBe(2);

    // Cache hit: one lookup total (no separate dependentHandle pre-lookup).
    keyCalls = 0;
    await store.refreshData(parent);
    expect(keyCalls).toBe(1);

    // Retiring the parent aborts its signal; a late ensureData rejects before
    // normalizing the key or creating an entry.
    await store.refreshData(parent);
    expect(parentSignal?.aborted).toBe(true);
    keyCalls = 0;
    await expect(capturedData!.ensureData(dependency, "two")).rejects.toBe(
      "superseded",
    );
    expect(keyCalls).toBe(0);
    expect(
      store
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey.includes("two")),
    ).toBeUndefined();
  } finally {
    store.dispose();
  }
});

it("keeps an in-flight refresh active across watch failure and records undefined rejections", async () => {
  const store = clientStore();
  let watchContext: DataResourceWatchContext<string> | undefined;
  let resolveRefresh!: (value: string) => void;
  let rejectSecondRefresh!: (reason?: unknown) => void;
  let loads = 0;
  const resource = dataResource<[], string>({
    key: () => ["watch-fail-in-flight"],
    load: () => {
      loads += 1;
      if (loads === 1) return "v1";
      if (loads === 2) {
        return new Promise<string>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return new Promise<string>((_resolve, reject) => {
        rejectSecondRefresh = reject;
      });
    },
    watch: (context) => {
      watchContext = context;
    },
  });
  try {
    const owner = {};
    expect(read(store, owner, resource, [])).toBe("v1");
    await flushMicrotasks();
    expect(watchContext).toBeDefined();

    const firstRefresh = store.refreshData(resource);
    const watchError = new Error("socket dropped");
    watchContext!.fail(watchError);
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "refreshing",
      stale: true,
      pending: true,
      refreshError: watchError,
      value: "v1",
    });

    resolveRefresh("v2");
    expect(await firstRefresh).toEqual({ status: "fulfilled", value: "v2" });
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "fulfilled",
      stale: false,
      pending: false,
      refreshError: undefined,
      value: "v2",
    });

    // Rejecting a refresh with `undefined` must still block auto-revalidation.
    const secondRefresh = store.refreshData(resource);
    rejectSecondRefresh(undefined);
    expect(await secondRefresh).toEqual({
      status: "rejected",
      error: undefined,
      staleValue: "v2",
    });
    expect(loads).toBe(3);
    expect(read(store, owner, resource, [])).toBe("v2");
    expect(loads).toBe(3);

    store.releaseDataOwner(owner);
  } finally {
    store.dispose();
  }
});

it("aborts dependent ensureData if reentrant key or onEntryChange retires the signal on miss or hit", async () => {
  const store = clientStore();
  let loads = 0;
  let onKey: (() => void) | null = null;
  const dependency = dataResource<[string], string>({
    key: (id) => {
      onKey?.();
      return ["reentrant-abort-dep", id];
    },
    load: (id) => {
      loads += 1;
      return `dep:${id}`;
    },
  });
  let parentLoadCount = 0;
  let pendingEnsure: Promise<string> | undefined;
  const parent = dataResource<[string], string>({
    key: (target) => ["reentrant-abort-parent", target],
    load: (target, { data }) => {
      parentLoadCount += 1;
      if (parentLoadCount === 1) {
        onKey = () => {
          onKey = null;
          // Synchronously supersede parent while its dependent key() runs.
          store.hydrate([
            { key: ["reentrant-abort-parent", target], value: "hydrated" },
          ]);
        };
        pendingEnsure = data.ensureData(dependency, target);
      }
      return `parent:${parentLoadCount}`;
    },
  });

  try {
    // 1) Cache miss: reentrant abort inside key() rejects without starting load
    // or leaving an empty pending entry behind.
    await store.ensureData(parent, "miss");
    await expect(pendingEnsure!).rejects.toBe("superseded");
    expect(loads).toBe(0);
    expect(
      store
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey.includes("reentrant-abort-dep")),
    ).toBeUndefined();

    // 2) Cache hit: reentrant abort inside key() rejects instead of returning
    // the cached value.
    expect(await store.ensureData(dependency, "hit")).toBe("dep:hit");
    expect(loads).toBe(1);
    parentLoadCount = 0;
    await store.refreshData(parent, "hit");
    await expect(pendingEnsure!).rejects.toBe("superseded");
    expect(loads).toBe(1);
  } finally {
    store.dispose();
  }
});

it("aborts dependent ensureData if onEntryChange synchronously retires the signal on creation", async () => {
  let onEntry: (() => void) | null = null;
  const store = createRendererDataStore<object, null>({
    getLane: () => null,
    onEntryChange: () => {
      onEntry?.();
    },
    schedule: vi.fn(),
    watchSources: true,
  });
  let loads = 0;
  const dependency = dataResource<[], string>({
    key: () => ["on-entry-abort-dep"],
    load: () => {
      loads += 1;
      return "dep";
    },
  });
  let runs = 0;
  let pendingEnsure: Promise<string> | undefined;
  const parent = dataResource<[], string>({
    key: () => ["on-entry-abort-parent"],
    load: ({ data }) => {
      runs += 1;
      if (runs === 1) {
        onEntry = () => {
          onEntry = null;
          store.hydrate([
            { key: ["on-entry-abort-parent"], value: "hydrated" },
          ]);
        };
        pendingEnsure = data.ensureData(dependency);
      }
      return `parent:${runs}`;
    },
  });

  try {
    await store.ensureData(parent);
    await expect(pendingEnsure!).rejects.toBe("superseded");
    expect(loads).toBe(0);
    expect(
      store
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey.includes("on-entry-abort-dep")),
    ).toBeUndefined();
  } finally {
    store.dispose();
  }
});

it("does not let a reentrant custom equals strand a newer refresh or publish over a stopped watch", async () => {
  const store = clientStore();
  let resolveFirst!: (value: { v: number }) => void;
  let resolveSecond!: (value: { v: number }) => void;
  let loadCount = 0;
  let secondRefresh: Promise<unknown> | undefined;
  let watchContext: DataResourceWatchContext<{ v: number }> | undefined;
  let triggerRefreshInEquals = false;
  let stopWatchInEquals = false;

  const resource = dataResource<[], { v: number }>({
    key: () => ["reentrant-equals"],
    load: () => {
      loadCount += 1;
      if (loadCount === 1) return { v: 1 };
      if (loadCount === 2) {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    },
    equals: (previous, next) => {
      if (triggerRefreshInEquals) {
        triggerRefreshInEquals = false;
        secondRefresh = store.refreshData(resource);
      }
      if (stopWatchInEquals) {
        stopWatchInEquals = false;
        store.releaseDataOwner(owner);
      }
      return previous.v === next.v;
    },
    watch: (context) => {
      watchContext = context;
    },
  });

  const owner = {};
  try {
    expect(read(store, owner, resource, [])).toEqual({ v: 1 });
    await flushMicrotasks();

    // Load refresh whose custom equals starts a newer refresh and returns true.
    const firstRefresh = store.refreshData(resource);
    triggerRefreshInEquals = true;
    resolveFirst({ v: 1 });
    expect(await firstRefresh).toEqual({
      status: "aborted",
      reason: "superseded",
      staleValue: { v: 1 },
    });
    expect(secondRefresh).toBeDefined();
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "refreshing",
      pending: true,
    });
    resolveSecond({ v: 2 });
    expect(await secondRefresh!).toEqual({
      status: "fulfilled",
      value: { v: 2 },
    });

    // Watch publish whose custom equals starts a newer refresh and returns true
    // must leave the newer refresh alive instead of settling over it.
    loadCount = 1; // next load hits branch 2 -> resolveFirst
    triggerRefreshInEquals = true;
    watchContext!.publish({ v: 2 });
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "refreshing",
      pending: true,
    });
    resolveFirst({ v: 3 });
    expect(await secondRefresh!).toEqual({
      status: "fulfilled",
      value: { v: 3 },
    });

    // Watch publish whose custom equals releases the owner must still honor live().
    stopWatchInEquals = true;
    watchContext!.publish({ v: 3 });
    expect(store.inspectDataEntries()[0]?.value).toEqual({ v: 3 });
  } finally {
    store.dispose();
  }
});

it("preserves hydrated transfer seed when a dependent ensureData aborts inside key()", async () => {
  const store = clientStore();
  let abortParent = false;
  const receivedSeeds: unknown[] = [];
  const seeded = dataResource<[], string, string>({
    key: () => {
      if (abortParent) {
        abortParent = false;
        store.hydrate([
          { key: ["aborted-seed-parent"], value: "hydrated-parent" },
        ]);
      }
      return ["aborted-seed-dep"];
    },
    transfer: (value) => value,
    load: ({ transferred }) => {
      receivedSeeds.push(transferred);
      return `loaded:${String(transferred)}`;
    },
  });

  let pendingEnsure: Promise<string> | undefined;
  const parent = dataResource<[], string>({
    key: () => ["aborted-seed-parent"],
    load: ({ data }) => {
      abortParent = true;
      pendingEnsure = data.ensureData(seeded);
      return "parent";
    },
  });

  try {
    store.hydrate([{ key: ["aborted-seed-dep"], value: "server-seed" }]);
    await store.ensureData(parent);
    await expect(pendingEnsure!).rejects.toBe("superseded");

    expect(await store.ensureData(seeded)).toBe("loaded:server-seed");
    expect(receivedSeeds).toEqual(["server-seed"]);
  } finally {
    store.dispose();
  }
});

it("revalidates watch and load authority when reentrant equals returns false", async () => {
  const store = clientStore();
  let loadCount = 0;
  let resolveRefresh!: (value: { v: number }) => void;
  let resolveSecond!: (value: { v: number }) => void;
  let watchContext: DataResourceWatchContext<{ v: number }> | undefined;
  let mode: "none" | "refresh" | "hydrate" = "none";
  let startedRefresh: Promise<unknown> | undefined;

  const resource = dataResource<[], { v: number }>({
    key: () => ["reentrant-equals-false"],
    load: () => {
      loadCount += 1;
      if (loadCount === 1) return { v: 1 };
      if (loadCount === 2) {
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    },
    equals: (previous, next) => {
      if (mode === "refresh") {
        mode = "none";
        startedRefresh = store.refreshData(resource);
      } else if (mode === "hydrate") {
        mode = "none";
        store.hydrate([{ key: ["reentrant-equals-false"], value: { v: 99 } }]);
      }
      return previous.v === next.v;
    },
    watch: (context) => {
      watchContext = context;
    },
  });

  const owner = {};
  try {
    expect(read(store, owner, resource, [])).toEqual({ v: 1 });
    await flushMicrotasks();

    // Watch publish whose equals starts a refresh and returns false must not
    // overwrite or supersede that newer refresh.
    mode = "refresh";
    watchContext!.publish({ v: 2 });
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "refreshing",
      pending: true,
      value: { v: 1 },
    });
    resolveRefresh({ v: 10 });
    expect(await startedRefresh!).toEqual({
      status: "fulfilled",
      value: { v: 10 },
    });

    // Watch publish whose equals hydrates a newer value and returns false must
    // not overwrite the hydrated value.
    mode = "hydrate";
    watchContext!.publish({ v: 20 });
    expect(store.inspectDataEntries()[0]?.value).toEqual({ v: 99 });

    // Load refresh whose equals starts a newer refresh and returns false must
    // not overwrite or strand the newer refresh.
    loadCount = 1;
    const first = store.refreshData(resource);
    mode = "refresh";
    resolveRefresh({ v: 30 });
    expect(await first).toEqual({
      status: "aborted",
      reason: "superseded",
      staleValue: { v: 99 },
    });
    expect(store.inspectDataEntries()[0]).toMatchObject({
      status: "refreshing",
      pending: true,
      value: { v: 99 },
    });
    resolveSecond({ v: 40 });
    expect(await startedRefresh!).toEqual({
      status: "fulfilled",
      value: { v: 40 },
    });
  } finally {
    store.dispose();
  }
});

describe("data store review regressions", () => {
  it("rejects dependent ensureData immediately if startLoad synchronously aborts the dependent signal", async () => {
    const store = clientStore();
    const child = dataResource<[], string>({
      key: () => ["sync-abort-child"],
      load: () => {
        store.hydrate([{ key: ["sync-abort-parent"], value: "hydrated" }]);
        return new Promise<string>(() => undefined);
      },
    });
    let childEnsure!: Promise<string>;
    const parent = dataResource<[], string>({
      key: () => ["sync-abort-parent"],
      load: async ({ data }) => {
        childEnsure = data.ensureData(child);
        return await childEnsure;
      },
    });
    try {
      const parentResult = store.ensureData(parent);
      await expect(childEnsure).rejects.toBe("superseded");
      expect(await parentResult).toBe("hydrated");
    } finally {
      store.dispose();
    }
  });

  it("coerces watch.refresh() abort reason to WatchAbortReason after a synchronous watch throw", async () => {
    const store = clientStore();
    const boom = new Error("watch setup exploded");
    let capturedContext: DataResourceWatchContext<string> | undefined;
    const resource = dataResource<[], string>({
      key: () => ["watch-throw-refresh"],
      load: () => new Promise<string>(() => undefined),
      watch: (context) => {
        capturedContext = context;
        throw boom;
      },
    });
    const reads: FigDataReads = new Map();
    const owner = {};
    try {
      try {
        store.readData(resource, [], reads);
      } catch {}
      store.commitDataDependencies(owner, reads);
      await flushMicrotasks();
      expect(capturedContext).toBeDefined();
      expect(capturedContext!.signal.aborted).toBe(true);
      expect(capturedContext!.signal.reason).toBe(boom);
      await expect(capturedContext!.refresh()).resolves.toEqual({
        status: "aborted",
        reason: "evicted",
        staleValue: undefined,
      });
    } finally {
      store.dispose();
    }
  });

  it("schedules watch.fail() with the current ambient lane instead of a stale load lane", async () => {
    let currentLane: "sync" | "transition" = "transition";
    const scheduled: Array<{ owner: object; lane: "sync" | "transition" }> = [];
    let watchContext: DataResourceWatchContext<string> | undefined;
    const resource = dataResource<[], string>({
      key: () => ["watch-fail-lane"],
      load: () => "initial",
      watch: (context) => {
        watchContext = context;
      },
    });
    const store = createRendererDataStore<object, "sync" | "transition">({
      getLane: () => currentLane,
      schedule: (owner, lane) => {
        scheduled.push({ owner, lane });
      },
      watchSources: true,
    });
    const owner = {};
    const reads: FigDataReads = new Map();
    try {
      expect(store.readData(resource, [], reads)).toBe("initial");
      store.commitDataDependencies(owner, reads);
      await flushMicrotasks();
      expect(watchContext).toBeDefined();

      currentLane = "sync";
      scheduled.length = 0;
      watchContext!.fail(new Error("push failure"));
      expect(scheduled).toEqual([{ owner, lane: "sync" }]);
    } finally {
      store.dispose();
    }
  });

  it("stops a push-only watch after async watch.fail() while held by a render read or subscriber", async () => {
    const store = clientStore();
    const { contexts, resource } = watched<string>();
    const reads: FigDataReads = new Map();
    const boundary = {};
    const failure = new Error("stream error");
    try {
      // 1) Held by a speculative render read.
      expect(() => store.readData(resource, ["render-held"], reads)).toThrow();
      await flushMicrotasks();
      expect(contexts).toHaveLength(1);
      expect(contexts[0]?.signal.aborted).toBe(false);

      contexts[0]!.fail(failure);
      await flushMicrotasks();
      expect(contexts[0]?.signal.aborted).toBe(true);
      expect(contexts[0]?.signal.reason).toBe("released");
      expect(store.inspectDataEntries()[0]).toMatchObject({
        error: failure,
        status: "rejected",
      });
      expect(store.inspectDataEntries()[0]?.watching).toBeUndefined();

      // Late publish on the stopped watch must be ignored.
      contexts[0]!.publish("stale-after-fail");
      expect(store.inspectDataEntries()[0]).toMatchObject({
        error: failure,
        status: "rejected",
      });
      store.releaseDataReads(reads);

      // 2) Held by a committed fallback subscriber.
      const subReads: FigDataReads = new Map();
      expect(() => store.readData(resource, ["sub-held"], subReads)).toThrow();
      store.commitDataDependencies(boundary, subReads);
      await flushMicrotasks();
      expect(contexts).toHaveLength(2);
      expect(contexts[1]?.signal.aborted).toBe(false);

      contexts[1]!.fail(failure);
      await flushMicrotasks();
      expect(contexts[1]?.signal.aborted).toBe(true);
      expect(contexts[1]?.signal.reason).toBe("released");
      contexts[1]!.publish("stale-after-sub-fail");
      expect(
        store
          .inspectDataEntries()
          .find((e) => e.canonicalKey === '["watched","sub-held"]'),
      ).toMatchObject({
        error: failure,
        status: "rejected",
      });
      store.releaseDataOwner(boundary);
    } finally {
      store.dispose();
    }
  });
});
