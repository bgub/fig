import type {
  DataResourceKey,
  FigDataHydrationEntry,
  FigDataReads,
} from "./data.ts";
import { describe, expect, it, vi } from "vitest";
import {
  createDataStore,
  dataResource,
  MissingCapabilityError,
  readDataStore,
  requireCapability,
} from "./index.ts";
import {
  createRendererDataStore,
  dataResourceKeysForError,
  type LoadContextAttributeError,
  type LoadContextHydrate,
  isDataStoreController,
  loadContextCapabilities,
  markDataResourceError,
  normalizeDataResourceKey,
} from "./internal.ts";

const never = new Promise<never>(() => undefined);

describe("@bgub/fig", () => {
  it("validates rendered values without retaining discarded or committed reads", () => {
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const resource = dataResource<[], string>({ key: () => ["consistency"] });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    store.hydrate([{ key: ["consistency"], value: "first" }]);
    expect(store.readData(resource, [], ownerReads)).toBe("first");
    store.hydrate([{ key: ["consistency"], value: "first" }]);
    expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
    store.hydrate([{ key: ["consistency"], value: "second" }]);
    expect(store.readData(resource, [], ownerReads)).toBe("second");
    expect(store.areDataDependenciesConsistent(ownerReads)).toBe(false);
    ownerReads.clear();
    expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
    expect(store.readData(resource, [], ownerReads)).toBe("second");
    expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
    store.commitDataDependencies(owner, ownerReads);
    store.hydrate([{ key: ["consistency"], value: "third" }]);
    expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
    store.dispose();
  });

  it.each(["before", "during"])(
    "reports missed changes %s subscription without retaining read snapshots",
    (timing) => {
      const owner = {};
      const reads: FigDataReads = new Map();
      const resource = dataResource<[string], string>({ key: (key) => [key] });
      const schedule = vi.fn();
      let subscribing = false;
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule,
        onEntryChange(entry) {
          if (
            subscribing &&
            entry.key[0] === "first" &&
            entry.subscriberCount === 1
          ) {
            subscribing = false;
            store.hydrate([{ key: ["second"], value: "new" }]);
          }
        },
      });
      try {
        store.hydrate([
          { key: ["first"], value: "old" },
          { key: ["second"], value: "old" },
        ]);
        store.readData(resource, ["first"], reads);
        store.readData(resource, ["second"], reads);
        if (timing === "before")
          store.hydrate([{ key: ["second"], value: "new" }]);
        else subscribing = true;
        expect(store.commitDataDependencies(owner, reads)).toBe(false);
        expect(schedule).not.toHaveBeenCalled();
        expect(reads.size).toBe(0);
        store.readData(resource, ["second"], reads);
        expect(store.commitDataDependencies(owner, reads)).toBe(true);
        expect(reads.size).toBe(0);
        store.hydrate([{ key: ["second"], value: "latest" }]);
        expect(schedule).toHaveBeenCalledWith(owner, null);
      } finally {
        store.dispose();
      }
    },
  );

  it.each(["pending", "rejected"])(
    "subscribes to %s reads without treating them as value snapshots",
    (status) => {
      const owner = {};
      const ownerReads: FigDataReads = new Map();
      const resource = dataResource<[], string | undefined>({
        key: () => ["consistency"],
        ...(status === "pending" ? { load: () => never } : {}),
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule: () => undefined,
      });
      try {
        let thrown: unknown;
        try {
          store.readData(resource, [], ownerReads);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeDefined();
        expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
        store.commitDataDependencies(owner, ownerReads);
        expect(store.inspectDataDependencyCanonicalKeys(owner)).toEqual([
          '["consistency"]',
        ]);

        store.hydrate([{ key: ["consistency"], value: undefined }]);
        expect(store.readData(resource, [], ownerReads)).toBeUndefined();
        store.hydrate([{ key: ["consistency"], value: "next" }]);
        expect(store.readData(resource, [], ownerReads)).toBe("next");
        expect(store.areDataDependenciesConsistent(ownerReads)).toBe(false);
        store.commitDataDependencies(owner, ownerReads);
        expect(store.areDataDependenciesConsistent(ownerReads)).toBe(true);
      } finally {
        store.dispose();
      }
    },
  );

  it("recognizes root-neutral data store controllers", () => {
    expect(isDataStoreController(createDataStore())).toBe(true);
    expect(
      isDataStoreController(
        createRendererDataStore({
          getLane: () => null,
          schedule: () => undefined,
        }),
      ),
    ).toBe(false);
    expect(isDataStoreController({})).toBe(false);
  });

  it("encodes data keys structurally without delimiter collisions", () => {
    const keys = [
      ["key", "a,b"],
      ["key", "a", "b"],
      ["key", "a:b"],
      ["key", { a: "b" }],
      ["key", '["x"]'],
      ["key", ["x"]],
      ["key", '{"x":1}'],
      ["key", { x: 1 }],
      ["key", "a|b"],
    ] as const;

    const encoded = keys.map(normalizeDataResourceKey);
    expect(new Set(encoded).size).toBe(keys.length);
    expect(encoded).toEqual([
      '["key","a,b"]',
      '["key","a","b"]',
      '["key","a:b"]',
      '["key",{"a":"b"}]',
      '["key","[\\"x\\"]"]',
      '["key",["x"]]',
      '["key","{\\"x\\":1}"]',
      '["key",{"x":1}]',
      '["key","a|b"]',
    ]);
  });

  it("canonicalizes data key objects and negative zero", () => {
    expect(normalizeDataResourceKey(["key", { b: 1, a: -0 }])).toBe(
      '["key",{"a":0,"b":1}]',
    );
    expect(normalizeDataResourceKey(["key", { a: -0, b: 1 }])).toBe(
      '["key",{"a":0,"b":1}]',
    );
  });

  it("passes loader arguments and abort signals to loaders", async () => {
    const signals: AbortSignal[] = [];
    const messageResource = dataResource({
      key: (id: string) => ["message", id],
      load: (id: string, { signal }) => {
        signals.push(signal);
        return `hello-${id}`;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await expect(store.refreshData(messageResource, "one")).resolves.toEqual({
      status: "fulfilled",
      value: "hello-one",
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
  });

  it("does not require a process global for data reads", () => {
    vi.stubGlobal("process", undefined);

    try {
      const ownerReads: FigDataReads = new Map();
      const resource = dataResource({
        key: (id: string) => ["processless", id],
        load: (id: string) => `value-${id}`,
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule: () => undefined,
      });

      expect(store.readData(resource, ["one"], ownerReads)).toBe("value-one");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("evicts inactive fulfilled entries after their retention window", async () => {
    const evicted: string[] = [];
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const labelResource = dataResource({
      key: (id: string) => ["label", id],
      load: () => "ready",
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: 0,
      onEntryEvict: (entry) => evicted.push(entry.canonicalKey),
      schedule: () => undefined,
    });

    expect(store.readData(labelResource, ["one"], ownerReads)).toBe("ready");
    store.commitDataDependencies(owner, ownerReads);
    store.releaseDataOwner(owner);
    await waitForNextMacrotask();

    expect(evicted).toEqual(['["label","one"]']);
  });

  it("caps finite retention at the longest supported timer delay", () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const resource = dataResource<[], string>({
      inactiveRetentionMs: 30 * 24 * 60 * 60 * 1000,
      key: () => ["long-retention"],
      load: () => "ready",
    });
    const store = createDataStore();
    try {
      void store.refreshData(resource);
      expect(setTimeoutSpy.mock.calls.map(([, delay]) => delay)).toEqual([
        2 ** 31 - 1,
      ]);
    } finally {
      store.dispose();
      setTimeoutSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("still evicts an inactive entry after an unsupported refresh", async () => {
    vi.useFakeTimers();
    const evicted: string[] = [];
    const resource = dataResource<[], string>({
      key: () => ["unsupported-retention"],
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: 100,
      onEntryEvict: (entry) => evicted.push(entry.canonicalKey),
      schedule: () => undefined,
    });
    try {
      store.hydrate([{ key: ["unsupported-retention"], value: "hydrated" }]);
      const owner = {};
      const reads: FigDataReads = new Map();
      store.readData(resource, [], reads);
      store.commitDataDependencies(owner, reads);
      store.releaseDataOwner(owner);

      await expect(store.refreshData(resource)).resolves.toMatchObject({
        status: "unsupported",
      });
      vi.advanceTimersByTime(100);
      expect(evicted).toEqual(['["unsupported-retention"]']);
    } finally {
      store.dispose();
      vi.useRealTimers();
    }
  });

  it("validates every hydrated key before writing any row", () => {
    const store = createDataStore();
    expect(() =>
      store.hydrate([
        { key: ["valid"], value: 1 },
        { key: ["invalid", Number.NaN], value: 2 },
      ]),
    ).toThrow("Invalid number in data resource key");
    expect(store.snapshot()).toEqual([]);
    store.dispose();
  });

  it.each(["abandoned", "committed"] as const)(
    "holds a cached entry through a render read until it is %s",
    async (outcome) => {
      vi.useFakeTimers();
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        inactiveRetentionMs: 100,
        schedule: () => undefined,
      });
      const signals: AbortSignal[] = [];
      const resource = dataResource({
        key: () => ["speculative-cleanup"],
        load: ({ signal }) => {
          signals.push(signal);
          return `value-${signals.length}`;
        },
      });
      const owner = {};
      const reads: FigDataReads = new Map();
      const cached = [{ key: ["speculative-cleanup"], value: "value-1" }];
      try {
        await store.refreshData(resource);
        vi.advanceTimersByTime(90);
        expect(store.readData(resource, [], reads)).toBe("value-1");
        // The read set holds the entry past its original deadline, so a
        // render that commits late keeps its snapshot without reloading.
        vi.advanceTimersByTime(1000);
        expect(store.snapshot()).toEqual(cached);

        if (outcome === "abandoned") {
          store.releaseDataReads(reads);
        } else {
          expect(store.commitDataDependencies(owner, reads)).toBe(true);
          vi.advanceTimersByTime(1000);
          expect(store.snapshot()).toEqual(cached);
          store.releaseDataOwner(owner);
        }
        // Releasing the last holder re-arms a full retention window.
        vi.advanceTimersByTime(99);
        expect(store.snapshot()).toEqual(cached);
        vi.advanceTimersByTime(1);
        expect(store.snapshot()).toEqual([]);
        expect(signals[0]!.reason).toBe("evicted");
        expect(signals).toHaveLength(1);
      } finally {
        store.dispose();
        vi.useRealTimers();
      }
    },
  );

  it("holds an untimed hydrated value until its read is released", () => {
    vi.useFakeTimers();
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: 100,
      schedule: () => undefined,
    });
    const resource = dataResource<[], string>({ key: () => ["server-only"] });
    const entries = [{ key: ["server-only"] as const, value: "Ada" }];
    try {
      store.hydrate(entries);
      const reads: FigDataReads = new Map();
      expect(store.readData(resource, [], reads)).toBe("Ada");
      vi.advanceTimersByTime(1000);
      expect(store.snapshot()).toEqual(entries);
      // A discarded read leaves it inactive, like a reader that unmounted.
      store.releaseDataReads(reads);
      vi.advanceTimersByTime(99);
      expect(store.snapshot()).toEqual(entries);
      vi.advanceTimersByTime(1);
      expect(store.snapshot()).toEqual([]);
    } finally {
      store.dispose();
      vi.useRealTimers();
    }
  });

  it("drops dependencies from abandoned render attempts on reset", () => {
    const scheduled: object[] = [];
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const resource = dataResource<[string], string>({
      key: (id: string) => ["reset", id],
      load: (id: string) => id,
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    // First render attempt reads "a", then is abandoned before commit. The
    // work-in-progress owner is reused, so the next attempt starts with a reset.
    expect(store.readData(resource, ["a"], ownerReads)).toBe("a");
    ownerReads.clear();
    expect(store.readData(resource, ["b"], ownerReads)).toBe("b");
    store.commitDataDependencies(owner, ownerReads);

    const byKey = new Map(
      store.inspectDataEntries().map((entry) => [entry.canonicalKey, entry]),
    );
    expect(byKey.get('["reset","a"]')?.subscriberCount).toBe(0);
    expect(byKey.get('["reset","b"]')?.subscriberCount).toBe(1);
    expect(store.inspectDataDependencyCanonicalKeys(owner)).toEqual([
      '["reset","b"]',
    ]);

    // The owner no longer reads "a", so invalidating it must not schedule it.
    store.invalidateData(resource, "a");
    expect(scheduled).toEqual([]);

    store.invalidateData(resource, "b");
    expect(scheduled).toEqual([owner]);
  });

  it("does not arm inactive cleanup timers for retained dependencies", () => {
    const timers: Array<() => void> = [];
    let clearedTimers = 0;
    vi.stubGlobal("setTimeout", ((callback: () => void) => {
      timers.push(callback);
      return { unref: () => undefined };
    }) as unknown as typeof setTimeout);
    vi.stubGlobal("clearTimeout", (() => {
      clearedTimers += 1;
    }) as unknown as typeof clearTimeout);

    try {
      const owner = {};
      const firstReads: FigDataReads = new Map();
      const secondReads: FigDataReads = new Map();
      const resource = dataResource({
        key: (id: string) => ["retained", id],
        load: (id: string) => id,
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule: () => undefined,
      });

      expect(store.readData(resource, ["one"], firstReads)).toBe("one");
      store.commitDataDependencies(owner, firstReads);
      const timerCount = timers.length;
      const clearedTimerCount = clearedTimers;

      expect(store.readData(resource, ["one"], secondReads)).toBe("one");
      store.commitDataDependencies(owner, secondReads);

      expect(timers).toHaveLength(timerCount);
      expect(clearedTimers).toBe(clearedTimerCount);

      store.releaseDataOwner(owner);
      expect(timers).toHaveLength(timerCount + 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aborts abandoned preloads after their grace window", async () => {
    const signals: AbortSignal[] = [];
    const evicted: string[] = [];
    const pendingResource = dataResource({
      key: (id: string) => ["pending", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return never;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: Number.POSITIVE_INFINITY,
      onEntryEvict: (entry) => evicted.push(entry.canonicalKey),
      preloadRetentionMs: 0,
      schedule: () => undefined,
    });

    store.preloadData(pendingResource, "one");
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    await waitForNextMacrotask();

    expect(signals[0]?.aborted).toBe(true);
    expect(evicted).toEqual(['["pending","one"]']);
  });

  it("settles pending refresh callers when the store is disposed", async () => {
    const pendingResource = dataResource({
      key: (id: string) => ["dispose", id],
      load: () => never,
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    const result = store.refreshData(pendingResource, "one");
    store.dispose();

    await expect(result).resolves.toEqual({
      reason: "store-disposed",
      staleValue: undefined,
      status: "aborted",
    });
  });

  it("refreshes unobserved keys eagerly", async () => {
    let loads = 0;
    const valueResource = dataResource({
      key: (id: string) => ["unobserved-refresh", id],
      load: () => {
        loads += 1;
        return "ready";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await expect(store.refreshData(valueResource, "one")).resolves.toEqual({
      status: "fulfilled",
      value: "ready",
    });
    expect(loads).toBe(1);
  });

  it("invalidates unobserved keys lazily", async () => {
    let loads = 0;
    const valueResource = dataResource({
      key: (id: string) => ["unobserved-invalidate", id],
      load: () => {
        loads += 1;
        return `value-${loads}`;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(valueResource, "one");
    store.invalidateData(valueResource, "one");
    await waitForNextMacrotask();

    expect(loads).toBe(1);
  });

  it("invalidates observed keys by prefix", () => {
    const userOwner = {};
    const userOwnerReads: FigDataReads = new Map();
    const postOwner = {};
    const postOwnerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const userResource = dataResource<[string], string>({
      key: (id: string) => ["entity", "user", id],
      load: (id: string) => `user-${id}`,
    });
    const postResource = dataResource<[string], string>({
      key: (id: string) => ["entity", "post", id],
      load: (id: string) => `post-${id}`,
    });
    const store = createRendererDataStore<object, string>({
      getLane: () => "mutation",
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    expect(store.readData(userResource, ["one"], userOwnerReads)).toBe(
      "user-one",
    );
    expect(store.readData(postResource, ["one"], postOwnerReads)).toBe(
      "post-one",
    );
    store.commitDataDependencies(userOwner, userOwnerReads);
    store.commitDataDependencies(postOwner, postOwnerReads);

    store.invalidateDataPrefix(["entity", "user"]);

    expect(scheduled).toEqual([userOwner]);
    const byKey = new Map(
      store.inspectDataEntries().map((entry) => [entry.canonicalKey, entry]),
    );
    expect(byKey.get('["entity","user","one"]')?.stale).toBe(true);
    expect(byKey.get('["entity","post","one"]')?.stale).toBe(false);
  });

  it("matches invalidation prefixes structurally", () => {
    const exactOwner = {};
    const exactOwnerReads: FigDataReads = new Map();
    const delimiterOwner = {};
    const delimiterOwnerReads: FigDataReads = new Map();
    const namespaceOwner = {};
    const namespaceOwnerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const resource = dataResource<[string], string>({
      key: (key: string) => ["prefix", key],
      load: (key: string) => key,
    });
    const nestedResource = dataResource<
      [{ label: string; scope: string[] }],
      string
    >({
      key: (input: { label: string; scope: string[] }) => [
        "prefix",
        { label: input.label, scope: input.scope },
      ],
      load: () => "nested",
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    expect(store.readData(resource, ["user"], exactOwnerReads)).toBe("user");
    expect(
      store.readData(resource, ["user|settings"], delimiterOwnerReads),
    ).toBe("user|settings");
    expect(
      store.readData(
        nestedResource,
        [{ label: "profile", scope: ["public"] }],
        namespaceOwnerReads,
      ),
    ).toBe("nested");
    store.commitDataDependencies(exactOwner, exactOwnerReads);
    store.commitDataDependencies(delimiterOwner, delimiterOwnerReads);
    store.commitDataDependencies(namespaceOwner, namespaceOwnerReads);

    store.invalidateDataPrefix(["prefix", "user"]);
    expect(scheduled).toEqual([exactOwner]);

    scheduled.length = 0;
    store.invalidateDataPrefix([
      "prefix",
      { scope: ["public"], label: "profile" },
    ]);
    expect(scheduled).toEqual([namespaceOwner]);
  });

  it("invalidates an exact structural key", () => {
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const resource = dataResource<[{ a: number; b: number }], string>({
      key: (input) => ["exact-key", input],
      load: () => "value",
    });
    const store = createRendererDataStore<object, string>({
      getLane: () => "retry",
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    expect(store.readData(resource, [{ a: 1, b: 2 }], ownerReads)).toBe(
      "value",
    );
    store.commitDataDependencies(owner, ownerReads);

    store.invalidateDataKey(["exact-key", { b: 2, a: 1 }]);

    expect(scheduled).toEqual([owner]);
    expect(
      store
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey === '["exact-key",{"a":1,"b":2}]')
        ?.stale,
    ).toBe(true);
  });

  it("schedules hydrated subscribers on the current lane", async () => {
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const scheduled: Array<[object, string]> = [];
    let lane = "initial";
    const resource = dataResource<[string], string>({
      key: (id) => ["hydrate-lane", id],
      load: (id) => `loaded-${id}`,
    });
    const store = createRendererDataStore<object, string>({
      getLane: () => lane,
      schedule: (subscriber, scheduledLane) =>
        scheduled.push([subscriber, scheduledLane]),
    });

    expect(store.readData(resource, ["one"], ownerReads)).toBe("loaded-one");
    store.commitDataDependencies(owner, ownerReads);

    lane = "refresh";
    await store.refreshData(resource, "one");
    scheduled.length = 0;

    lane = "hydrate";
    store.hydrate([{ key: ["hydrate-lane", "one"], value: "hydrated" }]);

    expect(scheduled).toEqual([[owner, "hydrate"]]);
  });

  it("does not create entries for unsupported refreshes with no value", async () => {
    const changes: string[] = [];
    const hydrateOnlyResource = dataResource<[string], string>({
      key: (id) => ["hydrate-only-missing", id],
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      onEntryChange: (entry) => changes.push(entry.canonicalKey),
      schedule: () => undefined,
    });

    await expect(
      store.refreshData(hydrateOnlyResource, "one"),
    ).resolves.toEqual({
      reason: "no-client-loader",
      status: "unsupported",
    });
    expect(changes).toEqual([]);
  });

  it("supersedes older fulfilled-value refreshes", async () => {
    const firstRefresh = deferred<string>();
    const secondRefresh = deferred<string>();
    const refreshes = [firstRefresh, secondRefresh];
    let loads = 0;
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const valueResource = dataResource({
      key: (id: string) => ["superseded-refresh", id],
      load: () => {
        loads += 1;
        if (loads === 1) return "initial";

        const next = refreshes.shift();
        if (next === undefined) throw new Error("Unexpected refresh.");
        return next.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("initial");
    store.commitDataDependencies(owner, ownerReads);

    const first = store.refreshData(valueResource, "one");
    const second = store.refreshData(valueResource, "one");

    await expect(first).resolves.toEqual({
      reason: "superseded",
      staleValue: "initial",
      status: "aborted",
    });

    secondRefresh.resolve("updated");

    await expect(second).resolves.toEqual({
      status: "fulfilled",
      value: "updated",
    });
  });

  it("does not auto-retry a stale entry after a failed background refresh", async () => {
    let loads = 0;
    let failNext = false;
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const valueResource = dataResource({
      key: (id: string) => ["refresh-fail", id],
      load: () => {
        loads += 1;
        if (failNext) return Promise.reject(new Error("boom"));
        return "value";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("value");
    store.commitDataDependencies(owner, ownerReads);
    expect(loads).toBe(1);

    // A failing background refresh keeps the stale value but must not retry on
    // every subsequent read.
    failNext = true;
    store.invalidateData(valueResource, "one");
    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("value");
    await waitForNextMacrotask();
    expect(loads).toBe(2);

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("value");
    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("value");
    expect(loads).toBe(2);

    // An explicit invalidation is a fresh intent and re-enables auto-refresh.
    failNext = false;
    store.invalidateData(valueResource, "one");
    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("value");
    await waitForNextMacrotask();
    expect(loads).toBe(3);
  });

  it("reloads when invalidated while an initial load is in flight", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const loads = [first, second];
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const valueResource = dataResource({
      key: (id: string) => ["invalidate-pending", id],
      load: () => {
        const next = loads.shift();
        if (next === undefined) throw new Error("Unexpected load.");
        return next.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    expect(() => store.readData(valueResource, ["one"], ownerReads)).toThrow();
    store.commitDataDependencies(owner, ownerReads);

    store.invalidateData(valueResource, "one");
    expect(scheduled).toEqual([owner]);

    first.resolve("stale");
    await waitForNextMacrotask();

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("stale");
    expect(store.inspectDataEntries()).toMatchObject([
      {
        stale: true,
        status: "refreshing",
        value: "stale",
      },
    ]);

    second.resolve("fresh");
    await waitForNextMacrotask();

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("fresh");
    expect(store.inspectDataEntries()).toMatchObject([
      {
        stale: false,
        status: "fulfilled",
        value: "fresh",
      },
    ]);
  });

  it("aborts an in-flight load when its last subscriber is released", () => {
    const signals: AbortSignal[] = [];
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const pendingResource = dataResource({
      key: (id: string) => ["release-abort", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return never;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    expect(() =>
      store.readData(pendingResource, ["one"], ownerReads),
    ).toThrow();
    store.commitDataDependencies(owner, ownerReads);
    expect(signals[0]?.aborted).toBe(false);

    store.releaseDataOwner(owner);
    expect(signals[0]?.aborted).toBe(true);
    expect(store.inspectDataEntries()).toEqual([]);
  });

  it("keeps a refreshing entry's value when its last subscriber is released", () => {
    let loads = 0;
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const valueResource = dataResource({
      key: (id: string) => ["refreshing-release", id],
      load: () => {
        loads += 1;
        return loads === 1 ? "first" : never;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("first");
    store.commitDataDependencies(owner, ownerReads);

    // Start a background refresh, leaving the entry value-bearing and in flight.
    store.invalidateData(valueResource, "one");
    expect(store.readData(valueResource, ["one"], ownerReads)).toBe("first");
    expect(loads).toBe(2);

    // Releasing the last subscriber must not evict a value-bearing entry: only
    // value-less cache-miss loads are dropped.
    store.releaseDataOwner(owner);
    const entries = store.inspectDataEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.hasValue).toBe(true);
    expect(entries[0]?.value).toBe("first");
  });

  it("keeps value-bearing preload refreshes through the preload grace window", async () => {
    let loads = 0;
    const valueResource = dataResource({
      key: (id: string) => ["refreshing-preload", id],
      load: () => {
        loads += 1;
        return loads === 1 ? "first" : never;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: Number.POSITIVE_INFINITY,
      preloadRetentionMs: 0,
      schedule: () => undefined,
    });

    store.preloadData(valueResource, "one");
    store.invalidateData(valueResource, "one");
    store.preloadData(valueResource, "one");
    await waitForNextMacrotask();

    const entries = store.inspectDataEntries();
    expect(loads).toBe(2);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.hasValue).toBe(true);
    expect(entries[0]?.value).toBe("first");
  });

  it("ignores store mutations after dispose", async () => {
    let loads = 0;
    const valueResource = dataResource({
      key: (id: string) => ["post-dispose", id],
      load: () => {
        loads += 1;
        return "value";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    store.dispose();
    store.hydrate([{ key: ["post-dispose", "hydrated"], value: "hydrated" }]);
    store.preloadData(valueResource, "one");
    store.invalidateData(valueResource, "one");

    await expect(store.refreshData(valueResource, "one")).resolves.toEqual({
      reason: "store-disposed",
      staleValue: undefined,
      status: "aborted",
    });

    expect(loads).toBe(0);
    expect(store.inspectDataEntries()).toEqual([]);
  });

  it("reports retention eviction as 'evicted', not 'store-disposed'", async () => {
    const pendingResource = dataResource({
      key: (id: string) => ["evicted-reason", id],
      load: () => never,
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: Number.POSITIVE_INFINITY,
      preloadRetentionMs: 0,
      schedule: () => undefined,
    });

    // A refresh coalesces onto the in-flight preload; when the preload retention
    // window elapses on a live store, the awaiter learns it was evicted.
    store.preloadData(pendingResource, "one");
    const result = store.refreshData(pendingResource, "one");
    await waitForNextMacrotask();

    await expect(result).resolves.toEqual({
      reason: "evicted",
      staleValue: undefined,
      status: "aborted",
    });
  });

  it("rethrows a cached rejection until invalidation resets it to pending", async () => {
    let attempts = 0;
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const flakyResource = dataResource({
      key: (id: string) => ["flaky", id],
      load: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error("load failed"))
          : Promise.resolve("recovered");
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    // First read suspends on the initial load, which rejects.
    expect(() => store.readData(flakyResource, ["one"], ownerReads)).toThrow();
    store.commitDataDependencies(owner, ownerReads);
    await waitForNextMacrotask();

    // The rejection is cached: every read rethrows without a new load.
    expect(() => store.readData(flakyResource, ["one"], ownerReads)).toThrow(
      "load failed",
    );
    expect(() => store.readData(flakyResource, ["one"], ownerReads)).toThrow(
      "load failed",
    );
    expect(attempts).toBe(1);

    // Invalidation means "fetch again" for failures too: the entry returns to
    // pending, subscribers are scheduled, and the next read loads afresh.
    scheduled.length = 0;
    store.invalidateData(flakyResource, "one");
    expect(scheduled).toEqual([owner]);
    expect(
      store
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey === '["flaky","one"]')?.status,
    ).toBe("pending");

    expect(() => store.readData(flakyResource, ["one"], ownerReads)).toThrow();
    await waitForNextMacrotask();

    expect(store.readData(flakyResource, ["one"], ownerReads)).toBe(
      "recovered",
    );
    expect(attempts).toBe(2);
  });

  it("invalidates every key attributed to a data error", async () => {
    const firstOwner = {};
    const firstOwnerReads: FigDataReads = new Map();
    const secondOwner = {};
    const secondOwnerReads: FigDataReads = new Map();
    const scheduled: object[] = [];
    const sharedError = new Error("shared failure");
    const attempts = new Map<string, number>();
    const flakyResource = dataResource<[string], string>({
      key: (id) => ["flaky-error", id],
      load: (id) => {
        const nextAttempts = (attempts.get(id) ?? 0) + 1;
        attempts.set(id, nextAttempts);
        return nextAttempts === 1
          ? Promise.reject(sharedError)
          : Promise.resolve(`recovered-${id}`);
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: (subscriber) => scheduled.push(subscriber),
    });

    expect(() =>
      store.readData(flakyResource, ["one"], firstOwnerReads),
    ).toThrow();
    store.commitDataDependencies(firstOwner, firstOwnerReads);
    expect(() =>
      store.readData(flakyResource, ["two"], secondOwnerReads),
    ).toThrow();
    store.commitDataDependencies(secondOwner, secondOwnerReads);
    await waitForNextMacrotask();

    expect(() =>
      store.readData(flakyResource, ["one"], firstOwnerReads),
    ).toThrow(sharedError);
    expect(() =>
      store.readData(flakyResource, ["two"], secondOwnerReads),
    ).toThrow(sharedError);

    scheduled.length = 0;
    expect(store.invalidateDataError(sharedError)).toBe(true);
    expect(scheduled).toEqual([firstOwner, secondOwner]);

    const byKey = new Map(
      store.inspectDataEntries().map((entry) => [entry.canonicalKey, entry]),
    );
    expect(byKey.get('["flaky-error","one"]')?.status).toBe("pending");
    expect(byKey.get('["flaky-error","two"]')?.status).toBe("pending");

    expect(() =>
      store.readData(flakyResource, ["one"], firstOwnerReads),
    ).toThrow();
    expect(() =>
      store.readData(flakyResource, ["two"], secondOwnerReads),
    ).toThrow();
    await waitForNextMacrotask();

    expect(store.readData(flakyResource, ["one"], firstOwnerReads)).toBe(
      "recovered-one",
    );
    expect(store.readData(flakyResource, ["two"], secondOwnerReads)).toBe(
      "recovered-two",
    );
  });

  it("does not invalidate untagged errors", () => {
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    expect(store.invalidateDataError(new Error("plain"))).toBe(false);
    expect(store.invalidateDataError("plain")).toBe(false);
  });

  it("recovers a rejected entry through refreshData", async () => {
    let attempts = 0;
    const flakyResource = dataResource({
      key: (id: string) => ["flaky-refresh", id],
      load: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error("load failed"))
          : Promise.resolve("recovered");
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await expect(store.refreshData(flakyResource, "one")).resolves.toEqual({
      error: new Error("load failed"),
      status: "rejected",
    });

    await expect(store.refreshData(flakyResource, "one")).resolves.toEqual({
      status: "fulfilled",
      value: "recovered",
    });
  });
});

describe("generation-lifetime loader signals", () => {
  function signalStore() {
    return createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
  }

  it("keeps the signal live until a successor becomes authoritative", async () => {
    const signals: AbortSignal[] = [];
    const gate = deferred<string>();
    let loads = 0;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["gen", id],
      load: (_id, { signal }) => {
        signals.push(signal);
        loads += 1;
        return loads === 1 ? "initial" : gate.promise;
      },
    });
    const store = signalStore();

    await store.refreshData(resource, "one");
    // The generation is authoritative: background work tied to the signal
    // (a payload decode filling holes) keeps running after the value lands.
    expect(signals[0]?.aborted).toBe(false);

    // A superseding refresh STARTING does not revoke authority — the stale
    // value stays fully alive (holes included) through the refresh window.
    const refresh = store.refreshData(resource, "one");
    expect(signals[0]?.aborted).toBe(false);

    // Authority transfers when the successor's value publishes.
    gate.resolve("refreshed");
    await refresh;
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe("superseded");
    expect(signals[1]?.aborted).toBe(false);
  });

  it("aborts the fulfilled generation's signal on hydrate-over", async () => {
    const signals: AbortSignal[] = [];
    const resource = dataResource({
      key: (id: string) => ["gen-hydrate", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return "loaded";
      },
    });
    const store = signalStore();

    await store.refreshData(resource, "one");
    store.hydrate([{ key: ["gen-hydrate", "one"], value: "pushed" }]);

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe("superseded");
  });

  it("aborts the fulfilled generation's signal on store disposal", async () => {
    const signals: AbortSignal[] = [];
    const resource = dataResource({
      key: (id: string) => ["gen-dispose", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return "loaded";
      },
    });
    const store = signalStore();

    await store.refreshData(resource, "one");
    store.dispose();

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe("store-disposed");
  });

  it("aborts the fulfilled generation's signal when the entry evicts", async () => {
    const signals: AbortSignal[] = [];
    const owner = {};
    const ownerReads: FigDataReads = new Map();
    const resource = dataResource({
      key: (id: string) => ["gen-evict", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return "loaded";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      inactiveRetentionMs: 0,
      schedule: () => undefined,
    });

    expect(store.readData(resource, ["one"], ownerReads)).toBe("loaded");
    store.commitDataDependencies(owner, ownerReads);
    store.releaseDataOwner(owner);
    await waitForNextMacrotask();

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe("evicted");
  });

  it("keeps the signal live across invalidateData", async () => {
    const signals: AbortSignal[] = [];
    const resource = dataResource({
      key: (id: string) => ["gen-invalidate", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return "loaded";
      },
    });
    const store = signalStore();

    await store.refreshData(resource, "one");
    store.invalidateData(resource, "one");

    // Marking stale does not revoke authority; only a newer load does.
    expect(signals[0]?.aborted).toBe(false);
  });

  it("aborts a rejected load's own signal", async () => {
    const signals: AbortSignal[] = [];
    const loadError = new Error("load failed");
    const resource = dataResource<[string], string>({
      key: (id: string) => ["gen-reject", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return signals.length === 1 ? Promise.reject(loadError) : "recovered";
      },
    });
    const store = signalStore();

    const first = await store.refreshData(resource, "one");
    expect(first.status).toBe("rejected");
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe(loadError);

    const second = await store.refreshData(resource, "one");
    expect(second.status).toBe("fulfilled");
    expect(signals[1]?.aborted).toBe(false);
  });

  it("uses the platform AbortError for a reasonless rejection", async () => {
    let signal: AbortSignal | undefined;
    const resource = dataResource<[], string>({
      key: () => ["gen-reject-without-reason"],
      load: (context) => {
        signal = context.signal;
        return Promise.reject();
      },
    });
    const store = signalStore();

    const result = await store.refreshData(resource);

    expect(result).toEqual({ error: undefined, status: "rejected" });
    expect(signal?.aborted).toBe(true);
    expect(signal?.reason).toBeInstanceOf(DOMException);
    expect(signal?.reason).toMatchObject({ name: "AbortError" });
  });

  it("keeps the stale generation alive when a refresh fails", async () => {
    const signals: AbortSignal[] = [];
    const resource = dataResource<[string], string>({
      key: (id: string) => ["gen-refresh-fail", id],
      load: (_id: string, { signal }) => {
        signals.push(signal);
        return signals.length === 1
          ? "initial"
          : Promise.reject(new Error("refresh failed"));
      },
    });
    const store = signalStore();

    await store.refreshData(resource, "one");
    const refresh = await store.refreshData(resource, "one");

    expect(refresh).toMatchObject({
      status: "rejected",
      staleValue: "initial",
    });
    // The failed generation aborts its own work; the previous generation
    // remains authoritative — its stale value and live holes stay usable.
    expect(signals[0]?.aborted).toBe(false);
    expect(signals[1]?.aborted).toBe(true);
  });

  it("aborts a pending cache-miss load when superseded at start", async () => {
    const signals: AbortSignal[] = [];
    const never = deferred<string>();
    let loads = 0;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["gen-pending", id],
      load: (_id, { signal }) => {
        signals.push(signal);
        loads += 1;
        return loads === 1 ? never.promise : "second";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    void store.refreshData(resource, "one");
    store.hydrate([{ key: ["gen-pending", "one"], value: "pushed" }]);

    // A value-less pending load has no authority to defer: it dies at once.
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBe("superseded");
  });
});

describe("load-context error attribution capability", () => {
  it("attributes live-generation errors and ignores retired generations", async () => {
    const captured: Array<LoadContextAttributeError | undefined> = [];
    const resource = dataResource<[], string>({
      key: () => ["payload-entry"],
      load: (context) => {
        captured.push(loadContextCapabilities(context)?.attributeError);
        return `value-${captured.length}`;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    const liveError = new Error("live hole");
    captured[0]?.(liveError);
    expect(dataResourceKeysForError(liveError)).toEqual([["payload-entry"]]);

    await store.refreshData(resource);
    const retiredError = new Error("retired hole");
    captured[0]?.(retiredError);
    expect(dataResourceKeysForError(retiredError)).toBeUndefined();

    const successorError = new Error("successor hole");
    captured[1]?.(successorError);
    expect(dataResourceKeysForError(successorError)).toEqual([
      ["payload-entry"],
    ]);
  });

  it("retires a value whose hole error was attributed before publish", async () => {
    // A hole's error row can share a network chunk with the root row (a
    // server component that throws synchronously), so attribution fires
    // before the loader's returned promise settles. It must survive publish.
    const holeError = new Error("sync hole");
    const gate = deferred<string>();
    let firstSignal: AbortSignal | undefined;
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["pre-publish-hole"],
      load: (context) => {
        loads += 1;
        if (loads === 1) {
          firstSignal = context.signal;
          loadContextCapabilities(context)?.attributeError(holeError);
          return "broken";
        }
        return gate.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    expect(dataResourceKeysForError(holeError)).toEqual([["pre-publish-hole"]]);
    expect(store.invalidateDataError(holeError)).toBe(true);
    expect(firstSignal?.reason).toBe(holeError);

    // Retired, not served stale: the next read suspends on a fresh load
    // instead of returning the broken value.
    let thrown: unknown;
    try {
      store.readData(resource, []);
    } catch (error) {
      thrown = error;
    }
    expect(loads).toBe(2);
    expect(thrown).toBeInstanceOf(Promise);
    gate.resolve("fresh");
    await waitForNextMacrotask();
    expect(store.readData(resource, [])).toBe("fresh");
  });

  it("attributes through a superseding refresh's window", async () => {
    const captured: Array<LoadContextAttributeError | undefined> = [];
    const gate = deferred<string>();
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["refresh-window-hole"],
      load: (context) => {
        captured.push(loadContextCapabilities(context)?.attributeError);
        loads += 1;
        return loads === 1 ? "v1" : gate.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    const refresh = store.refreshData(resource);

    // The visible value keeps its authority — and keeps attributing — until
    // the successor publishes.
    const holeError = new Error("window hole");
    captured[0]?.(holeError);
    expect(dataResourceKeysForError(holeError)).toEqual([
      ["refresh-window-hole"],
    ]);
    expect(store.invalidateDataError(holeError)).toBe(true);

    // The broken value is retired; the in-flight refresh delivers recovery.
    let thrown: unknown;
    try {
      store.readData(resource, []);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Promise);
    gate.resolve("v2");
    await refresh;
    expect(store.readData(resource, [])).toBe("v2");
  });

  it("rejects cleanly when the refresh fails after the broken value was retired", async () => {
    const captured: Array<LoadContextAttributeError | undefined> = [];
    let failRefresh: (error: unknown) => void = () => undefined;
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["retire-then-reject"],
      load: (context) => {
        captured.push(loadContextCapabilities(context)?.attributeError);
        loads += 1;
        if (loads === 1) return "v1";
        return new Promise<string>((_resolve, reject) => {
          failRefresh = reject;
        });
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    const refresh = store.refreshData(resource);

    const holeError = new Error("window hole");
    captured[0]?.(holeError);
    expect(store.invalidateDataError(holeError)).toBe(true);

    // The in-flight refresh fails, but the value it was refreshing is
    // already retired: the entry must reject with the refresh error, not
    // resurrect the retired value as a fulfilled `undefined`.
    const refreshError = new Error("refresh failed");
    failRefresh(refreshError);
    const result = await refresh;
    expect(result).toEqual({ error: refreshError, status: "rejected" });

    let thrown: unknown;
    try {
      store.readData(resource, []);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(refreshError);
    expect(loads).toBe(2);
  });

  it("keeps the previous value when a failed refresh attributed a hole error", async () => {
    const refreshHole = new Error("refresh hole");
    const stuck = deferred<string>();
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["failed-refresh-hole"],
      load: (context) => {
        loads += 1;
        if (loads === 2) {
          loadContextCapabilities(context)?.attributeError(refreshHole);
          return Promise.reject(new Error("refresh failed"));
        }
        return loads === 1 ? "v1" : stuck.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    const refresh = await store.refreshData(resource);
    expect(refresh.status).toBe("rejected");

    // The failed generation never published; invalidating its hole error
    // marks the entry stale but must not retire the live previous value.
    expect(store.invalidateDataError(refreshHole)).toBe(true);
    expect(store.readData(resource, [])).toBe("v1");
    expect(loads).toBe(3);
  });

  it("hydrating over an entry clears its attributed hole errors", async () => {
    const captured: Array<LoadContextAttributeError | undefined> = [];
    const stuck = deferred<string>();
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["hydrate-over-hole"],
      load: (context) => {
        captured.push(loadContextCapabilities(context)?.attributeError);
        loads += 1;
        return loads === 1 ? "v1" : stuck.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });

    await store.refreshData(resource);
    const holeError = new Error("stale hole");
    captured[0]?.(holeError);
    store.hydrate([{ key: ["hydrate-over-hole"], value: "pushed" }]);

    // The error still names the key, but the hydrated value is not the
    // broken one: invalidating marks it stale without retiring it.
    expect(store.invalidateDataError(holeError)).toBe(true);
    expect(store.readData(resource, [])).toBe("pushed");
  });
});

describe("load-context hydrate capability", () => {
  function capturingResource(key: string) {
    const captured: Array<LoadContextHydrate | undefined> = [];
    const resource = dataResource<[string], string>({
      key: (id: string) => [key, id],
      load: (_id, context) => {
        captured.push(loadContextCapabilities(context)?.hydrate);
        return `value-${captured.length}`;
      },
    });
    return { captured, resource };
  }

  function capabilityStore() {
    return createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
  }

  it("hydrates foreign keys through the calling store while authoritative", async () => {
    const { captured, resource } = capturingResource("cap");
    const store = capabilityStore();

    await store.refreshData(resource, "one");
    const hydrate = captured[0];
    expect(hydrate).toBeTypeOf("function");

    hydrate?.([{ key: ["cap-user", "1"], value: { name: "Ada" } }]);
    expect(store.snapshot()).toEqual(
      expect.arrayContaining([
        { key: ["cap-user", "1"], value: { name: "Ada" } },
      ]),
    );
  });

  it("keeps hydrating through a superseding refresh's window", async () => {
    const captured: Array<LoadContextHydrate | undefined> = [];
    const stuck = deferred<string>();
    let loads = 0;
    const resource = dataResource<[], string>({
      key: () => ["cap-window"],
      load: (context) => {
        captured.push(loadContextCapabilities(context)?.hydrate);
        loads += 1;
        return loads === 1 ? "v1" : stuck.promise;
      },
    });
    const store = capabilityStore();

    await store.refreshData(resource);
    void store.refreshData(resource);

    // The visible generation keeps its authority — and its data rows keep
    // hydrating — until the successor publishes, not when it merely starts.
    captured[0]?.([{ key: ["cap-window-user", "1"], value: "streamed" }]);
    expect(store.snapshot()).toEqual(
      expect.arrayContaining([
        { key: ["cap-window-user", "1"], value: "streamed" },
      ]),
    );
  });

  it("ignores hydration after supersession and disposal", async () => {
    const { captured, resource } = capturingResource("cap-guard");
    const store = capabilityStore();

    await store.refreshData(resource, "one");
    await store.refreshData(resource, "one");
    const superseded = captured[0];

    superseded?.([{ key: ["cap-guard-late", "1"], value: "late" }]);
    expect(store.snapshot()).not.toEqual(
      expect.arrayContaining([{ key: ["cap-guard-late", "1"], value: "late" }]),
    );

    const live = captured[1];
    store.dispose();
    live?.([{ key: ["cap-guard-late", "2"], value: "late" }]);
  });

  it("skips data rows targeting the loading entry's own key", async () => {
    const { captured, resource } = capturingResource("cap-self");
    const store = capabilityStore();
    const signals: AbortSignal[] = [];
    const selfAware = dataResource<[string], string>({
      key: (id: string) => ["cap-self", id],
      load: (_id, context) => {
        signals.push(context.signal);
        captured.push(loadContextCapabilities(context)?.hydrate);
        return "loader-value";
      },
    });
    void resource;

    await store.refreshData(selfAware, "one");
    const hydrate = captured[0];

    hydrate?.([
      { key: ["cap-self", "one"], value: "row-value" },
      { key: ["cap-self-other", "1"], value: "other" },
    ]);
    // The loader's own generation was not superseded by its own data row.
    expect(signals[0]?.aborted).toBe(false);
    const snapshot = store.snapshot();
    expect(snapshot).toEqual(
      expect.arrayContaining([
        { key: ["cap-self", "one"], value: "loader-value" },
        { key: ["cap-self-other", "1"], value: "other" },
      ]),
    );
  });

  it("hydrates mid-load, before the loader settles", async () => {
    const gate = deferred<string>();
    let hydrate: LoadContextHydrate | undefined;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["cap-midload", id],
      load: (_id, context) => {
        hydrate = loadContextCapabilities(context)?.hydrate;
        return gate.promise;
      },
    });
    const store = capabilityStore();

    const pending = store.refreshData(resource, "one");
    hydrate?.([{ key: ["cap-midload-user", "1"], value: "early" }]);
    expect(store.snapshot()).toEqual(
      expect.arrayContaining([
        { key: ["cap-midload-user", "1"], value: "early" },
      ]),
    );

    gate.resolve("done");
    await expect(pending).resolves.toEqual({
      status: "fulfilled",
      value: "done",
    });
  });
});

describe("ensureData", () => {
  function ensureStore() {
    return createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
  }

  it("loads on a cache miss and reuses the cached value", async () => {
    let loads = 0;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure", id],
      load: async (id: string) => {
        loads += 1;
        return `value-${id}`;
      },
    });
    const store = ensureStore();

    await expect(store.ensureData(resource, "one")).resolves.toBe("value-one");
    await expect(store.ensureData(resource, "one")).resolves.toBe("value-one");
    expect(loads).toBe(1);
  });

  it("ensures data through a captured handle after yielding", async () => {
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-handle", id],
      load: (id: string) => `value-${id}`,
    });
    const store = ensureStore();

    const data = store.run(() => readDataStore());
    await Promise.resolve();
    await expect(data.ensureData(resource, "one")).resolves.toBe("value-one");
  });

  it("shares an in-flight load instead of starting another", async () => {
    let loads = 0;
    const gate = deferred<string>();
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-shared", id],
      load: () => {
        loads += 1;
        return gate.promise;
      },
    });
    const store = ensureStore();

    const first = store.ensureData(resource, "one");
    const second = store.ensureData(resource, "one");
    gate.resolve("ready");
    await expect(first).resolves.toBe("ready");
    await expect(second).resolves.toBe("ready");
    expect(loads).toBe(1);
  });

  it("returns the stale value and revalidates in the background", async () => {
    let loads = 0;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-stale", id],
      load: async (id: string) => {
        loads += 1;
        return `v${loads}-${id}`;
      },
    });
    const store = ensureStore();

    await store.ensureData(resource, "one");
    store.invalidateData(resource, "one");
    await expect(store.ensureData(resource, "one")).resolves.toBe("v1-one");
    await waitForNextMacrotask();
    await expect(store.ensureData(resource, "one")).resolves.toBe("v2-one");
    expect(loads).toBe(2);
  });

  it("rejects with the cached load error and retries after invalidation", async () => {
    let attempts = 0;
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-reject", id],
      load: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("load failed");
        return "recovered";
      },
    });
    const store = ensureStore();

    await expect(store.ensureData(resource, "one")).rejects.toThrow(
      "load failed",
    );
    await expect(store.ensureData(resource, "one")).rejects.toThrow(
      "load failed",
    );
    expect(attempts).toBe(1);

    store.invalidateData(resource, "one");
    await expect(store.ensureData(resource, "one")).resolves.toBe("recovered");
  });

  it("retains an unclaimed pending ensure through the preload window", async () => {
    const gate = deferred<string>();
    const signals: AbortSignal[] = [];
    const evicted: string[] = [];
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-retain", id],
      load: (_id, { signal }) => {
        signals.push(signal);
        return gate.promise;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      onEntryEvict: (entry) => evicted.push(entry.canonicalKey),
      preloadRetentionMs: 0,
      schedule: () => undefined,
    });

    const pending = store.ensureData(resource, "one");
    // The 0ms preload window elapses while the load is still in flight; the
    // awaiting ensure must keep the entry alive instead of evict-and-abort.
    await waitForNextMacrotask();
    expect(signals[0]?.aborted).toBe(false);
    expect(evicted).toEqual([]);

    gate.resolve("ready");
    await expect(pending).resolves.toBe("ready");
  });

  it("resolves a hydration that supersedes the awaited load", async () => {
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-hydrate", id],
      load: () => never,
    });
    const store = ensureStore();

    const pending = store.ensureData(resource, "one");
    store.hydrate([{ key: ["ensure-hydrate", "one"], value: "pushed" }]);
    await expect(pending).resolves.toBe("pushed");
  });

  it("resolves hydrate-only entries and rejects missing ones", async () => {
    const hydrateOnly = dataResource<[string], string>({
      key: (id: string) => ["ensure-hydrate-only", id],
    });
    const store = ensureStore();

    store.hydrate([
      { key: ["ensure-hydrate-only", "one"], value: "from-server" },
    ]);
    await expect(store.ensureData(hydrateOnly, "one")).resolves.toBe(
      "from-server",
    );
    await expect(store.ensureData(hydrateOnly, "two")).rejects.toThrow(
      "no loader and no hydrated value",
    );
  });

  it("rejects on a disposed store", async () => {
    const resource = dataResource<[string], string>({
      key: (id: string) => ["ensure-disposed", id],
      load: (id: string) => id,
    });
    const store = ensureStore();

    store.dispose();
    await expect(store.ensureData(resource, "one")).rejects.toThrow("disposed");
  });
});

describe("capability requirements", () => {
  it("continues and narrows a present capability", () => {
    function nameOf(capability: { name: string } | undefined): string {
      requireCapability(capability !== undefined, "Storage is required.");
      return capability.name;
    }
    expect(nameOf({ name: "storage" })).toBe("storage");
    expect(() => nameOf(undefined)).toThrow(MissingCapabilityError);
  });

  it("preserves the reason without evaluating it", () => {
    const reason = vi.fn(() => "Storage is required.");
    expect(() => requireCapability(false, reason)).toThrow(
      expect.objectContaining({ name: "MissingCapabilityError", reason }),
    );
    requireCapability(true, reason);
    expect(reason).not.toHaveBeenCalled();
  });
});

describe("transferred values", () => {
  it.each([false, true])(
    "rejects a transfer without a loader (watch: %s)",
    (watched) => {
      expect(() =>
        dataResource<[], { rows: string[] }, string[]>({
          key: () => ["invalid-transfer"],
          transfer: (value) => value.rows,
          ...(watched ? { watch: () => undefined } : {}),
        }),
      ).toThrow("A data resource with a transfer function requires a loader.");
    },
  );

  it("allows a loaderless resource to disable transfer", () => {
    expect(() =>
      dataResource({ key: () => ["local-only"], transfer: false }),
    ).not.toThrow();
  });

  function seededStore() {
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    store.hydrate([{ key: ["seeded"], value: ["a"] }]);
    return store;
  }

  it("rebuilds a render read synchronously from its transfer form", () => {
    const resource = dataResource<[], string[]>({
      key: () => ["seeded"],
      load: ({ transferred }) => [...(transferred as string[]), "live"],
      transfer: (value) => value.slice(0, 1),
    });
    const store = seededStore();
    expect(store.readData(resource, [], new Map())).toEqual(["a", "live"]);
    store.dispose();
  });

  it.each(["resource", "key", "prefix"] as const)(
    "discards an unread transfer form invalidated by %s",
    async (target) => {
      const forms: unknown[] = [];
      const resource = dataResource<[], string, string>({
        key: () => ["unread-form", "one"],
        load: ({ transferred }) => {
          forms.push(transferred);
          return transferred ?? "fresh";
        },
        transfer: (value) => value,
      });
      const store = createDataStore({
        initialData: [{ key: ["unread-form", "one"], value: "old" }],
      });
      if (target === "resource") store.invalidateData(resource);
      else if (target === "key") store.invalidateDataKey(resource.key());
      else store.invalidateDataPrefix(["unread-form"]);

      await expect(store.ensureData(resource)).resolves.toBe("fresh");
      expect(forms).toEqual([undefined]);
      expect(store.snapshot()).toEqual([
        { key: ["unread-form", "one"], value: "fresh" },
      ]);
      store.dispose();
    },
  );

  it("uses a transfer form hydrated after an invalidation", async () => {
    const resource = dataResource<[], string, string>({
      key: () => ["rehydrated-form"],
      load: ({ transferred }) => transferred ?? "fresh",
      transfer: (value) => value,
    });
    const store = createDataStore({
      initialData: [{ key: ["rehydrated-form"], value: "old" }],
    });
    store.invalidateData(resource);
    store.hydrate([{ key: ["rehydrated-form"], value: "new" }]);
    await expect(store.ensureData(resource)).resolves.toBe("new");
    store.dispose();
  });

  it("discards an awaited form when its parked load is invalidated", async () => {
    const forms: unknown[] = [];
    const resource = dataResource<[], string, string>({
      key: () => ["parked-invalidated"],
      load: ({ transferred }) => {
        forms.push(transferred);
        return transferred ?? "fresh";
      },
      transfer: (value) => value,
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    store.awaitTransferForms([["parked-invalidated"]]);
    const parked = store.refreshData(resource);
    store.invalidateData(resource);
    store.hydrateMissing([{ key: ["parked-invalidated"], value: "old" }]);
    await expect(parked).resolves.toEqual({
      status: "fulfilled",
      value: "fresh",
    });
    expect(forms).toEqual([undefined]);
    store.dispose();
  });

  describe("invalidated awaited forms", () => {
    const key: DataResourceKey = ["awaited", "one"];
    function setup(load?: () => Promise<string>) {
      const forms: unknown[] = [];
      const resource = dataResource<[], string, string>({
        key: () => key,
        load: ({ transferred }) => {
          forms.push(transferred);
          return transferred ?? load?.() ?? "fresh";
        },
        transfer: (value) => value,
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        preloadRetentionMs: 100,
        schedule: () => undefined,
      });
      store.awaitTransferForms([key]);
      return { forms, resource, store };
    }

    it.each(["resource", "key", "prefix", "error"] as const)(
      "drops a form invalidated by %s before any read",
      async (target) => {
        const { forms, resource, store } = setup();
        if (target === "resource") store.invalidateData(resource);
        else if (target === "key") store.invalidateDataKey(key);
        else if (target === "prefix") store.invalidateDataPrefix(["awaited"]);
        else {
          const error = new Error("failed");
          markDataResourceError(error, key);
          store.invalidateDataError(error);
        }
        store.hydrateMissing([{ key, value: "old" }]);
        expect(store.snapshot()).toEqual([]);
        await expect(store.ensureData(resource)).resolves.toBe("fresh");
        expect(forms).toEqual([undefined]);
        store.dispose();
      },
    );

    it("keeps awaiting forms outside the invalidated prefix", async () => {
      const { resource, store } = setup();
      store.invalidateDataPrefix(["other"]);
      store.hydrateMissing([{ key, value: "form" }]);
      await expect(store.ensureData(resource)).resolves.toBe("form");
      store.dispose();
    });

    it("drops the form after its invalidated parked load is evicted", async () => {
      vi.useFakeTimers();
      const { resource, store } = setup();
      try {
        store.preloadData(resource);
        store.invalidateData(resource);
        vi.advanceTimersByTime(100);
        expect(store.inspectDataEntries()).toEqual([]);
        store.hydrateMissing([{ key, value: "old" }]);
        await expect(store.ensureData(resource)).resolves.toBe("fresh");
      } finally {
        store.dispose();
        vi.useRealTimers();
      }
    });

    it("does not let the form replace a live load", async () => {
      let resolve!: (value: string) => void;
      const live = new Promise<string>((settle) => {
        resolve = settle;
      });
      const { forms, resource, store } = setup(() => live);
      store.invalidateData(resource);
      const ensured = store.ensureData(resource);
      // The load starts without waiting for the discarded form.
      expect(forms).toEqual([undefined]);
      store.hydrateMissing([{ key, value: "old" }]);
      resolve("live");
      await expect(ensured).resolves.toBe("live");
      expect(forms).toEqual([undefined]);
      store.dispose();
    });

    it.each(["parked", "unread"] as const)(
      "uses an explicit hydrate after invalidating a %s key",
      async (state) => {
        const { forms, resource, store } = setup();
        if (state === "parked") store.preloadData(resource);
        store.invalidateData(resource);
        store.hydrate([{ key, value: "new" }]);
        store.hydrateMissing([{ key, value: "old" }]);
        await expect(store.ensureData(resource)).resolves.toBe("new");
        expect(forms).toEqual(["new"]);
        store.dispose();
      },
    );

    it.each(["parked", "unread"] as const)(
      "drops a form superseded by an explicit hydrate of a %s key",
      async (state) => {
        let resolve!: (value: string) => void;
        const live = new Promise<string>((settle) => {
          resolve = settle;
        });
        const { forms, resource, store } = setup(() => live);
        if (state === "parked") store.preloadData(resource);
        store.hydrate([{ key, value: "explicit" }]);
        store.invalidateData(resource);
        const ensured = store.ensureData(resource);
        store.hydrateMissing([{ key, value: "old" }]);
        resolve("live");
        await ensured;
        expect(forms).not.toContain("old");
        await vi.waitFor(() =>
          expect(store.snapshot()).toEqual([{ key, value: "live" }]),
        );
        store.dispose();
      },
    );

    it("does not let the form replace a load of an explicitly hydrated one", async () => {
      let resolve!: (value: string) => void;
      const building = new Promise<string>((settle) => {
        resolve = settle;
      });
      const forms: unknown[] = [];
      const resource = dataResource<[], string, string>({
        key: () => key,
        load: ({ transferred }) => {
          forms.push(transferred);
          return building;
        },
        transfer: (value) => value,
      });
      const { store } = setup();
      const ensured = store.ensureData(resource);
      store.hydrate([{ key, value: "explicit" }]);
      store.hydrateMissing([{ key, value: "old" }]);
      resolve("built");
      await expect(ensured).resolves.toBe("built");
      expect(forms).toEqual(["explicit"]);
      store.dispose();
    });

    it.each(["before", "after"] as const)(
      "drops the form of an evicted value settled %s its marker",
      async (order) => {
        vi.useFakeTimers();
        const forms: unknown[] = [];
        const resource = dataResource<[], string, string>({
          inactiveRetentionMs: 100,
          key: () => key,
          load: ({ transferred }) => {
            forms.push(transferred);
            return transferred ?? "fresh";
          },
          transfer: (value) => value,
        });
        const store = createRendererDataStore<object, null>({
          getLane: () => null,
          schedule: () => undefined,
        });
        try {
          if (order === "after") store.awaitTransferForms([key]);
          store.hydrate([{ key, value: "explicit" }]);
          void store.refreshData(resource);
          if (order === "before") store.awaitTransferForms([key]);
          vi.advanceTimersByTime(100);
          expect(store.inspectDataEntries()).toEqual([]);
          store.hydrateMissing([{ key, value: "old" }]);
          await expect(store.ensureData(resource)).resolves.toBe("fresh");
          expect(forms).toEqual(["explicit", undefined]);
        } finally {
          store.dispose();
          vi.useRealTimers();
        }
      },
    );

    it("drops a form whose marker arrived during an invalidated load", async () => {
      let resolve!: (value: string) => void;
      const live = new Promise<string>((settle) => {
        resolve = settle;
      });
      const forms: unknown[] = [];
      const resource = dataResource<[], string, string>({
        key: () => key,
        load: ({ transferred }) => {
          forms.push(transferred);
          return transferred ?? live;
        },
        transfer: (value) => value,
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule: () => undefined,
      });
      const ensured = store.ensureData(resource);
      store.awaitTransferForms([key]);
      store.invalidateData(resource);
      store.hydrateMissing([{ key, value: "old" }]);
      resolve("live");
      await expect(ensured).resolves.toBe("live");
      expect(forms).not.toContain("old");
      store.dispose();
    });

    it.each([
      ["resource", "marked"],
      ["resource", "unmarked"],
      ["key", "marked"],
      ["key", "unmarked"],
    ] as const)(
      "after invalidating a hydrated key by %s, drops a later %s row",
      async (target, marker) => {
        const keyOf = vi.fn((): DataResourceKey => key);
        const resource = dataResource<[], string, string>({
          key: keyOf,
          load: ({ transferred }) => transferred ?? "live",
          transfer: (value) => value,
        });
        const store = createRendererDataStore<object, null>({
          getLane: () => null,
          schedule: () => undefined,
        });
        store.hydrate([{ key, value: "initial" }]);
        if (target === "key") store.invalidateDataKey(key);
        else {
          store.invalidateData(resource);
          expect(keyOf).toHaveBeenCalledTimes(1);
        }
        if (marker === "marked") store.awaitTransferForms([key]);
        store.hydrateMissing([{ key, value: "old" }]);
        await expect(store.ensureData(resource)).resolves.toBe("live");
        store.dispose();
      },
    );

    it("waits for the form when retrying a load that failed after its marker", async () => {
      const forms: unknown[] = [];
      const resource = dataResource<[], string, string>({
        key: () => key,
        load: ({ transferred }) => {
          forms.push(transferred);
          return transferred ?? Promise.reject(new Error("offline"));
        },
        transfer: (value) => value,
      });
      const store = createRendererDataStore<object, null>({
        getLane: () => null,
        schedule: () => undefined,
      });
      const failed = store.refreshData(resource);
      store.awaitTransferForms([key]);
      await expect(failed).resolves.toMatchObject({ status: "rejected" });
      const retried = store.refreshData(resource);
      expect(forms).toEqual([undefined]);
      store.hydrateMissing([{ key, value: "form" }]);
      await expect(retried).resolves.toEqual({
        status: "fulfilled",
        value: "form",
      });
      store.dispose();
    });

    it.each(["resource", "key"] as const)(
      "omits an unread form invalidated by %s from snapshots",
      async (target) => {
        const resource = dataResource<[], string, string>({
          key: () => key,
          load: () => "live",
          transfer: (value) => `form:${value}`,
        });
        const store = createDataStore();
        // Reading binds the resource, which tells a form from a plain value.
        if (target === "key") await store.ensureData(resource);
        store.hydrate([{ key, value: "old" }]);
        expect(store.snapshot()).toEqual([{ key, value: "old" }]);
        if (target === "key") store.invalidateDataKey(key);
        else store.invalidateData(resource);
        expect(store.snapshot()).toEqual([]);
        store.dispose();
        expect(store.snapshot()).toEqual([]);
      },
    );

    it("keeps an invalidated live value in snapshots across dispose", async () => {
      const resource = dataResource<[], string, string>({
        key: () => key,
        load: () => "live",
        transfer: (value) => `form:${value}`,
      });
      const store = createDataStore();
      await store.ensureData(resource);
      store.invalidateData(resource);
      expect(store.snapshot()).toEqual([{ key, value: "form:live" }]);
      store.dispose();
      expect(store.snapshot()).toEqual([{ key, value: "form:live" }]);
    });

    it.each(["fails", "is released"] as const)(
      "keeps an unread form when its watch %s",
      async (end) => {
        const forms: unknown[] = [];
        let fail!: (error: unknown) => void;
        const resource = dataResource<[], string, string>({
          key: () => key,
          load: ({ transferred }) => {
            forms.push(transferred);
            return transferred ?? "live";
          },
          transfer: (value) => value,
          watch: (context) => {
            fail = context.fail;
          },
        });
        const store = createRendererDataStore<object, null>({
          getLane: () => null,
          schedule: () => undefined,
          watchSources: true,
        });
        const owner = {};
        const reads: FigDataReads = new Map();
        store.readData(resource, [], reads);
        store.commitDataDependencies(owner, reads);
        await Promise.resolve();
        expect(store.inspectDataEntries()[0]?.watching).toBe(true);

        store.hydrate([{ key, value: "form" }]);
        if (end === "fails") fail(new Error("offline"));
        else {
          store.releaseDataOwner(owner);
          await Promise.resolve();
          expect(store.inspectDataEntries()[0]?.watching).toBeUndefined();
        }
        expect(store.inspectDataEntries()[0]?.stale).toBe(true);
        expect(store.snapshot()).toEqual([{ key, value: "form" }]);
        await expect(store.ensureData(resource)).resolves.toBe("form");
        expect(forms).toEqual([undefined, "form"]);
        store.dispose();
      },
    );

    it("warns when another resource reads a key an invalidation named", async () => {
      const define = () =>
        dataResource<[], string>({ key: () => key, load: () => "live" });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const store = createDataStore({ initialData: [{ key, value: "init" }] });
      try {
        store.invalidateData(define());
        await store.ensureData(define());
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining("multiple resource definitions"),
        );
      } finally {
        store.dispose();
        warn.mockRestore();
      }
    });

    it("excludes a transfer: false entry named only by an invalidation", () => {
      const resource = dataResource<[], string>({
        key: () => key,
        load: () => "live",
        transfer: false,
      });
      const store = createDataStore({ initialData: [{ key, value: "local" }] });
      store.invalidateData(resource);
      expect(store.snapshot()).toEqual([]);
      store.dispose();
    });

    it("runs an invalidated parked load when the stream ends", async () => {
      const { resource, store } = setup();
      const parked = store.refreshData(resource);
      store.invalidateData(resource);
      store.releaseTransferForms();
      await expect(parked).resolves.toEqual({
        status: "fulfilled",
        value: "fresh",
      });
      store.dispose();
    });
  });

  it("throws in dev when a render read's seeded load returns a promise", () => {
    const resource = dataResource<[], string[]>({
      key: () => ["seeded"],
      load: async ({ transferred }) => [...(transferred as string[]), "live"],
      transfer: (value) => value.slice(0, 1),
    });
    const store = seededStore();
    expect(() => store.readData(resource, [], new Map())).toThrow(
      'Data resource "["seeded"]" was read in render with a transferred value',
    );
    store.dispose();
  });

  it("surfaces a seeded load's synchronous error instead of the promise diagnostic", async () => {
    const resource = dataResource<[], string[]>({
      key: () => ["seeded"],
      load: () => {
        throw new Error("invalid form");
      },
      transfer: (value) => value,
    });
    const store = seededStore();
    let thrown: unknown;
    try {
      store.readData(resource, [], new Map());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).not.toBeInstanceOf(Error);
    await thrown;
    expect(() => store.readData(resource, [], new Map())).toThrow(
      "invalid form",
    );
    store.dispose();
  });

  it("retires every generation when a transfer throws during disposal", async () => {
    const failing = dataResource({
      key: () => ["failing-transfer"],
      load: () => 1,
      transfer: (): number => {
        throw new Error("transfer failed");
      },
    });
    const aborted = vi.fn();
    const other = dataResource({
      key: () => ["other"],
      load: ({ signal }) => {
        signal.addEventListener("abort", aborted);
        return 2;
      },
    });
    const store = createDataStore();
    await store.ensureData(failing);
    await store.ensureData(other);
    expect(() => store.dispose()).toThrow("transfer failed");
    expect(aborted).toHaveBeenCalledOnce();
  });

  it("types the transferred value from the transfer form", () => {
    const resource = dataResource({
      key: (id: string) => ["typed-form", id],
      transfer: (value: { rows: string[] }) => value.rows,
      load: (_id, { transferred }) => {
        const rows: string[] | undefined = transferred;
        // @ts-expect-error the form is string[], not number[].
        const counts: number[] | undefined = transferred;
        void counts;
        return { rows: rows ?? [] };
      },
    });
    const untyped = dataResource({
      key: () => ["untyped-form"],
      load: ({ transferred }) => {
        // @ts-expect-error without transfer, the form is unknown.
        const rows: string[] | undefined = transferred;
        return rows ?? [];
      },
    });
    void resource;
    void untyped;
  });

  it("infers the form with load first and an annotated transfer parameter", () => {
    dataResource({
      key: () => ["load-first-form"],
      load: ({ transferred }) => {
        const rows: string[] | undefined = transferred;
        // @ts-expect-error the inferred form is string[], not number[].
        const counts: number[] | undefined = transferred;
        void counts;
        return { rows: rows ?? [] };
      },
      transfer: (value: { rows: string[] }) => value.rows,
    });
  });

  it("requires a form annotation when inference cannot determine it", () => {
    dataResource({
      key: () => ["loader-return-form"],
      load: ({ transferred }): { rows: string[] } => {
        // @ts-expect-error a loader return annotation alone leaves the form unknown.
        const rows: string[] | undefined = transferred;
        return { rows: rows ?? [] };
      },
      transfer: (value) => value.rows,
    });
    dataResource<[], { rows: string[] }>({
      key: () => ["default-form"],
      transfer: (value) => value.rows,
      load: ({ transferred }) => {
        // @ts-expect-error omitted generic arguments use defaults, not inference.
        const rows: string[] | undefined = transferred;
        return { rows: rows ?? [] };
      },
    });
    dataResource<[], { rows: string[] }, string[]>({
      key: () => ["explicit-form"],
      transfer: (value) => value.rows,
      load: ({ transferred }) => {
        const rows: string[] | undefined = transferred;
        // @ts-expect-error the explicit form is string[], not number[].
        const counts: number[] | undefined = transferred;
        void counts;
        return { rows: rows ?? [] };
      },
    });
  });

  it("lets a seeded load outside render be asynchronous", async () => {
    const resource = dataResource<[], string[]>({
      key: () => ["seeded"],
      load: async ({ transferred }) => [...(transferred as string[]), "live"],
      transfer: (value) => value.slice(0, 1),
    });
    const store = seededStore();
    await expect(store.ensureData(resource)).resolves.toEqual(["a", "live"]);
    store.dispose();
  });
});

describe("promised transfer forms", () => {
  // A live handle rebuilt from its form, like a client's collection.
  interface Handle {
    rows: string[];
  }

  function handleResource() {
    const seeds: unknown[] = [];
    const resource = dataResource<[], Handle, string[]>({
      key: () => ["handle"],
      load: ({ transferred }) => {
        seeds.push(transferred);
        return { rows: transferred ?? [] };
      },
      transfer: (handle) => handle.rows,
    });
    return { resource, seeds };
  }

  function rendererStore() {
    return createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
  }

  it("holds a load until its promised form arrives, then seeds it", async () => {
    const { resource, seeds } = handleResource();
    const store = rendererStore();
    store.awaitTransferForms([["handle"]]);
    const ensured = store.ensureData(resource);
    await waitForNextMacrotask();
    expect(seeds).toEqual([]);

    store.hydrateMissing([{ key: ["handle"], value: ["server"] }]);
    await expect(ensured).resolves.toEqual({ rows: ["server"] });
    expect(seeds).toEqual([["server"]]);
    store.dispose();
  });

  it("runs a held load without a form once the stream ends", async () => {
    const { resource, seeds } = handleResource();
    const store = rendererStore();
    store.awaitTransferForms([["handle"]]);
    const ensured = store.ensureData(resource);
    store.releaseTransferForms();
    await expect(ensured).resolves.toEqual({ rows: [] });
    expect(seeds).toEqual([undefined]);

    // A form arriving afterwards does not replace the loaded value.
    store.hydrateMissing([{ key: ["handle"], value: ["late"] }]);
    await expect(store.ensureData(resource)).resolves.toEqual({ rows: [] });
    store.dispose();
  });

  it("suspends a render read of a held key until its form arrives", async () => {
    const { resource } = handleResource();
    const store = rendererStore();
    store.awaitTransferForms([["handle"]]);
    let thrown: unknown;
    try {
      store.readData(resource, [], new Map());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Promise);

    store.hydrateMissing([{ key: ["handle"], value: ["server"] }]);
    await thrown;
    expect(store.readData(resource, [], new Map())).toEqual({
      rows: ["server"],
    });
    store.dispose();
  });

  it("does not wait for a form that already arrived or a load under way", async () => {
    const { resource, seeds } = handleResource();
    const store = rendererStore();
    store.hydrateMissing([{ key: ["handle"], value: ["early"] }]);
    store.awaitTransferForms([["handle"]]);
    await expect(store.ensureData(resource)).resolves.toEqual({
      rows: ["early"],
    });

    const other = dataResource<[], string>({
      key: () => ["other"],
      load: () => new Promise<string>(() => undefined),
    });
    // Disposal rejects this wait.
    store.ensureData(other).catch(() => undefined);
    store.awaitTransferForms([["other"]]);
    // A held key would leave its load parked; this one keeps loading.
    expect(store.inspectDataEntries().map((entry) => entry.status)).toEqual([
      "fulfilled",
      "pending",
    ]);
    expect(seeds).toEqual([["early"]]);
    store.dispose();
  });

  it("shares one held load across requests, including a refresh", async () => {
    const { resource, seeds } = handleResource();
    const store = rendererStore();
    store.awaitTransferForms([["handle"]]);
    const ensured = store.ensureData(resource);
    const refreshed = store.refreshData(resource);
    store.hydrateMissing([{ key: ["handle"], value: ["server"] }]);
    await expect(ensured).resolves.toEqual({ rows: ["server"] });
    await expect(refreshed).resolves.toEqual({
      status: "fulfilled",
      value: { rows: ["server"] },
    });
    expect(seeds).toEqual([["server"]]);
    store.dispose();
  });

  it("drops a held load whose entry is evicted", async () => {
    const { resource, seeds } = handleResource();
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      preloadRetentionMs: 0,
      schedule: () => undefined,
    });
    store.awaitTransferForms([["handle"]]);
    // Nothing holds a preload, so its entry evicts while the load waits.
    store.preloadData(resource);
    await waitForNextMacrotask();
    expect(store.inspectDataEntries()).toEqual([]);

    store.releaseTransferForms();
    expect(seeds).toEqual([]);
    // The key loads normally afterwards.
    await expect(store.ensureData(resource)).resolves.toEqual({ rows: [] });
    expect(seeds).toEqual([undefined]);
    store.dispose();
  });

  it("collects opted-in dependencies apart from the rows derived from them", async () => {
    const { resource: handle } = handleResource();
    const derived = dataResource<[], string>({
      key: () => ["derived"],
      load: async ({ data }) => (await data.ensureData(handle)).rows.join(),
    });
    const store = rendererStore();
    await store.ensureData(derived);
    const derivedKey = normalizeDataResourceKey(["derived"]);

    // Without a collector, the dependency precedes its derived row.
    expect(store.snapshotKeys([derivedKey]).map((entry) => entry.key)).toEqual([
      ["handle"],
      ["derived"],
    ]);
    const dependencies: FigDataHydrationEntry[] = [];
    expect(
      store.snapshotKeys([derivedKey], dependencies).map((entry) => entry.key),
    ).toEqual([["derived"]]);
    expect(dependencies).toEqual([{ key: ["handle"], value: [] }]);
    store.dispose();
  });

  it("collects only the dependencies, without transferring the requested entries", async () => {
    const { resource: handle } = handleResource();
    let derivedTransfers = 0;
    const derived = dataResource<[], string>({
      key: () => ["derived"],
      load: async ({ data }) => (await data.ensureData(handle)).rows.join(),
      transfer: (value) => {
        derivedTransfers += 1;
        return value;
      },
    });
    const store = rendererStore();
    await store.ensureData(derived);

    expect(
      store.snapshotDependencies([normalizeDataResourceKey(["derived"])]),
    ).toEqual([{ key: ["handle"], value: [] }]);
    expect(derivedTransfers).toBe(0);
    store.dispose();
  });

  it("restarts a push-only watch after a synchronous throw and invalidation", async () => {
    let attempts = 0;
    const resource = dataResource<[], string>({
      key: () => ["push-sync-throw"],
      watch: ({ publish }) => {
        attempts += 1;
        if (attempts === 1) throw new Error("boom");
        publish("recovered");
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
      watchSources: true,
    });

    const firstReads: FigDataReads = new Map();
    let pendingPromise: Promise<unknown> | undefined;
    try {
      store.readData(resource, [], firstReads);
    } catch (thrown) {
      pendingPromise = thrown as Promise<unknown>;
    }
    expect(pendingPromise).toBeDefined();
    await pendingPromise;
    expect(attempts).toBe(1);
    expect(store.inspectDataEntries()[0]?.status).toBe("rejected");
    expect(store.inspectDataEntries()[0]?.watching).toBeUndefined();

    // Discarding the failed render and immediately invalidating + re-reading
    // in the same turn must restart the watch instead of suspending forever.
    store.releaseDataReads(firstReads);
    store.invalidateData(resource);

    const retryReads: FigDataReads = new Map();
    let retryPromise: Promise<unknown> | undefined;
    try {
      store.readData(resource, [], retryReads);
    } catch (thrown) {
      retryPromise = thrown as Promise<unknown>;
    }
    expect(retryPromise).toBeDefined();
    await retryPromise;
    expect(attempts).toBe(2);
    expect(store.readData(resource, [], retryReads)).toBe("recovered");
    store.dispose();
  });

  it("clears a parked load when watch.publish settles the entry before hydration", async () => {
    const seeds: Array<unknown> = [];
    let publishValue: ((value: string) => void) | undefined;
    const holeError = new Error("hole failed");
    let firstLoad = true;
    const resource = dataResource<[], string, string>({
      key: () => ["parked-watch"],
      load: (context) => {
        if (firstLoad) {
          firstLoad = false;
          loadContextCapabilities(context)?.attributeError(holeError);
          return "initial";
        }
        seeds.push(context.transferred);
        return context.transferred ?? "loaded";
      },
      transfer: (value) => value,
      watch: ({ publish }) => {
        publishValue = publish;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
      watchSources: true,
    });

    // Establish an active watch via a committed subscriber, then retire the
    // entry back to pending through an attributed error while the watch stays live.
    const reads: FigDataReads = new Map();
    const owner = {};
    expect(store.readData(resource, [], reads)).toBe("initial");
    store.commitDataDependencies(owner, reads);
    await Promise.resolve();
    expect(publishValue).toBeDefined();

    store.invalidateDataError(holeError);
    store.awaitTransferForms([["parked-watch"]]);
    const parked = store.refreshData(resource);

    // Watch publishes while the load is parked.
    publishValue!("from-watch");
    await expect(parked).resolves.toMatchObject({
      status: "aborted",
      reason: "superseded",
    });

    // A subsequent hydrate() must apply normally instead of being dropped by
    // the stale parkedLoad closure or leaving an orphaned seed behind.
    store.hydrate([{ key: ["parked-watch"], value: "from-hydrate" }]);
    expect(store.inspectDataEntries()[0]?.value).toBe("from-hydrate");
    expect(seeds).toEqual([]);
    store.dispose();
  });

  it("includes the failing path in dev invalid-key errors and normalizes -0", () => {
    expect(normalizeDataResourceKey(["num", -0])).toBe(
      normalizeDataResourceKey(["num", 0]),
    );
    expect(() =>
      normalizeDataResourceKey(["user", { bad: Number.NaN }]),
    ).toThrow("Invalid number in data resource key at key[1].bad.");
    expect(() =>
      normalizeDataResourceKey([
        "user",
        { bad: undefined as unknown as never },
      ]),
    ).toThrow("Invalid undefined data resource key value at key[1].bad.");
    expect(() =>
      normalizeDataResourceKey(["user", new Date() as unknown as never]),
    ).toThrow("Invalid data resource key value at key[1].");
  });

  it("preserves inactive eviction timer when preloadRetentionMs is Infinity and a dependent ensureData aborts", async () => {
    vi.useFakeTimers();
    let resolveChild!: (value: string) => void;
    const child = dataResource<[], string>({
      key: () => ["infinite-preload-child"],
      load: () =>
        new Promise<string>((resolve) => {
          resolveChild = resolve;
        }),
    });
    let parentEnsure!: Promise<string>;
    const parent = dataResource<[], string>({
      key: () => ["infinite-preload-parent"],
      load: async ({ data }) => {
        parentEnsure = data.ensureData(child);
        return await parentEnsure;
      },
    });
    let supersededParent = false;
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
      preloadRetentionMs: Number.POSITIVE_INFINITY,
      inactiveRetentionMs: 100,
      onEntryChange(entry) {
        if (
          !supersededParent &&
          entry.canonicalKey === '["infinite-preload-child"]' &&
          entry.status === "fulfilled"
        ) {
          supersededParent = true;
          // Abort the dependent signal after child settles so releaseRetainer
          // schedules inactive cleanup right before ensureDataUntil's finally.
          store.hydrate([
            { key: ["infinite-preload-parent"], value: "hydrated" },
          ]);
        }
      },
    });
    try {
      const parentPromise = store.ensureData(parent).catch((error) => error);
      resolveChild("ok");
      await expect(parentEnsure).rejects.toBe("superseded");
      await parentPromise;
      expect(
        store
          .inspectDataEntries()
          .some((e) => e.canonicalKey === '["infinite-preload-child"]'),
      ).toBe(true);

      await vi.advanceTimersByTimeAsync(100);
      expect(
        store
          .inspectDataEntries()
          .some((e) => e.canonicalKey === '["infinite-preload-child"]'),
      ).toBe(false);
    } finally {
      store.dispose();
      vi.useRealTimers();
    }
  });

  it("cancels a running inactive timer on preloadData and ensureData when preloadRetentionMs is Infinity", async () => {
    vi.useFakeTimers();
    const preloadRes = dataResource<[], string>({
      key: () => ["infinite-preload-cancel"],
      load: () => "preloaded",
    });
    const ensureRes = dataResource<[], string>({
      key: () => ["infinite-ensure-cancel"],
      load: () => "ensured",
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
      preloadRetentionMs: Number.POSITIVE_INFINITY,
      inactiveRetentionMs: 100,
    });
    try {
      // Sync load schedules the 100ms inactive timer since preloadRetentionMs is Infinity.
      store.preloadData(preloadRes);
      await store.ensureData(ensureRes);

      await vi.advanceTimersByTimeAsync(60);
      store.preloadData(preloadRes);
      expect(await store.ensureData(ensureRes)).toBe("ensured");

      // Past the original 100ms window, both entries must still be retained.
      await vi.advanceTimersByTimeAsync(60);
      const keys = store.inspectDataEntries().map((e) => e.canonicalKey);
      expect(keys).toContain('["infinite-preload-cancel"]');
      expect(keys).toContain('["infinite-ensure-cancel"]');
    } finally {
      store.dispose();
      vi.useRealTimers();
    }
  });

  it("validates all loader hydrate keys before writing and warns once per batch on self-key rows", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    let batchError: unknown;
    const resource = dataResource<[], string>({
      key: () => ["loader-batch-self"],
      load: (context) => {
        const caps = loadContextCapabilities(context)!;
        try {
          caps.hydrate([
            { key: ["loader-batch-valid"], value: "should-not-write" },
            { key: ["loader-batch-invalid", Number.NaN], value: "bad" },
          ]);
        } catch (error) {
          batchError = error;
        }
        caps.hydrate([
          { key: ["loader-batch-self"], value: "skip-1" },
          { key: ["loader-batch-self"], value: "skip-2" },
          { key: ["loader-batch-foreign"], value: "applied" },
        ]);
        return "own-value";
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    try {
      expect(await store.ensureData(resource)).toBe("own-value");
      expect(batchError).toBeInstanceOf(Error);
      const entries = new Map(
        store.inspectDataEntries().map((e) => [e.canonicalKey, e.value]),
      );
      expect(entries.has('["loader-batch-valid"]')).toBe(false);
      expect(entries.get('["loader-batch-foreign"]')).toBe("applied");
      expect(entries.get('["loader-batch-self"]')).toBe("own-value");
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
      store.dispose();
    }
  });

  it("clears awaitedForms when watch.publish settles so a later refresh keeps the visible value", async () => {
    let publishValue: ((value: string) => void) | undefined;
    const holeError = new Error("hole failed");
    let loads = 0;
    const resource = dataResource<[], string, string>({
      key: () => ["parked-watch-refresh"],
      load: (context) => {
        loads += 1;
        if (loads === 1) {
          loadContextCapabilities(context)?.attributeError(holeError);
          return "initial";
        }
        return `reloaded-${loads}`;
      },
      transfer: (value) => value,
      watch: ({ publish }) => {
        publishValue = publish;
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
      watchSources: true,
    });
    try {
      const reads: FigDataReads = new Map();
      const owner = {};
      expect(store.readData(resource, [], reads)).toBe("initial");
      store.commitDataDependencies(owner, reads);
      await Promise.resolve();

      store.invalidateDataError(holeError);
      store.awaitTransferForms([["parked-watch-refresh"]]);
      const parked = store.refreshData(resource);

      publishValue!("from-watch");
      await expect(parked).resolves.toMatchObject({
        status: "aborted",
        reason: "superseded",
      });

      // A refresh before releaseTransferForms must not wipe the published value or park again.
      const refreshed = store.refreshData(resource);
      await expect(refreshed).resolves.toEqual({
        status: "fulfilled",
        value: "reloaded-2",
      });
      expect(store.inspectDataEntries()[0]).toMatchObject({
        status: "fulfilled",
        value: "reloaded-2",
      });
    } finally {
      store.dispose();
    }
  });

  it("lets a resumed loader during releaseTransferForms hydrate a sibling parked key as seed", async () => {
    const seedsB: Array<unknown> = [];
    const resourceA = dataResource<[], string>({
      key: () => ["release-sibling-a"],
      load: (context) => {
        loadContextCapabilities(context)!.hydrate([
          { key: ["release-sibling-b"], value: "seed-from-a" },
        ]);
        return "value-a";
      },
    });
    const resourceB = dataResource<[], string, string>({
      key: () => ["release-sibling-b"],
      load: ({ transferred }) => {
        seedsB.push(transferred);
        return `b:${transferred ?? "none"}`;
      },
      transfer: (value) => value,
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      schedule: () => undefined,
    });
    try {
      store.awaitTransferForms([["release-sibling-a"], ["release-sibling-b"]]);
      const parkedA = store.refreshData(resourceA);
      const parkedB = store.refreshData(resourceB);

      store.releaseTransferForms();

      await expect(parkedA).resolves.toEqual({
        status: "fulfilled",
        value: "value-a",
      });
      await expect(parkedB).resolves.toEqual({
        status: "fulfilled",
        value: "b:seed-from-a",
      });
      expect(seedsB).toEqual(["seed-from-a"]);
    } finally {
      store.dispose();
    }
  });

  it("evicts an abandoned preloaded pending load after speculative readData", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const resource = dataResource<[string], string>({
      key: (id) => ["preload-speculative", id],
      load: (_id, { signal }) => {
        signals.push(signal);
        return new Promise<string>(() => undefined);
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      preloadRetentionMs: 100,
      schedule: () => undefined,
    });
    try {
      // Case 1: speculative render is abandoned before preloadRetentionMs elapses;
      // the preload timer must remain armed and evict the unclaimed load.
      store.preloadData(resource, "before-expiry");
      const reads1: FigDataReads = new Map();
      expect(() =>
        store.readData(resource, ["before-expiry"], reads1),
      ).toThrow();
      store.releaseDataReads(reads1);
      await vi.advanceTimersByTimeAsync(99);
      expect(signals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signals[0]?.aborted).toBe(true);
      expect(signals[0]?.reason).toBe("evicted");
      expect(store.inspectDataEntries()).toEqual([]);

      // Case 2: preloadRetentionMs elapses while the speculative render still
      // holds the entry; once abandoned, the orphaned load must be evicted.
      store.preloadData(resource, "after-expiry");
      const reads2: FigDataReads = new Map();
      expect(() =>
        store.readData(resource, ["after-expiry"], reads2),
      ).toThrow();
      await vi.advanceTimersByTimeAsync(150);
      expect(signals[1]?.aborted).toBe(false);

      store.releaseDataReads(reads2);
      await Promise.resolve();
      expect(signals[1]?.aborted).toBe(true);
      expect(signals[1]?.reason).toBe("evicted");
      expect(store.inspectDataEntries()).toEqual([]);

      // Case 3: dropping a speculative read without a preload must not cancel
      // an ordinary in-flight loader.
      const reads3: FigDataReads = new Map();
      expect(() => store.readData(resource, ["ordinary"], reads3)).toThrow();
      store.releaseDataReads(reads3);
      await Promise.resolve();
      expect(signals[2]?.aborted).toBe(false);
      expect(
        store
          .inspectDataEntries()
          .some((e) => e.canonicalKey === '["preload-speculative","ordinary"]'),
      ).toBe(true);
    } finally {
      store.dispose();
      vi.useRealTimers();
    }
  });

  it("keeps an infinite-retention preload alive when a speculative read is dropped", async () => {
    let signal: AbortSignal | undefined;
    const resource = dataResource<[], string>({
      key: () => ["infinite-preload-speculative"],
      load: ({ signal: loadSignal }) => {
        signal = loadSignal;
        return new Promise<string>(() => undefined);
      },
    });
    const store = createRendererDataStore<object, null>({
      getLane: () => null,
      preloadRetentionMs: Number.POSITIVE_INFINITY,
      schedule: () => undefined,
    });
    try {
      store.preloadData(resource);
      const reads: FigDataReads = new Map();
      expect(() => store.readData(resource, [], reads)).toThrow();
      store.releaseDataReads(reads);
      await Promise.resolve();
      expect(signal?.aborted).toBe(false);
      expect(store.inspectDataEntries()).toHaveLength(1);
    } finally {
      store.dispose();
    }
  });
});

function waitForNextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
