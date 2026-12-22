import {
  Activity,
  createElement,
  readPromise,
  Suspense,
  transition,
  type StateSetter,
  useState,
  useBeforePaint,
  useDeferredValue,
  useSyncExternalStore,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, expect, it, vi } from "vitest";
import { createRenderer } from "../../fig-reconciler/src/index.ts";
import { IdleLane, runWithPriority } from "../../fig-reconciler/src/lanes.ts";
import * as scheduler from "../../fig-reconciler/src/scheduler.ts";
import { createRoot, type FigRoot, flushSync, hydrateRoot } from "./index.ts";
import {
  deferred,
  FakeElement,
  FakeText,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";

installFakeDocument();
const roots: FigRoot[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
});

it.each([
  { mounted: false, unitsBeforeYield: 0 },
  { mounted: true, unitsBeforeYield: 0 },
  { mounted: true, unitsBeforeYield: 1 },
])(
  "keeps a root render queued during a yield (mounted: $mounted, completed units: $unitsBeforeYield)",
  async ({ mounted, unitsBeforeYield }) => {
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    if (mounted)
      flushSync(() => root.render(createElement("span", null, "initial")));

    let checks = 0;
    let queuedDuringYield = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (checks++ !== unitsBeforeYield) return shouldYield();
      scheduler.requestPaint();
      queueMicrotask(() => {
        queuedDuringYield = true;
        root.render(createElement("span", null, "latest"));
      });
      return true;
    });

    root.render(createElement("span", null, "intermediate"));
    await waitForHostTurns(15);
    expect(queuedDuringYield).toBe(true);
    // No subsequent update or flushSync should be needed to rescue this work.
    expect(container.textContent).toBe("latest");
  },
);

it("rebases alternating urgent and deferred functional updates in dispatch order", async () => {
  let set: StateSetter<number> = () => {};
  function Counter() {
    const [count, setter] = useState(1);
    set = setter;
    return createElement("span", null, count);
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(Counter, null)));
  set((value) => value * 10);
  flushSync(() => set((value) => value + 1));
  expect(container.textContent).toBe("2");
  set((value) => value * 3);
  flushSync(() => set((value) => value + 100));
  expect(container.textContent).toBe("102");
  await waitForHostTurns();
  expect(container.textContent).toBe("133");
});

it("preserves functional updates made while suspended primary content is hidden", async () => {
  const gate = deferred<string>();
  let set: StateSetter<number> = () => {};
  function Counter() {
    const [count, setter] = useState(1);
    set = setter;
    if (count > 1) readPromise(gate.promise);
    return createElement("span", null, count);
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() =>
    root.render(
      createElement(
        Suspense,
        { fallback: createElement("i", null, "loading") },
        createElement(Counter, null),
      ),
    ),
  );
  flushSync(() => set((value) => value + 1));
  flushSync(() => set((value) => value * 10));
  gate.resolve("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("20");
});

it.each(["promise", "urgent reveal"] as const)(
  "reveals attempted rebase history without committing stale state on %s",
  async (resume) => {
    const gate = deferred<void>();
    let setCount!: StateSetter<number>;
    let setBlocked!: StateSetter<boolean>;
    const commits: number[] = [];
    function Counter({ blocked }: { blocked: boolean }) {
      const [count, set] = useState(0);
      setCount = set;
      if (count === 11 && blocked) readPromise(gate.promise);
      useBeforePaint(() => {
        commits.push(count);
      });
      return createElement("span", null, count);
    }
    function App() {
      const [blocked, set] = useState(true);
      setBlocked = set;
      return createElement(
        Suspense,
        { fallback: createElement("i", null, "loading") },
        createElement(Counter, { blocked }),
      );
    }
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(createElement(App)));
    setCount((value) => value + 1);
    flushSync(() => setCount((value) => value + 10));
    expect(container.textContent).toBe("10");
    await waitForHostTurns();
    expect(container.textContent).toBe("10loading");
    commits.length = 0;
    if (resume === "promise") gate.resolve(undefined);
    else flushSync(() => setBlocked(false));
    await waitForHostTurns();
    expect(container.textContent).toBe("11");
    expect(commits).toEqual([11]);
    gate.resolve(undefined);
    await waitForHostTurns();
  },
);

it("keeps rebase priorities when a rendered fallback is abandoned", async () => {
  const gate = deferred<void>();
  let setCount!: StateSetter<number>;
  let renderedFallback = false;
  let interrupted = false;
  let committedFallback = false;
  let urgentText = "";
  function Counter({ blocked }: { blocked: boolean }) {
    const [count, set] = useState(0);
    setCount = set;
    if (count === 11 && blocked) readPromise(gate.promise);
    return createElement("span", null, count);
  }
  function Fallback() {
    renderedFallback = true;
    useBeforePaint(() => {
      committedFallback = true;
    });
    return createElement("i", null, "loading");
  }
  const tree = (blocked: boolean) =>
    createElement(
      Suspense,
      { fallback: createElement(Fallback) },
      createElement(Counter, { blocked }),
    );
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(tree(true)));
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (renderedFallback && !interrupted) {
      interrupted = true;
      scheduler.requestPaint();
      queueMicrotask(() => {
        flushSync(() => root.render(tree(false)));
        urgentText = container.textContent;
      });
      return true;
    }
    return shouldYield();
  });
  setCount((value) => value + 1);
  flushSync(() => setCount((value) => value + 10));
  await waitForHostTurns(15);
  expect(interrupted).toBe(true);
  expect(committedFallback).toBe(false);
  expect(urgentText).toBe("10");
  expect(container.textContent).toBe("11");
  gate.resolve(undefined);
  await waitForHostTurns();
});

it("retains a suspended transition update when urgent work commits on the same queue", async () => {
  const gate = deferred<string>();
  let set: StateSetter<number> = () => {};
  function Counter() {
    const [count, setter] = useState(0);
    set = setter;
    if (count === 1) readPromise(gate.promise);
    return createElement("span", null, count);
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() =>
    root.render(
      createElement(
        Suspense,
        { fallback: createElement("i", null, "loading") },
        createElement(Counter, null),
      ),
    ),
  );
  transition(() => set((value) => value + 1));
  await waitForHostTurns();
  expect(container.textContent).toBe("0");
  flushSync(() => set((value) => value + 10));
  expect(container.textContent).toBe("10");
  gate.resolve("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("11");
});

it.each([false, true])(
  "does not promote skipped transition state when a sync suspension reveals before the transition (rebased: %s)",
  async (rebased) => {
    const gate = deferred<string>();
    let setCount: StateSetter<number> = () => {};
    let setSibling: StateSetter<number> = () => {};
    let setBlocked: StateSetter<boolean> = () => {};
    function Counter({ blocked }: { blocked: boolean }) {
      const [count, set] = useState(0);
      setCount = set;
      if (count >= 10 && blocked) readPromise(gate.promise);
      return createElement("span", null, count);
    }
    function Sibling() {
      const [count, set] = useState(0);
      setSibling = set;
      return createElement("b", null, "|", count);
    }
    function App() {
      const [blocked, set] = useState(true);
      setBlocked = set;
      return createElement(
        "main",
        null,
        createElement(
          Suspense,
          { fallback: createElement("i", null, "loading") },
          createElement(Counter, { blocked }),
        ),
        createElement(Sibling, null),
      );
    }
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(createElement(App, null)));
    transition(() => {
      setCount((value) => value + 1);
      setSibling((value) => value + 1);
    });
    if (rebased) flushSync(() => setCount((value) => value));
    flushSync(() => setCount((value) => value + 10));
    flushSync(() => setBlocked(false));
    expect(container.textContent).toBe("10|0");
    gate.resolve("ready");
    await waitForHostTurns();
    expect(container.textContent).toBe("11|1");
  },
);

it("retires committed root-transition dependencies before the lane pool wraps", async () => {
  const gate = deferred<string>();
  let suspend: StateSetter<boolean> = () => {};
  function Content() {
    const [pending, set] = useState(false);
    suspend = set;
    if (pending) readPromise(gate.promise);
    return createElement("b", null, "ready");
  }
  const content = createElement(
    Suspense,
    { fallback: createElement("i", null, "loading") },
    createElement(Content, null),
  );
  function App({ label }: { label: string }) {
    return createElement("main", null, label, content);
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(App, { label: "initial:" })));
  transition(() => root.render(createElement(App, { label: "committed:" })));
  await waitForHostTurns();
  expect(container.textContent).toBe("committed:ready");
  // The transition pool has ten lanes. Reuse the root's now-completed lane
  // for independent suspended component state, then update the root again.
  for (let index = 0; index < 9; index += 1) transition(() => {});
  transition(() => suspend(true));
  await waitForHostTurns();
  expect(container.textContent).toBe("committed:ready");
  transition(() => root.render(createElement(App, { label: "independent:" })));
  await waitForHostTurns();
  expect(container.textContent).toBe("independent:ready");
  gate.resolve("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("independent:ready");
});

it("hydrates deferred values using the server value rather than a client mount placeholder", async () => {
  function App() {
    const value = useDeferredValue("ready", "loading");
    return createElement("span", null, value);
  }
  expect(await renderToHtml(createElement(App))).toBe("<span>ready</span>");
  const container = new FakeElement("root");
  const span = new FakeElement("span");
  span.appendChild(new FakeText("ready"));
  container.appendChild(span);
  const errors: unknown[] = [];
  flushSync(() => {
    roots.push(
      hydrateRoot(container as unknown as Element, createElement(App), {
        onRecoverableError(error) {
          errors.push(error);
        },
      }),
    );
  });
  expect(errors).toEqual([]);
  expect(container.childNodes).toEqual([span]);
  expect(container.textContent).toBe("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("ready");
});

it("still renders the initial deferred placeholder on a client-only mount", async () => {
  function App() {
    return createElement("span", null, useDeferredValue("ready", "loading"));
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(App)));
  expect(container.textContent).toBe("loading");
  await waitForHostTurns();
  expect(container.textContent).toBe("ready");
});

it("retains attempted updates when an outer fallback discards an inner fallback", async () => {
  const innerGate = deferred<string>();
  const outerGate = deferred<string>();
  let setCount: StateSetter<number> = () => {};
  let setBlocked: StateSetter<boolean> = () => {};
  function Counter() {
    const [count, set] = useState(1);
    setCount = set;
    if (count > 1) readPromise(innerGate.promise);
    return createElement("span", null, count);
  }
  function OuterBlocker() {
    const [blocked, set] = useState(false);
    setBlocked = set;
    if (blocked) readPromise(outerGate.promise);
    return null;
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() =>
    root.render(
      createElement(
        Suspense,
        { fallback: createElement("i", null, "outer") },
        createElement(
          Suspense,
          { fallback: createElement("i", null, "inner") },
          createElement(Counter),
        ),
        createElement(OuterBlocker),
      ),
    ),
  );
  flushSync(() => {
    setCount((value) => value + 1);
    setBlocked(true);
  });
  expect(container.textContent).toBe("1outer");
  expect((container.childNodes[0] as FakeElement).style.display).toBe("none");
  outerGate.resolve("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("1inner");
  expect((container.childNodes[0] as FakeElement).style.display).toBe("none");
  innerGate.resolve("ready");
  await waitForHostTurns();
  expect(container.textContent).toBe("2");
});

it("does not spin deferred work while hydration is suspended", async () => {
  const gate = deferred<string>();
  let renders = 0;
  function App() {
    renders += 1;
    if (renders > 50) throw new Error("Hydration retries did not settle");
    const value = useDeferredValue("ready", "loading");
    readPromise(gate.promise);
    return createElement("span", null, value);
  }
  const container = new FakeElement("root");
  const span = new FakeElement("span");
  span.appendChild(new FakeText("ready"));
  container.appendChild(span);
  const errors: unknown[] = [];
  flushSync(() => {
    roots.push(
      hydrateRoot(container as unknown as Element, createElement(App), {
        onRecoverableError(error) {
          errors.push(error);
        },
      }),
    );
  });
  await waitForHostTurns();
  const suspendedRenders = renders;
  await waitForHostTurns();
  expect(renders).toBe(suspendedRenders);
  expect(container.childNodes).toEqual([span]);
  gate.resolve("ready");
  await waitForHostTurns();
  expect(errors).toEqual([]);
  expect(container.childNodes).toEqual([span]);
  expect(container.textContent).toBe("ready");
});

it.each(["default", "idle", "transition"] as const)(
  "isolates a same-lane batch arriving during a yielded %s render instead of committing a torn frame",
  async (mode) => {
    const setters: StateSetter<number>[] = [];
    const frames: string[] = [];
    let firstRendered = false;

    function Counter({ id }: { id: number }) {
      const [count, set] = useState(0);
      setters[id] = set;
      if (id === 0 && count === 1) firstRendered = true;
      useBeforePaint(() => {
        if (id === 1) frames.push(container.textContent);
      });
      return createElement("span", null, count);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() =>
      root.render([
        createElement(Counter, { key: "a", id: 0 }),
        createElement(Counter, { key: "b", id: 1 }),
      ]),
    );
    frames.length = 0;

    const bump = () => {
      for (const set of setters) set((n) => n + 1);
    };
    const gate = deferred<void>();
    let interleaved = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (firstRendered && !interleaved) {
        interleaved = true;
        scheduler.requestPaint();
        queueMicrotask(() => {
          if (mode === "default") bump();
          else if (mode === "idle") runWithPriority(IdleLane, bump);
          else gate.resolve();
        });
        return true;
      }
      return shouldYield();
    });

    if (mode === "default") bump();
    else if (mode === "idle") runWithPriority(IdleLane, bump);
    else {
      // Async transition schedules a second update on the same transition lane
      // after awaiting while the first slice is yielded.
      void transition(async (_signal, update) => {
        bump();
        await gate.promise;
        update(bump);
      });
    }

    await waitForHostTurns(20);
    expect(interleaved).toBe(true);
    expect(container.textContent).toBe("22");
    for (const frame of frames) {
      expect(frame[0]).toBe(frame[1]);
    }
  },
);

it.each([false, true])(
  "retries a hiding Suspense boundary when a same-lane interleaved update unblocks it (updates sibling: %s)",
  async (updateOther) => {
    const unresolved = new Promise<void>(() => {});
    let setOther!: StateSetter<number>;
    let setCount!: StateSetter<number>;
    let otherRendered = false;

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      if (n === 1) otherRendered = true;
      return createElement("span", null, `o:${n}`);
    }
    function Child() {
      const [n, set] = useState(0);
      setCount = set;
      if (n === 1) readPromise(unresolved);
      return createElement("span", null, `c:${n}`);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() =>
      root.render([
        createElement(Other, { key: "o" }),
        createElement(
          Suspense,
          { key: "s", fallback: createElement("i", null, "L") },
          createElement(Child, { key: "c" }),
        ),
      ]),
    );

    let interleaved = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (otherRendered && !interleaved) {
        interleaved = true;
        scheduler.requestPaint();
        queueMicrotask(() => {
          if (updateOther) setOther(2);
          setCount(2);
        });
        return true;
      }
      return shouldYield();
    });

    setOther(1);
    setCount(1);
    await waitForHostTurns(25);
    expect(interleaved).toBe(true);
    expect(container.textContent).toBe(updateOther ? "o:2c:2" : "o:1c:2");
  },
);

it("releases a committed update behind a new fallback while a later same-lane update is pending", async () => {
  const unresolved = new Promise<void>(() => {});
  const setters: StateSetter<number>[] = [];
  const bump = () => {
    for (const set of setters) set((n) => n + 1);
  };
  let firstRendered = false;
  let afterReveal = "";

  function Counter({ id }: { id: number }) {
    const [n, set] = useState(0);
    setters[id] = set;
    if (id === 0 && n === 1) firstRendered = true;
    if (id === 1 && n === 1) readPromise(unresolved);
    useBeforePaint(() => {
      if (id !== 0 || n !== 1) return;
      // Reveal the boundary before the interleaved batch renders.
      queueMicrotask(() => {
        flushSync(bump);
        afterReveal = container.textContent;
      });
    }, [n]);
    return createElement("span", null, `${n};`);
  }

  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() =>
    root.render([
      createElement(Counter, { key: 0, id: 0 }),
      createElement(
        Suspense,
        { key: "s", fallback: createElement("i", null, "L") },
        createElement(Counter, { key: 1, id: 1 }),
        // Suspending above leaves this queue unread in the committed batch.
        createElement(Counter, { key: 2, id: 2 }),
      ),
    ]),
  );

  let interleaved = false;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (firstRendered && !interleaved) {
      interleaved = true;
      bump();
      return true;
    }
    return shouldYield();
  });

  bump();
  await waitForHostTurns(25);
  expect(interleaved).toBe(true);
  expect(afterReveal).toBe("2;2;2;");
  expect(container.textContent).toBe("3;3;3;");
});

it("preserves interleaved updates inside a hiding Suspense primary when retryInconsistentStores discards the fallback", async () => {
  const unresolved = new Promise<void>(() => {});
  let storeValue = "A";
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const setStore = (next: string) => {
    storeValue = next;
    for (const listener of listeners) listener();
  };

  let setCount!: StateSetter<number>;
  let setTrigger!: StateSetter<number>;
  let storeRenderedX = false;

  function StoreView() {
    const value = useSyncExternalStore(subscribe, () => storeValue);
    const [, set] = useState(0);
    setTrigger = set;
    if (value === "X") storeRenderedX = true;
    return createElement("span", null, `s:${value}`);
  }
  function Child() {
    const value = useSyncExternalStore(subscribe, () => storeValue);
    const [count, set] = useState(0);
    setCount = set;
    if (value === "X") readPromise(unresolved);
    return createElement("span", null, `c:${value}:${count}`);
  }

  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() =>
    root.render([
      createElement(StoreView, { key: "s" }),
      createElement(
        Suspense,
        { key: "b", fallback: createElement("i", null, "L") },
        createElement(Child, { key: "c" }),
      ),
    ]),
  );
  expect(container.textContent).toBe("s:Ac:A:0");

  let interleaved = false;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (storeRenderedX && !interleaved) {
      interleaved = true;
      scheduler.requestPaint();
      queueMicrotask(() => {
        // Flip the store back to "A" without notifying so retryInconsistentStores
        // detects the tear after Suspense hides its primary and retries synchronously.
        storeValue = "A";
        runWithPriority(IdleLane, () => setCount(99));
      });
      return true;
    }
    return shouldYield();
  });

  setStore("X");
  setTrigger(1);
  await waitForHostTurns(25);
  expect(interleaved).toBe(true);
  expect(container.textContent).toBe("s:Ac:A:99");
});

it.each(["preserved", "root"] as const)(
  "unblocks %s suspension when a same-lane interleaved update resolves the suspending state",
  async (kind) => {
    const unresolved = new Promise<void>(() => {});
    const gate = deferred<void>();
    let setOther!: StateSetter<number>;
    let setCount!: StateSetter<number>;
    let otherRendered = false;

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      if (n === 1) otherRendered = true;
      return createElement("span", null, `o:${n}`);
    }
    function Child() {
      const [n, set] = useState(0);
      setCount = set;
      if (n === 1) readPromise(unresolved);
      return createElement("span", null, `c:${n}`);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() =>
      root.render([
        createElement(Other, { key: "o" }),
        kind === "preserved"
          ? createElement(
              Suspense,
              { key: "s", fallback: createElement("i", null, "L") },
              createElement(Child, { key: "c" }),
            )
          : createElement(Child, { key: "c" }),
      ]),
    );
    expect(container.textContent).toBe("o:0c:0");

    let interleaved = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (otherRendered && !interleaved) {
        interleaved = true;
        scheduler.requestPaint();
        queueMicrotask(() => {
          if (kind === "preserved") {
            gate.resolve();
          } else {
            setOther(2);
            setCount(2);
          }
        });
        return true;
      }
      return shouldYield();
    });

    if (kind === "preserved") {
      void transition(async (_signal, update) => {
        setOther(1);
        setCount(1);
        await gate.promise;
        update(() => {
          setOther(2);
          setCount(2);
        });
      });
    } else {
      setOther(1);
      setCount(1);
    }

    await waitForHostTurns(25);
    expect(interleaved).toBe(true);
    expect(container.textContent).toBe("o:2c:2");
  },
);

it.each([
  { batchKind: "transition", revealAlsoUpdates: false },
  { batchKind: "transition", revealAlsoUpdates: true },
  { batchKind: "idle", revealAlsoUpdates: false },
  { batchKind: "idle", revealAlsoUpdates: true },
] as const)(
  "rebases interleaved $batchKind updates on a revealing Activity without tearing (revealAlsoUpdates: $revealAlsoUpdates)",
  async ({ batchKind, revealAlsoUpdates }) => {
    let setHidden!: StateSetter<boolean>;
    let setOther!: StateSetter<number>;
    let setChild!: StateSetter<number>;
    let otherRenderedAfterReveal = false;
    let revealStarted = false;
    const commits: string[] = [];

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      if (revealStarted) otherRenderedAfterReveal = true;
      useBeforePaint(() => {
        commits.push(container.textContent);
      }, [n]);
      return createElement("span", null, `o:${n}`);
    }
    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      useBeforePaint(() => {
        commits.push(container.textContent);
      }, [n]);
      return createElement("span", null, `c:${n}`);
    }
    function App() {
      const [hidden, set] = useState(true);
      setHidden = set;
      return createElement(
        "div",
        null,
        createElement(Other, { key: "o" }),
        createElement(
          Activity,
          { key: "a", mode: hidden ? "hidden" : "visible" },
          createElement(Child, { key: "c" }),
        ),
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(createElement(App)));
    commits.length = 0;

    let interleaved = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (otherRenderedAfterReveal && !interleaved) {
        interleaved = true;
        const dispatch = () => {
          setOther((n) => n + 1);
          setChild((n) => n + 1);
        };
        if (batchKind === "transition") transition(dispatch);
        else runWithPriority(IdleLane, dispatch);
        return true;
      }
      return shouldYield();
    });

    revealStarted = true;
    setHidden(false);
    if (revealAlsoUpdates) {
      setOther((n) => n + 1);
      setChild((n) => n + 1);
    }

    await waitForHostTurns(25);
    expect(interleaved).toBe(true);
    const expectedFinal = revealAlsoUpdates ? "o:2c:2" : "o:1c:1";
    expect(container.textContent).toBe(expectedFinal);
    for (const snapshot of commits) {
      const match = /^o:(\d+)c:(\d+)$/.exec(snapshot);
      if (match) expect(match[1]).toBe(match[2]);
    }
  },
);

it("keeps a solo DefaultLane interleaved update on a revealing Activity ahead of IdleLane", async () => {
  let setHidden!: StateSetter<boolean>;
  let setOther!: StateSetter<number>;
  let setChild!: StateSetter<number>;
  let otherRenderedAfterReveal = false;
  let revealStarted = false;
  const order: string[] = [];

  function Other() {
    const [n, set] = useState(0);
    setOther = set;
    if (revealStarted) otherRenderedAfterReveal = true;
    useBeforePaint(() => {
      if (n > 0) order.push(`other:${n}`);
    }, [n]);
    return createElement("span", null, `o:${n}`);
  }
  function Child() {
    const [n, set] = useState(0);
    setChild = set;
    useBeforePaint(() => {
      if (n > 0) order.push(`child:${n}`);
    }, [n]);
    return createElement("span", null, `c:${n}`);
  }
  function App() {
    const [hidden, set] = useState(true);
    setHidden = set;
    return createElement(
      "div",
      null,
      createElement(Other, { key: "o" }),
      createElement(
        Activity,
        { key: "a", mode: hidden ? "hidden" : "visible" },
        createElement(Child, { key: "c" }),
      ),
    );
  }

  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(App)));

  let interleaved = false;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (otherRenderedAfterReveal && !interleaved) {
      interleaved = true;
      setChild(1);
      runWithPriority(IdleLane, () => setOther(1));
      return true;
    }
    return shouldYield();
  });

  revealStarted = true;
  setHidden(false);

  await waitForHostTurns(25);
  expect(interleaved).toBe(true);
  expect(container.textContent).toBe("o:1c:1");
  expect(order).toEqual(["child:1", "other:1"]);
});

it.each([
  "already-fallback",
  "committed-fallback",
  "hiding-on-reveal",
] as const)(
  "rebases interleaved transition updates inside a %s Suspense primary under a revealing Activity",
  async (mode) => {
    const unresolved = new Promise<void>(() => {});
    let setHidden!: StateSetter<boolean>;
    let setOther!: StateSetter<number>;
    let setChild!: StateSetter<number>;
    let setSuspend!: StateSetter<boolean>;
    let otherRenderedAfterReveal = false;
    let revealStarted = false;
    let shouldSuspend = mode === "already-fallback";
    const commits: string[] = [];

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      if (revealStarted) otherRenderedAfterReveal = true;
      useBeforePaint(() => {
        commits.push(container.textContent);
      }, [n]);
      return createElement("span", null, `o:${n}`);
    }
    function Child() {
      const [n, set] = useState(0);
      const [suspend, setS] = useState(false);
      setChild = set;
      setSuspend = setS;
      if ((shouldSuspend || suspend) && n === 0) readPromise(unresolved);
      useBeforePaint(() => {
        commits.push(container.textContent);
      }, [n]);
      return createElement("span", null, `c:${n}`);
    }
    function App() {
      const [hidden, set] = useState(true);
      setHidden = set;
      return createElement(
        "div",
        null,
        createElement(Other, { key: "o" }),
        createElement(
          Activity,
          { key: "a", mode: hidden ? "hidden" : "visible" },
          createElement(
            Suspense,
            { key: "s", fallback: createElement("i", null, "L") },
            createElement(Child, { key: "c" }),
          ),
        ),
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(createElement(App)));
    // Wait for hidden Activity prerender to settle before revealing.
    await waitForHostTurns(10);
    if (mode === "committed-fallback") {
      setSuspend(true);
      await waitForHostTurns(10);
    }
    commits.length = 0;

    let interleaved = false;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (otherRenderedAfterReveal && !interleaved) {
        interleaved = true;
        transition(() => {
          setOther(1);
          setChild(1);
        });
        return true;
      }
      return shouldYield();
    });

    shouldSuspend = true;
    revealStarted = true;
    setHidden(false);

    await waitForHostTurns(25);
    expect(interleaved).toBe(true);
    expect(container.textContent).toBe("o:1c:1");
    for (const snapshot of commits) {
      expect(snapshot).not.toBe("o:1L");
      expect(snapshot).not.toBe("o:1c:0");
    }
  },
);

it("does not rebase interleaved updates inside a nested still-hidden Activity when only the outer Activity reveals", async () => {
  let setOuterHidden!: StateSetter<boolean>;
  let setInnerHidden!: StateSetter<boolean>;
  let setOther!: StateSetter<number>;
  let setChild!: StateSetter<number>;
  let otherRenderedAfterReveal = false;
  let revealStarted = false;
  let childRenders = 0;

  function Other() {
    const [n, set] = useState(0);
    setOther = set;
    if (revealStarted) otherRenderedAfterReveal = true;
    return createElement("span", null, `o:${n}`);
  }
  function Child() {
    const [n, set] = useState(0);
    setChild = set;
    childRenders++;
    return createElement("span", null, `c:${n}`);
  }
  function App() {
    const [outerHidden, setOuter] = useState(true);
    const [innerHidden, setInner] = useState(true);
    setOuterHidden = setOuter;
    setInnerHidden = setInner;
    return createElement(
      "div",
      null,
      createElement(Other, { key: "o" }),
      createElement(
        Activity,
        { key: "outer", mode: outerHidden ? "hidden" : "visible" },
        createElement(
          Activity,
          { key: "inner", mode: innerHidden ? "hidden" : "visible" },
          createElement(Child, { key: "c" }),
        ),
      ),
    );
  }

  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(App)));

  let interleaved = false;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (otherRenderedAfterReveal && !interleaved) {
      interleaved = true;
      transition(() => {
        setOther(1);
        setChild(1);
      });
      return true;
    }
    return shouldYield();
  });

  revealStarted = true;
  setOuterHidden(false);

  await waitForHostTurns(25);
  expect(interleaved).toBe(true);
  expect(childRenders).toBeGreaterThan(0);
  // Reveal inner Activity and verify Child converges cleanly.
  flushSync(() => setInnerHidden(false));
  await waitForHostTurns(25);
  expect(container.textContent).toBe("o:1c:1");
});

function createCoordinatedAuditRenderer() {
  const hiddenElements = new WeakSet<FakeElement>();
  const hiddenText = new WeakMap<FakeText, string>();
  const visibleText = (node: FakeElement | FakeText): string => {
    if (node instanceof FakeText)
      return hiddenText.has(node) ? "" : node.nodeValue;
    if (hiddenElements.has(node)) return "";
    return node.childNodes
      .map((child) =>
        child instanceof FakeElement || child instanceof FakeText
          ? visibleText(child)
          : "",
      )
      .join("");
  };
  const renderer = createRenderer<FakeElement, FakeElement, FakeText>({
    createInstance: (type) => new FakeElement(type),
    createTextInstance: (text) => new FakeText(text),
    appendInitialChild: (parent, child) => {
      parent.insertBefore(child, null);
    },
    finalizeInitialInstance: () => {},
    insertBefore: (parent, child, before) => {
      parent.insertBefore(child, before);
    },
    removeChild: (parent, child) => {
      parent.removeChild(child);
    },
    commitUpdate: () => {},
    commitTextUpdate: (text, value) => {
      text.nodeValue = value;
    },
    hideInstance: (instance) => {
      hiddenElements.add(instance);
    },
    unhideInstance: (instance) => {
      hiddenElements.delete(instance);
    },
    hideTextInstance: (text) => {
      hiddenText.set(text, text.nodeValue);
      text.nodeValue = "";
    },
    unhideTextInstance: (text, value) => {
      hiddenText.delete(text);
      text.nodeValue = value;
    },
  });
  return { renderer, visibleText };
}

it.each([
  { mode: "deferred", batchKind: "transition" },
  { mode: "deferred", batchKind: "idle" },
  { mode: "parked", batchKind: "transition" },
  { mode: "parked", batchKind: "idle" },
] as const)(
  "rebases updates arriving while a DefaultLane Activity reveal is $mode by a commitCoordinator ($batchKind)",
  async ({ mode, batchKind }) => {
    const { renderer, visibleText } = createCoordinatedAuditRenderer();
    const container = new FakeElement("root");
    const root = renderer.createRoot(container);
    let setHidden!: StateSetter<boolean>;
    let setOther!: StateSetter<number>;
    let setChild!: StateSetter<number>;
    const commits: string[] = [];
    const commitPriorities: string[] = [];
    let holdReveal = false;
    let releaseReveal: (() => void) | null = null;
    let resumeParked: (() => void) | null = null;

    renderer.installCommitCoordinator({
      name: "reveal-interleaved-audit",
      suspend: (_r, onReady) => {
        if (mode === "parked" && holdReveal) {
          resumeParked = onReady;
          return true;
        }
        return false;
      },
      commit: (ctx) => {
        commitPriorities.push(ctx.priority);
        if (mode === "deferred" && holdReveal) {
          holdReveal = false;
          releaseReveal = () => {
            ctx.runMutation(() => undefined);
            ctx.captureFinished();
          };
          return { interrupt: () => {} };
        }
        return false;
      },
    });

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      useBeforePaint(() => {
        commits.push(visibleText(container));
      }, [n]);
      return createElement("span", null, `o:${n}`);
    }
    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      useBeforePaint(() => {
        commits.push(visibleText(container));
      }, [n]);
      return createElement("span", null, `c:${n}`);
    }
    function App() {
      const [hidden, set] = useState(true);
      setHidden = set;
      return createElement(
        "div",
        null,
        createElement(Other, { key: "o" }),
        createElement(
          Activity,
          { key: "a", mode: hidden ? "hidden" : "visible" },
          createElement(Child, { key: "c" }),
        ),
      );
    }

    try {
      renderer.flushSync(() => root.render(createElement(App)));
      await waitForHostTurns(10);
      commits.length = 0;
      commitPriorities.length = 0;

      holdReveal = true;
      setHidden(false);
      await waitForHostTurns(5);

      const dispatch = () => {
        setOther(1);
        setChild(1);
      };
      if (batchKind === "transition") transition(dispatch);
      else runWithPriority(IdleLane, dispatch);

      if (mode === "deferred") {
        expect(releaseReveal).not.toBeNull();
        releaseReveal!();
      } else {
        expect(resumeParked).not.toBeNull();
        holdReveal = false;
        resumeParked!();
      }

      await waitForHostTurns(25);
      expect(visibleText(container)).toBe("o:1c:1");
      for (const snapshot of commits) {
        const match = /^o:(\d+)c:(\d+)$/.exec(snapshot);
        if (match) expect(match[1]).toBe(match[2]);
      }
      // Rebased reveal + follow-up batch should not emit an extra phantom idle commit.
      expect(commitPriorities).toEqual(
        batchKind === "transition"
          ? ["blocking", "transition"]
          : ["blocking", "idle"],
      );
    } finally {
      renderer.flushSync(() => root.unmount());
    }
  },
);

it("keeps a solo DefaultLane update arriving during a deferred Activity reveal ahead of IdleLane without phantom commits", async () => {
  const { renderer, visibleText } = createCoordinatedAuditRenderer();
  const container = new FakeElement("root");
  const root = renderer.createRoot(container);
  let setHidden!: StateSetter<boolean>;
  let setOther!: StateSetter<number>;
  let setChild!: StateSetter<number>;
  const order: string[] = [];
  const commitPriorities: string[] = [];
  let holdReveal = false;
  let releaseReveal: (() => void) | null = null;

  renderer.installCommitCoordinator({
    name: "reveal-solo-default-audit",
    commit: (ctx) => {
      commitPriorities.push(ctx.priority);
      if (holdReveal) {
        holdReveal = false;
        releaseReveal = () => {
          ctx.runMutation(() => undefined);
          ctx.captureFinished();
        };
        return { interrupt: () => {} };
      }
      return false;
    },
  });

  function Other() {
    const [n, set] = useState(0);
    setOther = set;
    useBeforePaint(() => {
      if (n > 0) order.push(`other:${n}`);
    }, [n]);
    return createElement("span", null, `o:${n}`);
  }
  function Child() {
    const [n, set] = useState(0);
    setChild = set;
    useBeforePaint(() => {
      if (n > 0) order.push(`child:${n}`);
    }, [n]);
    return createElement("span", null, `c:${n}`);
  }
  function App() {
    const [hidden, set] = useState(true);
    setHidden = set;
    return createElement(
      "div",
      null,
      createElement(Other, { key: "o" }),
      createElement(
        Activity,
        { key: "a", mode: hidden ? "hidden" : "visible" },
        createElement(Child, { key: "c" }),
      ),
    );
  }

  try {
    renderer.flushSync(() => root.render(createElement(App)));
    await waitForHostTurns(10);
    commitPriorities.length = 0;

    holdReveal = true;
    setHidden(false);
    await waitForHostTurns(5);

    expect(releaseReveal).not.toBeNull();
    setChild(1);
    runWithPriority(IdleLane, () => setOther(1));
    releaseReveal!();

    await waitForHostTurns(25);
    expect(visibleText(container)).toBe("o:1c:1");
    expect(order).toEqual(["child:1", "other:1"]);
    expect(commitPriorities).toEqual(["blocking", "blocking", "idle"]);
  } finally {
    renderer.flushSync(() => root.unmount());
  }
});

it("flushes a rebased SyncLane update synchronously when flushSync runs during a yielded Activity reveal", async () => {
  let setHidden!: StateSetter<boolean>;
  let setChild!: StateSetter<number>;
  let childRenderedAfterReveal = false;
  let revealStarted = false;

  function Child() {
    const [n, set] = useState(0);
    setChild = set;
    if (revealStarted) childRenderedAfterReveal = true;
    return createElement("span", null, `c:${n}`);
  }
  function Sibling() {
    return createElement("span", null, "s");
  }
  function App() {
    const [hidden, set] = useState(true);
    setHidden = set;
    return createElement(
      "div",
      null,
      createElement(
        Activity,
        { key: "a", mode: hidden ? "hidden" : "visible" },
        createElement(Child, { key: "c" }),
      ),
      createElement(Sibling, { key: "s" }),
    );
  }

  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  flushSync(() => root.render(createElement(App)));
  await waitForHostTurns(10);

  let yielded = false;
  let observedAfterFlushSync: string | null = null;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (childRenderedAfterReveal && !yielded) {
      yielded = true;
      scheduler.requestPaint();
      queueMicrotask(() => {
        flushSync(() => setChild(1));
        observedAfterFlushSync = container.textContent;
      });
      return true;
    }
    return shouldYield();
  });

  revealStarted = true;
  setHidden(false);
  await waitForHostTurns(10);
  expect(yielded).toBe(true);
  expect(observedAfterFlushSync).toBe("c:1s");
});
