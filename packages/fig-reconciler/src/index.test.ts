/// <reference types="node" />
import { AsyncLocalStorage } from "node:async_hooks";
import {
  Activity,
  assets,
  createContext,
  createDataStore,
  createElement,
  dataResource,
  type DataResourceWatchContext,
  ErrorBoundary,
  type FigNode,
  meta,
  type Props,
  readContext,
  readData,
  readPromise,
  Suspense,
  type StartTransition,
  type StateSetter,
  stylesheet,
  title,
  transition,
  useBeforeLayout,
  useBeforePaint,
  useSyncExternalStore,
  useDeferredValue,
  useMemo,
  useReactive,
  useState,
  useStableEvent,
  useTransition,
  ViewTransition,
} from "@bgub/fig";
import { Assets, createPortalNode } from "@bgub/fig/internal";
import type {
  DataStoreEntrySnapshot,
  FigDataReads,
  FigDataStore,
} from "@bgub/fig/internal";
import type {
  ReconcilerCommitContext,
  ReconcilerCommitCoordinator,
} from "@bgub/fig-reconciler/commit-coordinator";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  FigDevtoolsCommitInspection,
  FigDevtoolsFiberSnapshot,
  FigDevtoolsGlobalHook,
  FigDevtoolsRootSnapshot,
} from "./devtools.ts";
import { createRenderer, type HostConfig } from "./index.ts";
import {
  act,
  ImmediatePriority,
  requestPaint,
  scheduleCallback,
} from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";
import { createViewTransitionCommitCoordinator } from "./view-transitions.ts";

class TestText {
  parentNode: TestElement | null = null;
  hidden = false;

  constructor(public nodeValue: string) {}

  get textContent(): string {
    return this.hidden ? "" : this.nodeValue;
  }
}

class TestElement {
  childNodes: Array<TestElement | TestText> = [];
  parentNode: TestElement | null = null;
  attributeReads = 0;
  hidden = false;

  constructor(public type: string) {}

  getAttribute(_name: string): string | null {
    this.attributeReads += 1;
    return "test-value";
  }

  getAttributeNames(): string[] {
    this.attributeReads += 1;
    return ["data-test"];
  }

  insertBefore(
    node: TestElement | TestText,
    child: TestElement | TestText | null,
  ): void {
    node.parentNode?.removeChild(node);

    if (child === null) {
      this.childNodes.push(node);
    } else {
      const index = this.childNodes.indexOf(child);
      if (index === -1) this.childNodes.push(node);
      else this.childNodes.splice(index, 0, node);
    }

    node.parentNode = this;
  }

  removeChild(node: TestElement | TestText): void {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) this.childNodes.splice(index, 1);
    node.parentNode = null;
  }

  get textContent(): string {
    if (this.hidden) return "";
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];

    if (value !== "") {
      const text = new TestText(value);
      text.parentNode = this;
      this.childNodes.push(text);
    }
  }
}

const host: HostConfig<TestElement, TestElement, TestText> = {
  createInstance: (type) => new TestElement(type),
  createTextInstance: (text) => new TestText(text),
  appendInitialChild: (parent, child) => parent.insertBefore(child, null),
  finalizeInitialInstance: () => undefined,
  insertBefore: (parent, child, before) => parent.insertBefore(child, before),
  removeChild: (parent, child) => parent.removeChild(child),
  hideInstance: (instance) => {
    instance.hidden = true;
  },
  unhideInstance: (instance) => {
    instance.hidden = false;
  },
  hideTextInstance: (text) => {
    text.hidden = true;
  },
  unhideTextInstance: (text) => {
    text.hidden = false;
  },
  commitUpdate: () => undefined,
  commitTextUpdate: (text, value) => {
    text.nodeValue = value;
  },
};

function commitCoordinatorHostTypeChecks(): void {
  const renderer = createRenderer(host);
  const mismatched: ReconcilerCommitCoordinator<string, string> = {
    name: "mismatched",
    commit: () => false,
  };

  // @ts-expect-error coordinator host identities must match the renderer.
  renderer.installCommitCoordinator(mismatched);
}

void commitCoordinatorHostTypeChecks;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const globalWithDevtoolsHook = globalThis as typeof globalThis & {
  __FIG_DEVTOOLS_GLOBAL_HOOK__?: FigDevtoolsGlobalHook;
};

function collectDevtoolsCommits(): FigDevtoolsRootSnapshot[] {
  const commits: FigDevtoolsRootSnapshot[] = [];
  globalWithDevtoolsHook.__FIG_DEVTOOLS_GLOBAL_HOOK__ = {
    inject(renderer) {
      expect(renderer).toEqual({
        name: "Fig",
        packageName: "@bgub/fig-reconciler",
      });
      return 7;
    },
    onCommitRoot(rendererId, snapshot) {
      expect(rendererId).toBe(7);
      commits.push(snapshot);
    },
  };
  return commits;
}

function collectDevtoolsInspections(): FigDevtoolsCommitInspection[] {
  const inspections: FigDevtoolsCommitInspection[] = [];
  globalWithDevtoolsHook.__FIG_DEVTOOLS_GLOBAL_HOOK__ = {
    inject() {
      return 7;
    },
    onCommitRoot(_rendererId, _snapshot, inspection) {
      if (inspection !== undefined) inspections.push(inspection);
    },
  };
  return inspections;
}

function dataSubscriberCounts(handle: object): number[] {
  if (!hasInspectDataEntries(handle)) {
    throw new Error("Expected test data store to expose entry inspection.");
  }
  return handle.inspectDataEntries().map((entry) => entry.subscriberCount);
}

function hasInspectDataEntries(handle: object): handle is {
  inspectDataEntries(): readonly DataStoreEntrySnapshot[];
} {
  return (
    "inspectDataEntries" in handle &&
    typeof handle.inspectDataEntries === "function"
  );
}

afterEach(() => {
  delete globalWithDevtoolsHook.__FIG_DEVTOOLS_GLOBAL_HOOK__;
  vi.restoreAllMocks();
});

describe("reconciler", () => {
  it("drains independent roots scheduled by one reactive effect", async () => {
    const { createRoot } = createRenderer(host);
    const containers = Array.from(
      { length: 1_001 },
      () => new TestElement("root"),
    );
    const roots = containers.map((container) => createRoot(container));
    function App() {
      useReactive(() => {
        for (const root of roots) root.render("ready");
      }, []);
      return null;
    }
    const parent = createRoot(new TestElement("parent"));
    await act(() => parent.render(createElement(App, null)));
    expect(
      containers.every((container) => container.textContent === "ready"),
    ).toBe(true);
  });

  it("recovers on the same root after act stops a reactive update loop", async () => {
    const { createRoot } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    function Loop() {
      const [count, setCount] = useState(0);
      useReactive(() => {
        if (count < 1_000) setCount(count + 1);
      }, [count]);
      return String(count);
    }
    await expect(
      act(() => root.render(createElement(Loop, null))),
    ).rejects.toThrow("synchronous work flush limit");
    await act(() => root.render("recovered"));
    expect(container.textContent).toBe("recovered");
  });

  it("reschedules a root whose pending render was abandoned by act", async () => {
    const { createRoot } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let runs = 0;
    function repeat(): undefined {
      if (++runs < 3_000) scheduleCallback(ImmediatePriority, repeat);
    }
    await expect(
      act(() => {
        root.render("pending");
        scheduleCallback(ImmediatePriority, repeat);
      }),
    ).rejects.toThrow("synchronous work flush limit");
    expect(container.textContent).toBe("");
    await act(() => root.render("recovered"));
    expect(container.textContent).toBe("recovered");
  });

  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    "retries a deferred placeholder independently of the final value (early ping: %s, boundary: %s)",
    async (earlyPing, withBoundary) => {
      const initial = deferred<string>();
      const final = deferred<string>();
      const { createRoot, flushSync } = createRenderer(host);
      const container = new TestElement("root");
      const root = createRoot(container);
      let renders = 0;
      function App() {
        renders += 1;
        if (renders > 50) throw new Error("Deferred retries did not settle");
        const value = useDeferredValue(final.promise, initial.promise);
        return createElement("span", null, readPromise(value));
      }
      const app = createElement(App);
      flushSync(() =>
        root.render(
          withBoundary
            ? createElement(Suspense, { fallback: "Loading" }, app)
            : app,
        ),
      );
      if (!earlyPing) await waitForHostTurns();
      initial.resolve("Initial");
      await waitForHostTurns();
      expect(container.textContent).toBe("Initial");
      const suspendedRenders = renders;
      await waitForHostTurns();
      expect(renders).toBe(suspendedRenders);
      final.resolve("Final");
      await waitForHostTurns();
      expect(container.textContent).toBe("Final");
      flushSync(() => root.unmount());
    },
  );

  it("keeps a committed mount placeholder until the final value is ready", async () => {
    const final = deferred<string>();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    function App({ initial }: { initial?: string }) {
      const value = useDeferredValue<string | Promise<string> | undefined>(
        final.promise,
        initial,
      );
      return createElement(
        "span",
        null,
        typeof value === "string" || value === undefined
          ? value
          : readPromise(value),
      );
    }
    flushSync(() => root.render(createElement(App, { initial: "Initial" })));
    expect(container.textContent).toBe("Initial");
    await waitForHostTurns();
    flushSync(() => root.render(createElement(App, { initial: "Changed" })));
    expect(container.textContent).toBe("Initial");
    flushSync(() => root.render(createElement(App)));
    expect(container.textContent).toBe("Initial");
    final.resolve("Final");
    await waitForHostTurns();
    expect(container.textContent).toBe("Final");
    flushSync(() => root.render(createElement(App, { initial: "Late" })));
    expect(container.textContent).toBe("Final");
    flushSync(() => root.unmount());
  });

  it("preserves a ready useDeferredValue placeholder when a ViewTransition-parked retry commits", async () => {
    const gate = deferred<string>();
    const final = deferred<string>();
    let parked = true;
    let resumeParked: (() => void) | null = null;
    let deferredRenders = 0;

    const renderer = createRenderer(host);
    renderer.installCommitCoordinator(
      createViewTransitionCommitCoordinator({
        commit: (_container, _options, prepare, mutate, ready, finished) => {
          prepare();
          mutate();
          ready(true);
          finished();
          return "committed";
        },
        apply() {},
        restore() {},
        suspend(_container, _options, onFinished) {
          if (!parked) return false;
          resumeParked = onFinished;
          return true;
        },
      }),
    );

    function DeferredChild() {
      deferredRenders += 1;
      const value = useDeferredValue<string | Promise<string>>(
        final.promise,
        "Initial",
      );
      return createElement(
        "span",
        null,
        typeof value === "string" ? value : readPromise(value),
      );
    }

    function Primary() {
      const ready = readPromise(gate.promise);
      return createElement(
        "div",
        null,
        createElement("span", null, `${ready}|`),
        createElement(DeferredChild, null),
      );
    }

    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    renderer.flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(Primary, null),
        ),
      ),
    );
    expect(container.textContent).toBe("Loading");

    gate.resolve("ReadySibling");
    await waitForHostTurns();
    expect(resumeParked).not.toBeNull();
    expect(container.textContent).toBe("Loading");

    const rendersWhileParked = deferredRenders;
    await waitForHostTurns();
    expect(deferredRenders).toBe(rendersWhileParked);

    parked = false;
    resumeParked!();
    await waitForHostTurns();
    expect(container.textContent).toBe("ReadySibling|Initial");

    final.resolve("Final");
    await waitForHostTurns();
    expect(container.textContent).toBe("ReadySibling|Final");
    renderer.flushSync(() => root.unmount());
  });

  it("preserves a boundaryless useDeferredValue placeholder parked by a commit coordinator", async () => {
    const initial = deferred<string>();
    const final = deferred<string>();
    let parked = true;
    let resumeParked: (() => void) | null = null;

    const renderer = createRenderer(host);
    renderer.installCommitCoordinator({
      name: "park-deferred-default-test",
      suspend(_root, resume) {
        if (!parked) return false;
        resumeParked = resume;
        return true;
      },
      commit: () => false,
    });

    function App() {
      const value = useDeferredValue(final.promise, initial.promise);
      return createElement("span", null, readPromise(value));
    }

    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    root.render(createElement(App, null));
    await waitForHostTurns();
    expect(container.textContent).toBe("");

    // Resolve initial after suspension so DeferredLane was entangled with DefaultLane.
    initial.resolve("Initial");
    await waitForHostTurns();
    expect(resumeParked).not.toBeNull();
    expect(container.textContent).toBe("");

    parked = false;
    resumeParked!();
    await waitForHostTurns();
    expect(container.textContent).toBe("Initial");

    final.resolve("Final");
    await waitForHostTurns();
    expect(container.textContent).toBe("Final");
    renderer.flushSync(() => root.unmount());
  });

  it("does not retry two suspended updates forever because of a deferred value", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    let renders = 0;
    let setCount!: StateSetter<number>;
    let setPending!: StateSetter<Promise<string> | null>;

    function App() {
      if ((renders += 1) > 100) throw new Error("Rendered forever.");
      const [count, updateCount] = useState(0);
      const [pending, updatePending] = useState<Promise<string> | null>(null);
      setCount = updateCount;
      setPending = updatePending;
      const late = useDeferredValue(count);
      const text = pending === null ? "Ready" : readPromise(pending);
      return createElement("span", null, `${text}:${count}:${late}`);
    }

    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Ready:0:0");

    // Without a Suspense boundary, both wait at the root.
    setCount(1);
    setPending(first.promise);
    await waitForHostTurns();
    flushSync(() => {
      setCount((count) => count + 1);
      setPending(second.promise);
    });
    await waitForHostTurns();
    expect(container.textContent).toBe("Ready:0:0");
    const waiting = renders;
    await waitForHostTurns();
    expect(renders).toBe(waiting);

    second.resolve("Second");
    first.resolve("First");
    await waitForHostTurns();
    expect(container.textContent).toBe("Second:2:2");
    flushSync(() => root.unmount());
  });

  it("does not preserve an unrelated committed Suspense boundary when an urgent update entangles DeferredLane", async () => {
    const initialHeader = deferred<string>();
    const detail2 = deferred<string>();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function DeferredHeader() {
      const value = useDeferredValue<string | Promise<string>>(
        "FinalHeader",
        initialHeader.promise,
      );
      return createElement(
        "span",
        null,
        typeof value === "string" ? value : readPromise(value),
      );
    }

    function Detail({ page }: { page: number }) {
      const text = page === 1 ? "Detail1" : readPromise(detail2.promise);
      return createElement("span", null, `|${text}`);
    }

    function App({ page }: { page: number }) {
      return createElement(
        "div",
        null,
        page === 1
          ? createElement("span", null, "Header1")
          : createElement(DeferredHeader, null),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "|LoadingDetail") },
          createElement(Detail, { page }),
        ),
      );
    }

    flushSync(() => root.render(createElement(App, { page: 1 })));
    expect(container.textContent).toBe("Header1|Detail1");

    root.render(createElement(App, { page: 2 }));
    await waitForHostTurns();
    expect(container.textContent).toBe("FinalHeader|LoadingDetail");

    detail2.resolve("Detail2");
    await waitForHostTurns();
    expect(container.textContent).toBe("FinalHeader|Detail2");
    flushSync(() => root.unmount());
  });

  it.each([false, true])(
    "preserves retry context with a committed boundary: %s",
    async (withBoundary) => {
      const storage = new AsyncLocalStorage<string>();
      const callbacks: Array<() => void> = [];
      const wakeable = {
        // oxlint-disable-next-line unicorn/no-thenable -- exercises synchronous custom thenable notifications
        then(resolve: () => void) {
          callbacks.push(resolve);
        },
      };
      let ready = false;
      const seen: Array<string | undefined> = [];
      const { createRoot, flushSync } = createRenderer(host);
      const container = new TestElement("root");
      const root = createRoot(container);
      function Child() {
        seen.push(storage.getStore());
        if (!ready) throw wakeable;
        return createElement("span", null, storage.getStore());
      }
      const child = createElement(Child);
      storage.run("interaction-A", () =>
        flushSync(() =>
          root.render(
            withBoundary
              ? createElement(Suspense, { fallback: "Loading" }, child)
              : child,
          ),
        ),
      );
      await waitForHostTurns();
      seen.length = 0;
      storage.run("response-B", () => {
        ready = true;
        callbacks.forEach((callback) => callback());
      });
      await waitForHostTurns();
      expect(container.textContent).toBe("interaction-A");
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every((context) => context === "interaction-A")).toBe(true);
      flushSync(() => root.unmount());
    },
  );

  it("does not expose a pending root transition during an urgent child update", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let increment = () => {};
    function App({ label }: { label: string }) {
      const [count, setCount] = useState(0);
      increment = () => setCount((value) => value + 1);
      return createElement("span", null, `${label}:${count}`);
    }
    flushSync(() => root.render(createElement(App, { label: "old" })));
    transition(() => root.render(createElement(App, { label: "new" })));
    flushSync(increment);
    expect(container.textContent).toBe("old:1");
    await waitForHostTurns();
    expect(container.textContent).toBe("new:1");
  });

  it("rebases skipped root renders without replacing a newer synchronous root", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    flushSync(() => root.render(createElement("span", null, "initial")));
    transition(() => root.render(createElement("span", null, "pending")));
    flushSync(() => root.render(createElement("span", null, "latest")));
    expect(container.textContent).toBe("latest");
    await waitForHostTurns();
    expect(container.textContent).toBe("latest");
  });

  it.each(["ordinary", "coordinated", "deferred"] as const)(
    "wraps host mutations before layout policy in a %s commit",
    (mode) => {
      const order: string[] = [];
      const container = new TestElement("root");
      const renderer = createRenderer({
        ...host,
        commitMutation(target, mutate) {
          expect(target).toBe(container);
          order.push("capture");
          try {
            mutate();
          } finally {
            order.push("restore");
          }
          return () => order.push("activate");
        },
        insertBefore(parent, child, before) {
          order.push("insert");
          host.insertBefore(parent, child, before);
        },
      });
      const deferred: { commit?: () => void } = {};
      if (mode !== "ordinary")
        renderer.installCommitCoordinator({
          name: "test",
          commit(context) {
            const commit = () => {
              context.runMutation(() => order.push("after-layout"));
              context.captureFinished();
            };
            if (mode === "deferred") {
              deferred.commit = commit;
              return { interrupt: commit };
            }
            commit();
            return "committed";
          },
        });
      function App() {
        useBeforeLayout(() => {
          order.push("before-layout");
        }, []);
        useBeforePaint(() => {
          order.push("before-paint");
        }, []);
        return createElement("span", null, "Committed");
      }
      const root = renderer.createRoot(container);
      renderer.flushSync(() => root.render(createElement(App, null)));
      if (mode === "deferred") {
        expect(order).toEqual([]);
        expect(container.textContent).toBe("");
        deferred.commit?.();
      }
      expect(order).toEqual([
        "before-layout",
        "before-layout",
        "capture",
        "insert",
        "restore",
        "activate",
        "before-paint",
        "before-paint",
        ...(mode === "ordinary" ? [] : ["after-layout"]),
      ]);
      expect(container.textContent).toBe("Committed");
    },
  );

  it("installs one commit coordinator idempotently", () => {
    const renderer = createRenderer(host);
    const container = new TestElement("root");
    const order: string[] = [];
    const coordinator: ReconcilerCommitCoordinator<TestElement, TestElement> = {
      name: "coordinator",
      commit(context) {
        order.push("coordinate");
        context.runMutation(() => order.push("after-mutation"));
        return "committed";
      },
    };

    const root = renderer.createRoot(container);
    renderer.installCommitCoordinator(coordinator);
    renderer.installCommitCoordinator(coordinator);
    renderer.flushSync(() =>
      root.render(createElement("span", null, "Coordinated")),
    );

    expect(container.textContent).toBe("Coordinated");
    expect(order).toEqual(["coordinate", "after-mutation"]);
    expect(() =>
      renderer.installCommitCoordinator({
        name: "other-coordinator",
        commit: () => false,
      }),
    ).toThrow(/already owned by "coordinator"/);
  });

  it("warns when an installed coordinator lacks View Transition support", () => {
    const renderer = createRenderer(host);
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});
    renderer.installCommitCoordinator({
      name: "unrelated-coordinator",
      commit: () => false,
    });

    const root = renderer.createRoot(new TestElement("root"));
    renderer.flushSync(() =>
      root.render(
        createElement(
          ViewTransition,
          { name: "card" },
          createElement("span", null, "Unanimated"),
        ),
      ),
    );

    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining("does not provide View Transition support"),
    );
  });

  it("recognizes View Transition support declared by a coordinator", () => {
    const renderer = createRenderer(host);
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});
    renderer.installCommitCoordinator({
      name: "view-transition-coordinator",
      viewTransitions: true,
      commit: () => false,
    });

    const root = renderer.createRoot(new TestElement("root"));
    renderer.flushSync(() =>
      root.render(
        createElement(
          ViewTransition,
          { name: "card" },
          createElement("span", null, "Unanimated"),
        ),
      ),
    );

    expect(warning).not.toHaveBeenCalled();
  });

  it.each(["before-ready", "during-restore", "during-callback"] as const)(
    "ends the View Transition callback lifetime when finished %s",
    async (timing) => {
      const renderer = createRenderer(host);
      const container = new TestElement("root");
      const signals: AbortSignal[] = [];
      const aborted = vi.fn();
      let finishTransition: (() => void) | undefined;
      const restore = vi.fn(() => {
        if (timing === "during-restore") finishTransition?.();
      });
      renderer.installCommitCoordinator(
        createViewTransitionCommitCoordinator<TestElement, TestElement>({
          apply() {},
          restore,
          commit(_container, _options, prepare, mutate, ready, finished) {
            finishTransition = finished;
            prepare();
            mutate();
            if (timing === "before-ready") finished();
            ready(true);
            ready(true);
            finished();
            finished();
            return "committed";
          },
        }),
      );
      const root = renderer.createRoot(container);
      try {
        transition(() =>
          root.render(
            createElement(
              ViewTransition,
              {
                name: "card",
                onTransition(_event, signal) {
                  signals.push(signal);
                  expect(signal.aborted).toBe(false);
                  signal.addEventListener("abort", aborted);
                  if (timing === "during-callback") finishTransition?.();
                },
              },
              createElement("span", null, "Animated"),
            ),
          ),
        );
        await waitForHostTurns();
        expect(container.textContent).toBe("Animated");
        expect(restore).toHaveBeenCalledOnce();
        if (timing === "during-callback") {
          expect(signals).toHaveLength(1);
          expect(signals[0].aborted).toBe(true);
          expect(aborted).toHaveBeenCalledOnce();
        } else {
          expect(signals).toHaveLength(0);
          expect(aborted).not.toHaveBeenCalled();
        }
      } finally {
        root.unmount();
      }
    },
  );

  it("lets a commit coordinator finish a deferred transaction", () => {
    const renderer = createRenderer(host);
    const container = new TestElement("root");
    const deferred: { commit: (() => void) | null } = { commit: null };

    renderer.installCommitCoordinator({
      name: "deferred-coordinator",
      commit(context) {
        deferred.commit = () => {
          context.runMutation(() => undefined);
          context.captureFinished();
        };
        return {
          interrupt() {
            context.runMutation(() => undefined);
            context.captureFinished();
          },
        };
      },
    });

    const root = renderer.createRoot(container);
    renderer.flushSync(() =>
      root.render(createElement("span", null, "Deferred")),
    );
    expect(container.textContent).toBe("");

    deferred.commit?.();
    expect(container.textContent).toBe("Deferred");
  });

  it.each(["before", "after"])(
    "retries a suspended tree when its promise resolves %s a deferred commit",
    async (timing) => {
      const renderer = createRenderer(host);
      const container = new TestElement("root");
      const pending = deferred<string>();
      const capture: { finish: (() => void) | null } = { finish: null };
      let deferNext = true;
      renderer.installCommitCoordinator({
        name: "suspense-deferred-commit",
        commit(context) {
          if (!deferNext) return false;
          deferNext = false;
          capture.finish = () => {
            context.runMutation(() => undefined);
            context.captureFinished();
          };
          return {
            interrupt() {
              context.runMutation(() => undefined);
              context.captureFinished();
            },
          };
        },
      });
      function Content() {
        return createElement("span", null, readPromise(pending.promise));
      }
      const root = renderer.createRoot(container);
      root.render(
        createElement(
          Suspense,
          { fallback: "Loading" },
          createElement(Content),
        ),
      );
      await waitForHostTurns();
      expect(container.textContent).toBe("");
      if (timing === "before") {
        pending.resolve("Ready");
        await waitForHostTurns();
        expect(container.textContent).toBe("");
      }
      capture.finish?.();
      expect(container.textContent).toBe("Loading");
      if (timing === "after") pending.resolve("Ready");
      await waitForHostTurns();
      expect(container.textContent).toBe("Ready");
      renderer.flushSync(() => root.unmount());
    },
  );

  it("revalidates deferred snapshots and ignores a previous capture's late release", () => {
    const renderer = createRenderer(host);
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    const captures: ReconcilerCommitContext<TestElement>[] = [];
    const after = vi.fn();
    let value = "old";
    function Reader() {
      return useSyncExternalStore(
        () => () => undefined,
        () => value,
      );
    }
    renderer.installCommitCoordinator({
      name: "deferred",
      commit(context) {
        captures.push(context);
        return {
          interrupt() {
            throw new Error("unexpected interruption");
          },
        };
      },
    });
    renderer.flushSync(() => root.render(createElement(Reader)));
    value = "new";
    const [first] = captures;
    expect(first.runMutation(after)).toEqual({ kind: "stale" });
    expect(after).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
    first.captureFinished();
    const second = captures[1];
    first.captureFinished();
    expect(() => first.runMutation(after)).toThrow("only once");
    expect(second.runMutation(after)).toEqual({
      kind: "committed",
      value: undefined,
    });
    second.captureFinished();
    expect(after).toHaveBeenCalledOnce();
    expect(container.textContent).toBe("new");
  });

  it("bounds repeated stale deferred captures from external store changes", async () => {
    const renderer = createRenderer(host);
    const errors: unknown[] = [];
    const results: string[] = [];
    let version = 0;
    let renders = 0;
    renderer.installCommitCoordinator({
      name: "deferred-stale-loop",
      commit(context) {
        let settled = false;
        queueMicrotask(() => {
          if (settled) return;
          settled = true;
          results.push(context.runMutation(() => undefined).kind);
          context.captureFinished();
        });
        return {
          interrupt() {
            if (settled) return;
            settled = true;
            results.push(context.runMutation(() => undefined).kind);
            context.captureFinished();
          },
        };
      },
    });
    function Loop() {
      renders += 1;
      const value = useSyncExternalStore(
        () => () => undefined,
        () => version,
      );
      if (++version > 200) throw new Error("runaway");
      return createElement("span", null, String(value));
    }
    const container = new TestElement("root");
    const root = renderer.createRoot(container, {
      onUncaughtError: (error) => errors.push(error),
    });
    renderer.flushSync(() => root.render(createElement(Loop)));
    await waitForHostTurns(60);
    expect(errors).toEqual([new Error("Maximum update depth exceeded.")]);
    expect(results.at(-1)).toBe("failed");
    expect(renders).toBeLessThan(120);
    renderer.flushSync(() => root.unmount());
  });

  it("bounds repeated stale ViewTransition captures from external store changes", async () => {
    const renderer = createRenderer(host);
    const errors: unknown[] = [];
    let canceled = 0;
    let version = 0;
    let renders = 0;
    let setShow!: (next: boolean) => void;
    renderer.installCommitCoordinator(
      createViewTransitionCommitCoordinator({
        commit(_container, _options, prepare, mutate, ready, finished) {
          prepare();
          let settled = false;
          queueMicrotask(() => {
            if (settled) return;
            settled = true;
            const res = mutate();
            if (res.cancelTransition) canceled += 1;
            ready(!res.cancelTransition);
            finished();
          });
          return {
            interrupt() {
              if (settled) return;
              settled = true;
              const res = mutate();
              if (res.cancelTransition) canceled += 1;
              ready(false);
              finished();
            },
          };
        },
        apply() {},
        restore() {},
      }),
    );
    function Loop() {
      renders += 1;
      const value = useSyncExternalStore(
        () => () => undefined,
        () => version,
      );
      if (++version > 200) throw new Error("runaway");
      return createElement("span", null, String(value));
    }
    function App() {
      const [show, set] = useState(false);
      setShow = set;
      return createElement(
        ViewTransition,
        null,
        show ? createElement(Loop) : createElement("span", null, "idle"),
      );
    }
    const container = new TestElement("root");
    const root = renderer.createRoot(container, {
      onUncaughtError: (error) => errors.push(error),
    });
    renderer.flushSync(() => root.render(createElement(App)));
    transition(() => setShow(true));
    await waitForHostTurns(60);
    expect(errors).toEqual([new Error("Maximum update depth exceeded.")]);
    expect(canceled).toBeGreaterThan(0);
    expect(renders).toBeLessThan(120);
    renderer.flushSync(() => root.unmount());
  });

  it("keeps a failed mutation terminal and releases its capture", () => {
    const failure = new Error("failed mutation");
    const report = vi.fn();
    const renderer = createRenderer({
      ...host,
      insertBefore() {
        throw failure;
      },
    });
    const root = renderer.createRoot(new TestElement("root"), {
      onUncaughtError: report,
    });
    let deferred!: ReconcilerCommitContext<TestElement>;
    renderer.installCommitCoordinator({
      name: "deferred",
      commit(context) {
        deferred = context;
        return { interrupt() {} };
      },
    });
    renderer.flushSync(() => root.render("test"));
    const after = vi.fn();
    expect(deferred.runMutation(after)).toEqual({ kind: "failed" });
    expect(after).not.toHaveBeenCalled();
    expect(report.mock.calls[0][0]).toBe(failure);
    deferred.captureFinished();
    expect(() => deferred.runMutation(after)).toThrow("only once");
  });

  it("a callback abandoned by its coordinator cannot publish a reused journal", () => {
    const renderer = createRenderer(host);
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    let abandoned: ReconcilerCommitContext<TestElement> | undefined;
    renderer.installCommitCoordinator({
      name: "abandoned",
      commit(context) {
        if (abandoned) return false;
        abandoned = context;
        throw new Error("abandon");
      },
    });
    expect(() => renderer.flushSync(() => root.render("old"))).toThrow(
      "abandon",
    );
    renderer.flushSync(() => root.render("new"));
    const after = vi.fn();
    expect(abandoned!.runMutation(after)).toEqual({ kind: "stale" });
    abandoned!.captureFinished();
    expect(after).not.toHaveBeenCalled();
    expect(container.textContent).toBe("new");
  });

  it("rejects capture completion before the mutation transaction", () => {
    const renderer = createRenderer(host);
    const root = renderer.createRoot(new TestElement("root"));

    renderer.installCommitCoordinator({
      name: "broken-coordinator",
      commit(context) {
        context.captureFinished();
        return {
          interrupt() {
            context.runMutation(() => undefined);
            context.captureFinished();
          },
        };
      },
    });

    expect(() =>
      renderer.flushSync(() =>
        root.render(createElement("span", null, "Never committed")),
      ),
    ).toThrow(/before running the mutation transaction/);
  });

  it("returns the flushSync callback result", () => {
    const { flushSync } = createRenderer(host);

    expect(flushSync(() => "result")).toBe("result");
  });

  it("does not require a process global to render", () => {
    vi.stubGlobal("process", undefined);

    try {
      const { createRoot, flushSync } = createRenderer(host);
      const container = new TestElement("root");
      const root = createRoot(container);

      flushSync(() => root.render(createElement("span", null, "Hello")));

      expect(container.textContent).toBe("Hello");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("flushes sync updates before rethrowing a flushSync callback error", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setCount: ((count: number) => void) | undefined;

    function Counter() {
      const [count, nextCount] = useState(0);
      setCount = nextCount;
      return createElement("span", null, `Count ${count}`);
    }

    flushSync(() => root.render(createElement(Counter, null)));
    expect(container.textContent).toBe("Count 0");

    expect(() =>
      flushSync(() => {
        setCount?.(1);
        throw new Error("boom");
      }),
    ).toThrow("boom");

    expect(container.textContent).toBe("Count 1");
  });

  it("rejects flushSync calls during render with a clear error", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Broken() {
      flushSync(() => undefined);
      return createElement("span", null, "unreachable");
    }

    expect(() =>
      flushSync(() => root.render(createElement(Broken, null))),
    ).toThrow("flushSync cannot be called while rendering a component.");
  });

  it("does not flush suspended root work at NoLanes", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const pending = deferred<string>();
    let renders = 0;

    function SuspendedRoot() {
      renders += 1;
      return createElement("span", null, readPromise(pending.promise));
    }

    flushSync(() => root.render(createElement(SuspendedRoot, null)));
    expect(renders).toBe(1);

    flushSync(() => undefined);
    expect(renders).toBe(1);

    pending.resolve("Ready");
    await waitForHostTurns();

    expect(container.textContent).toBe("Ready");
  });

  it("keeps kept siblings' hooks live when a keyed sibling is deleted", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    const events: string[] = [];
    function Item({ id }: { id: string }) {
      useReactive(
        (signal) => {
          events.push(`run:${id}`);
          signal.addEventListener("abort", () => events.push(`abort:${id}`));
        },
        [id],
      );
      return createElement("span", null, id);
    }

    const list = (ids: string[]) =>
      createElement(
        "ul",
        null,
        ids.map((id) => createElement(Item, { key: id, id })),
      );

    flushSync(() => root.render(list(["a", "b", "c"])));
    await waitForHostTurns();
    // Dev strict rendering re-runs each effect once; only deletion behavior
    // is under test here.
    events.length = 0;

    // Deleting the head goes through the keyed-map path, where the deletion
    // entry's old-generation sibling pointers still reference kept fibers
    // whose hook state is shared with the new generation. Teardown must stay
    // inside the deleted subtree.
    flushSync(() => root.render(list(["b", "c"])));
    await waitForHostTurns();

    expect(container.textContent).toBe("bc");
    expect(events).toEqual(["abort:a"]);
  });

  it("commits Suspense fallback and retries the boundary", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let resolve: (value: string) => void = () => undefined;
    const promise = new Promise<string>((done) => {
      resolve = done;
    });

    function Message() {
      return createElement("span", null, readPromise(promise));
    }

    function App() {
      return createElement(
        "main",
        null,
        createElement("span", null, "Header"),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(Message, null),
        ),
        createElement("span", null, "Footer"),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("HeaderLoadingFooter");

    resolve("Loaded");
    await waitForHostTurns();

    expect(container.textContent).toBe("HeaderLoadedFooter");
  });

  it("renders promise-valued children as distinct child slots", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const pending = deferred<string>();

    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement("main", null, "before", pending.promise, "after"),
        ),
      ),
    );
    expect(container.textContent).toBe("Loading");

    pending.resolve("middle");
    await waitForHostTurns();

    expect(container.textContent).toBe("beforemiddleafter");
    const main = container.childNodes[0] as TestElement;
    expect(main.childNodes.map((child) => child.textContent)).toEqual([
      "before",
      "middle",
      "after",
    ]);
  });

  it("gives element brands precedence over incidental then methods", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function thenableElement(value: string) {
      const element = createElement("span", null, value);
      // oxlint-disable-next-line unicorn/no-thenable -- verifies brand precedence over structural thenables
      Reflect.defineProperty(element, "then", { value: () => undefined });
      return element;
    }

    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: "Loading" },
          thenableElement("first"),
        ),
      ),
    );

    expect(container.textContent).toBe("first");
    const instance = container.childNodes[0];

    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: "Loading" },
          thenableElement("second"),
        ),
      ),
    );

    expect(container.textContent).toBe("second");
    expect(container.childNodes[0]).toBe(instance);
  });

  it("reuses a memoized promise child across client Suspense retries", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const pending = deferred<string>();

    function App() {
      const child = useMemo(
        () =>
          pending.promise.then((value) => createElement("span", null, value)),
        [pending.promise],
      );
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "Loading") },
        child,
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Loading");

    pending.resolve("Ready");
    await waitForHostTurns();

    expect(container.textContent).toBe("Ready");
  });

  it("reports ancestor host completion failures to the root outside descendant boundaries", () => {
    const error = new Error("section failed");
    const fallback = vi.fn(() => "Caught");
    const uncaught = vi.fn();
    const { createRoot, flushSync } = createRenderer({
      ...host,
      finalizeInitialInstance(instance) {
        if (instance.type === "section") throw error;
      },
    });
    const root = createRoot(new TestElement("root"), {
      onUncaughtError: uncaught,
    });
    const tree = createElement(
      "section",
      null,
      createElement(
        ErrorBoundary,
        { fallback },
        createElement("i", null, "leaf"),
      ),
    );

    expect(() => flushSync(() => root.render(tree))).toThrow(error);
    expect(uncaught).toHaveBeenCalledWith(error, expect.anything());
    expect(fallback).not.toHaveBeenCalled();
  });

  it("routes rejected promise children to the nearest ErrorBoundary", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<string>((_resolve, fail) => {
      reject = fail;
    });

    flushSync(() =>
      root.render(
        createElement(
          ErrorBoundary,
          {
            fallback: (error) =>
              createElement(
                "span",
                null,
                `Caught: ${(error as Error).message}`,
              ),
          },
          createElement(
            Suspense,
            { fallback: createElement("span", null, "Loading") },
            promise,
          ),
        ),
      ),
    );
    expect(container.textContent).toBe("Loading");

    reject(new Error("failed"));
    await waitForHostTurns();

    expect(container.textContent).toBe("Caught: failed");
  });

  it("retries a suspended boundary reused in place across a parent bailout", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const { promise, resolve } = deferred<string>();

    function Message() {
      return createElement("span", null, readPromise(promise));
    }

    function Section() {
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "Loading") },
        createElement(Message, null),
      );
    }

    // A stable element identity makes Section bail out on the next render,
    // reusing the suspended boundary in place: the boundary's return chain
    // then ends at the previous root generation while the committed tree
    // still contains it, and its ping must not be dropped.
    const section = createElement(Section, null);

    function App({ tick }: { tick: number }) {
      return createElement(
        "main",
        null,
        createElement("span", null, `tick ${tick}`),
        section,
      );
    }

    flushSync(() => root.render(createElement(App, { tick: 0 })));
    expect(container.textContent).toBe("tick 0Loading");

    // One commit while suspended flips root.current away from the generation
    // the boundary's return pointers lead to.
    flushSync(() => root.render(createElement(App, { tick: 1 })));
    expect(container.textContent).toBe("tick 1Loading");

    resolve("Loaded");
    await waitForHostTurns();

    expect(container.textContent).toBe("tick 1Loaded");
  });

  it("no-ops retries and updates that land after their boundary is deleted", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const { promise, resolve } = deferred<string>();
    let setOutside: (value: number) => void = () => undefined;

    function Message() {
      return createElement("span", null, readPromise(promise));
    }

    function App({ showBoundary }: { showBoundary: boolean }) {
      const [outside, setState] = useState(0);
      setOutside = setState;
      return createElement(
        "main",
        null,
        createElement("span", null, `outside ${outside}`),
        showBoundary
          ? createElement(
              Suspense,
              { fallback: createElement("span", null, "Loading") },
              createElement(Message, null),
            )
          : null,
      );
    }

    flushSync(() => root.render(createElement(App, { showBoundary: true })));
    expect(container.textContent).toBe("outside 0Loading");

    // Delete the suspended boundary while its thenable is still pending;
    // deletion teardown severs the boundary's root path.
    flushSync(() => root.render(createElement(App, { showBoundary: false })));
    expect(container.textContent).toBe("outside 0");

    // The late resolution must neither crash nor resurrect the boundary.
    resolve("Loaded");
    await waitForHostTurns();
    expect(container.textContent).toBe("outside 0");

    // The root itself must stay fully schedulable afterwards.
    flushSync(() => setOutside(1));
    expect(container.textContent).toBe("outside 1");
  });

  it("releases updates consumed by a suspended mount when its retry commits", async () => {
    const renderer = createRenderer(host);
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    const pending = deferred<string>();
    let finished: object | undefined;
    renderer.installCommitCoordinator({
      name: "inspect retry queue",
      commit({ finishedWork }) {
        finished = finishedWork;
        return false;
      },
    });

    let increment!: () => void;
    const renders: number[] = [];
    function Counter() {
      const [count, setCount] = useState(0);
      increment = () => setCount((value) => value + 1);
      renders.push(count);
      return readPromise(pending.promise) + count;
    }

    renderer.flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: "Loading" },
          createElement(Counter),
        ),
      ),
    );
    renderer.flushSync(increment);
    expect(renders.at(-1)).toBe(1);
    expect(container.textContent).toBe("Loading");

    pending.resolve("Count ");
    await waitForHostTurns();
    expect(container.textContent).toBe("Count 1");
    // Root → Suspense → primary Activity → Counter. A stale pending prefix
    // retains the updater even though readThrough prevents double application.
    expect(finished).toHaveProperty(
      "child.child.child.memoizedState.0.queue.pending",
      null,
    );
  });

  it("retries a boundary that suspends again during a retry render", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let resolveFirst: (value: string) => void = () => undefined;
    let resolveSecond: (value: string) => void = () => undefined;
    const first = new Promise<string>((done) => {
      resolveFirst = done;
    });
    const second = new Promise<string>((done) => {
      resolveSecond = done;
    });

    function Message() {
      const start = readPromise(first);
      const rest = readPromise(second);
      return createElement("span", null, `${start}${rest}`);
    }

    function App() {
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "Loading") },
        createElement(Message, null),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Loading");

    resolveFirst("Hello ");
    await waitForHostTurns();
    expect(container.textContent).toBe("Loading");

    resolveSecond("World");
    await waitForHostTurns();
    expect(container.textContent).toBe("Hello World");
  });

  it.each(["portal", "singleton", "hoisted", "assets"] as const)(
    "only releases acquired %s ownership after an initial Suspense retry",
    async (kind) => {
      for (const keep of [false, true]) {
        const ownership: string[] = [];
        const target = new TestElement("target");
        const acquire = () => {
          ownership.push("acquire");
        };
        const release = () => {
          ownership.push("release");
        };
        const { createRoot, flushSync } = createRenderer({
          ...host,
          preparePortalContainer: acquire,
          removePortalContainer: release,
          resolveSingletonInstance: (type) =>
            type === "singleton" ? target : null,
          acquireSingletonInstance: acquire,
          releaseSingletonInstance: release,
          resolveHoistedInstance: (type) =>
            type === "hoisted" ? target : null,
          commitHoistedInstance: acquire,
          removeHoistedInstance: release,
          updateHoistedInstance: () => target,
          commitAssetResources(previous, next) {
            if (previous === null) acquire();
            if (next === null) release();
          },
        });
        const gates = [deferred<void>(), deferred<void>()];
        const resource = dataResource<[], boolean>({ key: () => ["show"] });
        const store = createDataStore({
          initialData: [{ key: ["show"], value: true }],
        });
        const container = new TestElement("root");
        const errors: unknown[] = [];
        const root = createRoot(container, {
          dataStore: store,
          onUncaughtError: (error) => errors.push(error),
        });
        function Reader() {
          if (!readData(resource)) return null;
          const content = createElement("span", null, "content");
          if (kind === "portal") return createPortalNode(content, target);
          if (kind === "assets") return assets(title("title"), content);
          return createElement(kind, null, content);
        }
        function Pending() {
          for (const gate of gates) readPromise(gate.promise);
          return "ready";
        }
        try {
          flushSync(() =>
            root.render(
              createElement(
                Suspense,
                { fallback: "waiting" },
                createElement(Reader),
                createElement(Pending),
              ),
            ),
          );
          expect(ownership).toEqual([]);
          gates[0].resolve();
          await waitForHostTurns();
          expect(container.textContent).toBe("waiting");
          expect(ownership).toEqual([]);
          store.hydrate([{ key: ["show"], value: keep }]);
          gates[1].resolve();
          await waitForHostTurns();
          expect(errors, `${kind}: keep=${keep}`).toEqual([]);
          expect(ownership).toEqual(keep ? ["acquire"] : []);
          flushSync(() => root.unmount());
          expect(ownership).toEqual(keep ? ["acquire", "release"] : []);
        } finally {
          flushSync(() => root.unmount());
        }
      }
    },
  );

  it("keeps tag-specific boundary state isolated across alternates", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let fail = false;
    let resolve: (value: string) => void = () => undefined;
    const message = new Promise<string>((done) => {
      resolve = done;
    });

    function Content() {
      if (fail) throw new Error("failed");
      return createElement("span", null, readPromise(message));
    }

    function App({ mode }: { mode: "hidden" | "visible" }) {
      return createElement(
        Activity,
        { mode },
        createElement(
          ErrorBoundary,
          { fallback: createElement("span", null, "Crashed") },
          createElement(
            Suspense,
            { fallback: createElement("span", null, "Loading") },
            createElement(Content, null),
          ),
        ),
      );
    }

    flushSync(() => root.render(createElement(App, { mode: "visible" })));
    expect(container.textContent).toBe("Loading");

    resolve("Loaded");
    await waitForHostTurns();
    expect(container.textContent).toBe("Loaded");

    flushSync(() => root.render(createElement(App, { mode: "hidden" })));
    expect(container.textContent).toBe("");

    fail = true;
    flushSync(() => root.render(createElement(App, { mode: "visible" })));
    expect(container.textContent).toBe("Crashed");

    flushSync(() => root.render(createElement(App, { mode: "hidden" })));
    flushSync(() => root.render(createElement(App, { mode: "visible" })));
    expect(container.textContent).toBe("Crashed");
  });

  it("publishes committed fiber snapshots to the Fig DevTools hook", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Counter({ label }: { label: string }) {
      const [count] = useState(3);
      const text = useMemo(() => `${label}${count}`, [label, count]);
      return createElement("span", { id: "count" }, text);
    }

    flushSync(() => root.render(createElement(Counter, { label: "Count " })));

    const firstSnapshot = commits.at(-1);
    expect(firstSnapshot?.rendererId).toBe(7);
    expect(firstSnapshot?.tree.name).toBe("Root");

    const counter = firstSnapshot?.tree.children[0];
    expect(counter?.name).toBe("Counter");
    expect(counter?.kind).toBe("function");
    expect(counter?.hooks).toMatchObject([
      { id: 1, kind: "state", state: 3 },
      { id: 2, kind: "memo", state: "Count 3", deps: ["Count ", 3] },
    ]);

    const span = counter?.children[0];
    expect(span?.name).toBe("span");
    expect(span?.host).toEqual({
      kind: "element",
      tagName: "span",
      attributes: {},
    });
    expect((container.childNodes[0] as TestElement).attributeReads).toBe(0);
    expect(span?.props).toEqual({ id: "count" });
    expect(span?.children.map((child) => child.props.nodeValue)).toEqual([
      "Count 3",
    ]);
    expect(span?.children[0]?.host).toEqual({
      kind: "text",
      text: "Count 3",
    });

    const counterId = counter?.id;
    flushSync(() => root.render(createElement(Counter, { label: "Again " })));

    expect(commits.at(-1)?.tree.children[0]?.id).toBe(counterId);
  });

  it("reports effect hook active state accurately across Activity hide and reveal in DevTools snapshots", async () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setMode!: (mode: "visible" | "hidden") => void;
    let setTick!: (next: number) => void;

    function EffectChild() {
      useBeforeLayout(() => undefined, []);
      useBeforePaint(() => undefined, []);
      useReactive(() => undefined, []);
      return createElement("span", null, "Child");
    }

    function App() {
      const [mode, setM] = useState<"visible" | "hidden">("visible");
      const [tick, setT] = useState(0);
      setMode = setM;
      setTick = setT;
      return createElement(
        "div",
        { "data-tick": tick },
        createElement(Activity, { mode }, createElement(EffectChild, null)),
      );
    }

    const effectStates = () => {
      const activity =
        commits.at(-1)?.tree.children[0]?.children[0]?.children[0];
      const child = activity?.children[0];
      return child?.hooks.map((hook) => ({
        phase: hook.phase,
        active: hook.active,
      }));
    };

    flushSync(() => root.render(createElement(App, null)));
    // Before reactive effects flush, only commit-phase effects are active.
    expect(effectStates()).toEqual([
      { phase: "before-layout", active: true },
      { phase: "before-paint", active: true },
      { phase: "reactive", active: false },
    ]);

    // After reactive effects run, a subsequent commit snapshot shows all three active.
    await waitForHostTurns();
    flushSync(() => setTick(1));
    expect(effectStates()).toEqual([
      { phase: "before-layout", active: true },
      { phase: "before-paint", active: true },
      { phase: "reactive", active: true },
    ]);

    // Hiding the Activity aborts all three effects; snapshot reports all inactive.
    flushSync(() => setMode("hidden"));
    expect(effectStates()).toEqual([
      { phase: "before-layout", active: false },
      { phase: "before-paint", active: false },
      { phase: "reactive", active: false },
    ]);

    // Revealing re-arms all three effects; after reactive flush all three are active.
    flushSync(() => setMode("visible"));
    await waitForHostTurns();
    flushSync(() => setTick(2));
    expect(effectStates()).toEqual([
      { phase: "before-layout", active: true },
      { phase: "before-paint", active: true },
      { phase: "reactive", active: true },
    ]);
  });

  it("can disable DevTools publishing for a root", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container, { devtools: false });

    flushSync(() => root.render(createElement("span", null, "Hidden")));

    expect(container.textContent).toBe("Hidden");
    expect(commits).toEqual([]);
  });

  it("maps host instances to DevTools fiber ids for element inspection", () => {
    const inspections = collectDevtoolsInspections();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() => root.render(createElement("button", null, "Inspect")));

    const button = container.childNodes[0];
    const inspected = inspections.at(-1)?.inspectElement(button);

    expect(inspected?.rootId).toBeGreaterThan(0);
    expect(inspected?.fiberId).toBeGreaterThan(0);
  });

  it("publishes Suspense fibers to DevTools snapshots", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement("span", null, "Ready"),
        ),
      ),
    );

    const suspense = commits.at(-1)?.tree.children[0];
    expect(suspense).toMatchObject({
      kind: "suspense",
      name: "Suspense",
    });
    expect(suspense?.children[0]?.name).toBe("span");
  });

  it("flattens promise slots out of DevTools snapshots", async () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const pending = deferred<ReturnType<typeof createElement>>();

    flushSync(() =>
      root.render(
        createElement(Suspense, { fallback: "Loading" }, pending.promise),
      ),
    );
    pending.resolve(createElement("span", null, "Ready"));
    await waitForHostTurns();

    const suspense = commits.at(-1)?.tree.children[0];
    expect(suspense?.children[0]?.name).toBe("span");
    expect(JSON.stringify(suspense)).not.toContain("Promise");
  });

  it("publishes data resource entries to DevTools snapshots", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const messageResource = dataResource({
      key: (id: string) => ["devtools-message", id],
      load: () => "Loaded",
    });

    function Message() {
      return createElement("span", null, readData(messageResource, "one"));
    }

    // Hoisted so App re-renders hand Message the same element and it bails
    // out without re-reading.
    const message = createElement(Message, null);
    let bump = () => undefined;

    function App() {
      const [count, setCount] = useState(0);
      bump = () => {
        setCount((value) => value + 1);
      };
      return createElement(
        "main",
        null,
        createElement("span", null, `count ${count}`),
        message,
      );
    }

    flushSync(() => root.render(createElement(App, null)));

    expect(commits.at(-1)?.dataResources).toMatchObject([
      {
        canonicalKey: '["devtools-message","one"]',
        hasValue: true,
        key: ["devtools-message", "one"],
        pending: false,
        stale: false,
        status: "fulfilled",
        subscriberCount: 1,
        value: "Loaded",
      },
    ]);
    expect(commits.at(-1)?.tree.dataResourceCanonicalKeys).toEqual([]);
    const findByName = (
      fiber: FigDevtoolsFiberSnapshot,
      name: string,
    ): FigDevtoolsFiberSnapshot | undefined => {
      if (fiber.name === name) return fiber;
      for (const child of fiber.children) {
        const found = findByName(child, name);
        if (found !== undefined) return found;
      }
      return undefined;
    };
    const messageFiber = (snapshot: FigDevtoolsRootSnapshot | undefined) =>
      snapshot === undefined ? undefined : findByName(snapshot.tree, "Message");
    expect(messageFiber(commits.at(-1))).toMatchObject({
      dataResourceCanonicalKeys: ['["devtools-message","one"]'],
    });

    // An unrelated parent update clones Message but bails out of rendering
    // it, so commitDataDependencies never moves the keys to the new
    // generation — the snapshot must still report them.
    flushSync(() => bump());
    expect(messageFiber(commits.at(-1))).toMatchObject({
      dataResourceCanonicalKeys: ['["devtools-message","one"]'],
    });
  });

  it("publishes resource wrappers as transparent fibers", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() =>
      root.render(
        assets(stylesheet("/app.css"), createElement("span", null, "Ready")),
      ),
    );

    const wrapper = commits.at(-1)?.tree.children[0];
    expect(wrapper).toMatchObject({
      kind: "assets",
      name: "Assets",
    });
    expect(wrapper?.children[0]?.name).toBe("span");
    expect(container.textContent).toBe("Ready");
  });

  it("commits declarative asset ownership through the host lifecycle", () => {
    const changes: Array<readonly [unknown, unknown]> = [];
    const owners: object[] = [];
    const { createRoot, flushSync } = createRenderer({
      ...host,
      commitAssetResources(previous, next, owner) {
        changes.push([previous, next]);
        owners.push(owner);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);
    const first = title("One");
    const second = title("Two");

    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          assets(first, createElement("span", null, "Ready")),
        ),
      ),
    );
    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          assets(second, createElement("span", null, "Ready")),
        ),
      ),
    );
    flushSync(() => root.render(null));

    expect(changes).toEqual([
      [null, first],
      [first, second],
      [second, null],
    ]);
    expect(owners[1]).toBe(owners[0]);
    expect(owners[2]).toBe(owners[0]);
  });

  it("releases portals before nested asset owners under an adopted host subtree", () => {
    const order: string[] = [];
    const target = new TestElement("target");
    const renderer = createRenderer({
      ...host,
      resolveHoistedInstance: (type) =>
        type === "meta" ? new TestElement(type) : null,
      updateHoistedInstance: (instance) => instance,
      commitHoistedInstance() {},
      removeHoistedInstance: () => {
        order.push("hoisted");
      },
      commitAssetResources(_previous, next) {
        if (next === null) order.push("assets");
      },
      removePortalContainer: () => {
        order.push("portal");
      },
    });
    const root = renderer.createRoot(new TestElement("root"));
    const nested = createElement(
      "section",
      null,
      assets(title("one")),
      createElement("meta"),
      createPortalNode("portal", target),
    );
    for (const id of ["a", "b"]) {
      renderer.flushSync(() =>
        root.render(createElement("main", { id }, nested)),
      );
    }
    expect(target.textContent).toBe("portal");
    root.unmount();
    expect(target.textContent).toBe("");
    expect(order).toEqual(["portal", "assets", "hoisted"]);
  });

  it("gives sibling asset owners distinct stable identities", () => {
    const acquisitions: object[] = [];
    const releases: object[] = [];
    const { createRoot, flushSync } = createRenderer({
      ...host,
      commitAssetResources(previous, next, owner) {
        if (previous === null) acquisitions.push(owner);
        if (next === null) releases.push(owner);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() =>
      root.render(
        createElement("main", null, assets(title("One")), assets(title("Two"))),
      ),
    );
    flushSync(() => root.render(null));

    expect(acquisitions).toHaveLength(2);
    expect(acquisitions[1]).not.toBe(acquisitions[0]);
    expect(new Set(releases)).toEqual(new Set(acquisitions));
  });

  it("does not acquire assets from a discarded suspended render", async () => {
    const changes: Array<readonly [unknown, unknown]> = [];
    const { createRoot, flushSync } = createRenderer({
      ...host,
      commitAssetResources(previous, next) {
        changes.push([previous, next]);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);
    let resolve!: (value: string | PromiseLike<string>) => void;
    const pending = new Promise<string>((complete) => {
      resolve = complete;
    });

    function Reader() {
      return readPromise(pending);
    }

    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: "Loading" },
          assets(title("Pending"), createElement(Reader, null)),
        ),
      ),
    );
    flushSync(() => root.render(null));
    resolve("Ready");
    await waitForHostTurns();

    expect(changes).toEqual([]);
  });

  it("preserves child state when keyed resource metadata changes", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let increment = () => undefined;

    function Counter() {
      const [count, setCount] = useState(0);
      increment = () => {
        setCount((value) => value + 1);
      };
      return createElement("span", null, `Count ${count}`);
    }

    flushSync(() =>
      root.render(
        createElement(
          Assets,
          { key: "document", assets: title("One") },
          createElement(Counter, null),
        ),
      ),
    );
    flushSync(() => increment());

    flushSync(() =>
      root.render(
        createElement(
          Assets,
          {
            key: "document",
            assets: [
              title("Two"),
              meta({ name: "description", content: "Two" }),
            ],
          },
          createElement(Counter, null),
        ),
      ),
    );

    expect(container.textContent).toBe("Count 1");
  });

  it("publishes captured error boundary state to DevTools", () => {
    const commits = collectDevtoolsCommits();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Broken(): never {
      throw new Error("boom");
    }

    flushSync(() =>
      root.render(
        createElement(
          ErrorBoundary,
          { fallback: createElement("span", null, "Crashed") },
          createElement(Broken, null),
        ),
      ),
    );

    const boundary = commits.at(-1)?.tree.children[0];
    expect(boundary?.kind).toBe("error-boundary");
    if (boundary?.kind !== "error-boundary") {
      throw new Error("Expected committed error boundary.");
    }
    expect((boundary.capturedError as Error).message).toBe("boom");
    expect(boundary.componentStack).toContain("at Broken");
  });

  it("passes the caught error and info to function fallbacks", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const stacks: string[] = [];

    function Broken(): never {
      throw new Error("boom");
    }

    const tree = createElement(
      ErrorBoundary,
      {
        fallback: (error, info) => {
          stacks.push(info.componentStack);
          return createElement(
            "span",
            null,
            `Crashed: ${(error as Error).message}`,
          );
        },
      },
      createElement(Broken, null),
    );

    flushSync(() => root.render(tree));
    expect(container.textContent).toBe("Crashed: boom");
    expect(stacks.at(-1)).toContain("at Broken");

    // Sticky fallback: re-renders of the captured boundary still see the
    // error (the beginErrorBoundary path, not just initial capture).
    flushSync(() => root.render(tree));
    expect(container.textContent).toBe("Crashed: boom");
  });

  it("throws a hydration support diagnostic when clearContainer is missing", () => {
    const { hydrateRoot } = createRenderer({
      ...host,
      getFirstHydratableChild: () => null,
      getNextHydratableSibling: () => null,
      canHydrateInstance: () => false,
      canHydrateTextInstance: () => false,
    });
    const container = new TestElement("root");

    expect(() => hydrateRoot(container, createElement("span", null))).toThrow(
      "Hydration is not supported by this renderer: missing clearContainer.",
    );
  });

  it("throws an Activity hydration support diagnostic when the group is incomplete", () => {
    const boundary = new TestElement("template");
    const { flushSync, hydrateRoot } = createRenderer({
      ...host,
      getFirstHydratableChild: () => boundary,
      getNextHydratableSibling: () => null,
      canHydrateInstance: () => false,
      canHydrateTextInstance: () => false,
      clearContainer: () => undefined,
      getActivityBoundary: () => boundary,
    });

    expect(() =>
      flushSync(() =>
        hydrateRoot(
          new TestElement("root"),
          createElement(
            Activity,
            { mode: "hidden" },
            createElement("span", null),
          ),
        ),
      ),
    ).toThrow(
      "Activity hydration is not supported by this renderer: missing getFirstActivityHydratable.",
    );
  });

  it("throws a hoisted asset support diagnostic when the group is incomplete", () => {
    const { createRoot, flushSync } = createRenderer({
      ...host,
      resolveHoistedInstance: (type) =>
        type === "asset" ? new TestElement(type) : null,
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    expect(() =>
      flushSync(() => root.render(createElement("asset", null))),
    ).toThrow(
      "Hoisted assets are not supported by this renderer: missing commitHoistedInstance.",
    );
  });

  it("throws a singleton support diagnostic when the group is incomplete", () => {
    const { createRoot, flushSync } = createRenderer({
      ...host,
      resolveSingletonInstance: (type) => new TestElement(type),
      acquireSingletonInstance: () => undefined,
    });
    const root = createRoot(new TestElement("root"));

    expect(() =>
      flushSync(() => root.render(createElement("body", null))),
    ).toThrow(
      "Host singletons are not supported by this renderer: missing releaseSingletonInstance.",
    );
  });

  it("throws an Activity support diagnostic when a visibility method is missing", () => {
    const { createRoot, flushSync } = createRenderer({
      ...host,
      hideInstance: undefined,
    });
    const root = createRoot(new TestElement("root"));

    expect(() =>
      flushSync(() =>
        root.render(
          createElement(
            Activity,
            { mode: "hidden" },
            createElement("span", null),
          ),
        ),
      ),
    ).toThrow(
      "Activity is not supported by this renderer: missing hideInstance.",
    );
  });

  it("resolves hoisted placement only for new host fibers", () => {
    const parents: TestElement[] = [];
    const resolveHoistedInstance = vi.fn(
      (_type: string, _props: Props, parent: TestElement) => {
        parents.push(parent);
        return null;
      },
    );
    const { createRoot, flushSync } = createRenderer({
      ...host,
      resolveHoistedInstance,
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() =>
      root.render(
        createElement(
          "section",
          { version: 1 },
          createElement("span", { version: 1 }),
        ),
      ),
    );

    expect(resolveHoistedInstance).toHaveBeenCalledTimes(2);
    expect(parents[0]).toBe(container);
    expect(parents[1]?.type).toBe("section");

    flushSync(() =>
      root.render(
        createElement(
          "section",
          { version: 2 },
          createElement("span", { version: 2 }),
        ),
      ),
    );

    expect(resolveHoistedInstance).toHaveBeenCalledTimes(2);
  });

  it("lets the hoisted host own canonical text and preserves its owner", () => {
    const owners: object[] = [];
    const shared = new TestElement("asset");
    let genericInitializations = 0;
    let genericTextWrites = 0;
    let hoistedUpdates = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      finalizeInitialInstance(instance, props) {
        genericInitializations += 1;
        instance.textContent = String(props.children ?? "");
      },
      setTextContent(instance, text) {
        genericTextWrites += 1;
        instance.textContent = text;
      },
      resolveHoistedInstance(type) {
        return type === "asset" ? shared : null;
      },
      commitHoistedInstance(instance, props, owner) {
        owners.push(owner);
        instance.textContent = String(props.children ?? "");
        return instance;
      },
      updateHoistedInstance(instance, _previousProps, nextProps, owner) {
        owners.push(owner);
        hoistedUpdates += 1;
        instance.textContent = String(nextProps.children ?? "");
        return instance;
      },
      removeHoistedInstance(_instance, owner) {
        owners.push(owner);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() => root.render(createElement("asset", null, "One")));
    expect(shared.textContent).toBe("One");
    flushSync(() => root.render(createElement("asset", null, "Two")));
    flushSync(() => root.render(null));

    expect(hoistedUpdates).toBe(1);
    expect(shared.textContent).toBe("Two");
    expect(genericInitializations).toBe(0);
    expect(genericTextWrites).toBe(0);
    expect(owners).toHaveLength(3);
    expect(owners[1]).toBe(owners[0]);
    expect(owners[2]).toBe(owners[0]);
  });

  it("coalesces adjacent text children into one host text node", () => {
    let createdTexts = 0;
    let textUpdates = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      createTextInstance: (text) => {
        createdTexts += 1;
        return new TestText(text);
      },
      commitTextUpdate: (text, value) => {
        textUpdates += 1;
        text.nodeValue = value;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App({ count }: { count: number }) {
      return createElement("span", null, "Count", ": ", count);
    }

    flushSync(() => root.render(createElement(App, { count: 1 })));

    expect(container.textContent).toBe("Count: 1");
    expect(createdTexts).toBe(1);

    flushSync(() => root.render(createElement(App, { count: 2 })));

    expect(container.textContent).toBe("Count: 2");
    expect(textUpdates).toBe(1);
  });

  it("uses host text content for text-only host children", () => {
    let createdTexts = 0;
    let textContentUpdates = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      createTextInstance: (text) => {
        createdTexts += 1;
        return new TestText(text);
      },
      setTextContent: (instance, text) => {
        textContentUpdates += 1;
        instance.textContent = text;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App({ count }: { count: number }) {
      return createElement("span", null, "Count", ": ", count);
    }

    flushSync(() => root.render(createElement(App, { count: 1 })));

    expect(container.textContent).toBe("Count: 1");
    expect(createdTexts).toBe(0);
    expect(textContentUpdates).toBe(1);

    flushSync(() => root.render(createElement(App, { count: 2 })));

    expect(container.textContent).toBe("Count: 2");
    expect(createdTexts).toBe(0);
    expect(textContentUpdates).toBe(2);
  });

  it("updates host text content without generic host commits", () => {
    let genericUpdates = 0;
    let textContentUpdates = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      commitUpdate: (instance, previousProps, nextProps) => {
        genericUpdates += 1;
        host.commitUpdate(instance, previousProps, nextProps, instance.type);
      },
      setTextContent: (instance, text) => {
        textContentUpdates += 1;
        instance.textContent = text;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App({ count }: { count: number }) {
      return createElement("span", { title: "stable" }, "Count ", count);
    }

    flushSync(() => root.render(createElement(App, { count: 1 })));
    flushSync(() => root.render(createElement(App, { count: 2 })));

    expect(container.textContent).toBe("Count 2");
    expect(genericUpdates).toBe(0);
    expect(textContentUpdates).toBe(2);
  });

  it("does not use host text content for mixed element and text children", () => {
    let createdTexts = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      createTextInstance: (text) => {
        createdTexts += 1;
        return new TestText(text);
      },
      setTextContent: (instance, text) => {
        instance.textContent = text;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      return createElement("span", null, createElement("em", null, "A"), "B");
    }

    flushSync(() => root.render(createElement(App, null)));

    const span = container.childNodes[0] as TestElement;
    expect(span.type).toBe("span");
    expect((span.childNodes[0] as TestElement).type).toBe("em");
    expect(span.textContent).toBe("AB");
    expect(span.childNodes).toHaveLength(2);
    expect(createdTexts).toBe(1);
  });

  it("transitions between host text content and child elements", () => {
    const { createRoot, flushSync } = createRenderer({
      ...host,
      setTextContent: (instance, text) => {
        instance.textContent = text;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App({ text }: { text: boolean }) {
      return createElement(
        "span",
        null,
        text ? "Plain text" : createElement("em", null, "Element text"),
      );
    }

    flushSync(() => root.render(createElement(App, { text: true })));
    expect(container.textContent).toBe("Plain text");

    flushSync(() => root.render(createElement(App, { text: false })));
    expect(container.textContent).toBe("Element text");

    flushSync(() => root.render(createElement(App, { text: true })));
    expect(container.textContent).toBe("Plain text");
  });

  it("inserts preassembled host subtrees once at the live parent", () => {
    let liveInserts = 0;
    let initialAppends = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      appendInitialChild: (parent, child) => {
        initialAppends += 1;
        parent.insertBefore(child, null);
      },
      insertBefore: (parent, child, before) => {
        liveInserts += 1;
        parent.insertBefore(child, before);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      return createElement(
        "main",
        null,
        createElement("span", null, "A"),
        createElement("span", null, "B"),
      );
    }

    flushSync(() => root.render(createElement(App, null)));

    expect(container.textContent).toBe("AB");
    expect(initialAppends).toBe(4);
    expect(liveInserts).toBe(1);
  });

  it("tells the host which insertions are new trees, and what to attach", () => {
    const calls: string[] = [];
    const { createRoot, flushSync } = createRenderer({
      ...host,
      finalizeInitialInstance: (_instance, props) => props.attach === true,
      insertBefore: (parent, child, before, _portal, isNew) => {
        calls.push(`${(child as TestElement).type} ${isNew}`);
        parent.insertBefore(child, before);
      },
      attachNewTree: (tree, instances) => {
        const types = instances.map((instance) => instance.type);
        calls.push(`${tree.type}: ${types.join()}`);
      },
    });
    const root = createRoot(new TestElement("root"));
    const target = new TestElement("target");
    const render = (...keys: string[]) => {
      calls.length = 0;
      const content = createElement(
        "section",
        null,
        createElement("b", { attach: true }),
        createElement("s", null),
      );
      const children = keys.map((key) =>
        createElement(key, { key, attach: true }),
      );
      flushSync(() =>
        root.render([
          createElement(
            "main",
            { attach: true, key: "main" },
            createElement(
              "p",
              { attach: true },
              createPortalNode(content, target),
            ),
          ),
          createElement("div", { key: "plain" }, createElement("span", null)),
          ...children,
        ]),
      );
      return calls;
    };

    expect(render("i", "u")).toEqual([
      "main true",
      "main: main,p",
      "section true",
      "section: b",
      "div true",
      "i true",
      "i: i",
      "u true",
      "u: u",
    ]);
    expect(render("u", "i")).toEqual(["i false"]);
    expect((target.childNodes[0] as TestElement).type).toBe("section");
    flushSync(() => root.unmount());
    expect(target.childNodes).toEqual([]);
  });

  it("keeps explicit zero keys separate from positional children", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    flushSync(() =>
      root.render([
        createElement("span", null, "positional"),
        createElement("span", { key: 0 }, "explicit"),
      ]),
    );
    const explicit = container.childNodes[1];
    flushSync(() =>
      root.render([
        createElement("span", { key: "0" }, "kept"),
        createElement("span", null, "new positional"),
      ]),
    );
    expect(container.childNodes[0]).toBe(explicit);
    expect(container.textContent).toBe("keptnew positional");
    flushSync(() => root.unmount());
  });

  it("keeps keyed-before-unkeyed cleanup order after a mixed-child mismatch", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const retired: string[] = [];
    function Row({ id }: { id: string }) {
      useBeforePaint((signal) => {
        signal.addEventListener("abort", () => retired.push(id), {
          once: true,
        });
      }, []);
      return createElement("span", null, id);
    }
    flushSync(() =>
      root.render([
        createElement(Row, { key: "a", id: "a" }),
        createElement(Row, { id: "b" }),
        createElement(Row, { key: "c", id: "c" }),
      ]),
    );
    retired.length = 0;
    flushSync(() =>
      root.render([createElement("span", { key: "new" }, "new")]),
    );
    expect(retired).toEqual(["a", "c", "b"]);
    flushSync(() => root.unmount());
  });

  it.each([false, true])(
    "commits nested host and text updates after keyed matching (reordered: %s)",
    (reordered) => {
      const updated: string[] = [];
      const { createRoot, flushSync } = createRenderer({
        ...host,
        commitUpdate: (instance, _previous, next) =>
          updated.push(`${instance.type}:${String(next.title)}`),
      });
      const container = new TestElement("root");
      const root = createRoot(container);
      const tree = (version: number, reverse: boolean) =>
        createElement(
          "main",
          null,
          (reverse ? ["b", "a"] : ["a", "b"]).map((key) =>
            createElement(
              "section",
              { key, title: key + version },
              createElement("span", { title: key + version }, key + version),
            ),
          ),
        );
      flushSync(() => root.render(tree(0, false)));
      const main = container.childNodes[0] as TestElement;
      const first = main.childNodes[0];
      updated.length = 0;
      flushSync(() => root.render(tree(1, reordered)));
      expect(main.childNodes[reordered ? 1 : 0]).toBe(first);
      expect(container.textContent).toBe(reordered ? "b1a1" : "a1b1");
      // Moved hosts update during placement, after the ordinary update pass.
      expect(updated).toEqual(
        reordered
          ? ["section:b1", "span:b1", "span:a1", "section:a1"]
          : ["section:a1", "span:a1", "section:b1", "span:b1"],
      );
      flushSync(() => root.unmount());
    },
  );

  it("routes host update predicate failures to the nearest error boundary", () => {
    const failure = new Error("invalid host update");
    const { createRoot, flushSync } = createRenderer({
      ...host,
      shouldCommitUpdate: (_type, _previous, next) => {
        if (next.title === "invalid") throw failure;
        return false;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);
    function Child({ title }: { title: string }) {
      return createElement("span", { title }, "content");
    }
    const tree = (title: string) =>
      createElement(
        ErrorBoundary,
        { fallback: createElement("p", null, "recovered") },
        createElement(Child, { title }),
      );
    flushSync(() => root.render(tree("valid")));
    expect(() => flushSync(() => root.render(tree("invalid")))).not.toThrow();
    expect(container.textContent).toBe("recovered");
    flushSync(() => root.unmount());
  });

  it("honors host-requested updates when element props retain their identity", () => {
    const commitUpdate = vi.fn();
    const { createRoot, flushSync } = createRenderer({
      ...host,
      shouldCommitUpdate: () => true,
      commitUpdate,
    });
    const root = createRoot(new TestElement("root"));
    const element = createElement("input", { value: "controlled" });
    flushSync(() => root.render(element));
    commitUpdate.mockClear();
    flushSync(() => root.render(element));
    expect(commitUpdate).toHaveBeenCalledTimes(1);
    flushSync(() => root.unmount());
  });

  it("compares an untouched host against its last committed props", () => {
    let comparing = false;
    const commitUpdate = vi.fn();
    const { createRoot, flushSync } = createRenderer({
      ...host,
      shouldCommitUpdate: (_type, previous, next) =>
        comparing && previous !== next,
      commitUpdate,
    });
    const root = createRoot(new TestElement("root"));
    let update!: StateSetter<number>;
    function Sibling() {
      const [count, setCount] = useState(0);
      update = setCount;
      return count;
    }
    const sibling = createElement(Sibling, null);
    const show = (field: FigNode) =>
      flushSync(() => root.render(createElement("p", null, field, sibling)));
    const first = createElement("input", { value: "same" });
    const second = createElement("input", { value: "same" });

    show(first);
    // Equal props need no host update, so the first props stay committed.
    show(second);
    expect(commitUpdate).not.toHaveBeenCalled();

    comparing = true;
    flushSync(() => update(1));
    const inputs = commitUpdate.mock.calls.filter(
      ([, , next]) => next === second.props,
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0][1]).toBe(first.props);
    flushSync(() => root.unmount());
  });

  it.each(["single", "array"])(
    "isolates %s child reconciliation from a renderer flushed by a key getter",
    (kind) => {
      const outer = createRenderer(host);
      const inner = createRenderer(host);
      const container = new TestElement("outer");
      const nested = new TestElement("inner");
      const root = outer.createRoot(container);
      const other = inner.createRoot(nested);
      const stable = createElement("b", null, "stable");
      const children = (child: ReturnType<typeof createElement>) =>
        kind === "single" ? child : [null, stable, child];
      outer.flushSync(() =>
        root.render(children(createElement("i", { key: "old" }, "old"))),
      );
      const first = container.childNodes[0];
      const replacement = {
        ...createElement("i", null, "new"),
        get key() {
          inner.flushSync(() => other.render("nested"));
          return "new";
        },
      };

      outer.flushSync(() => root.render(children(replacement)));
      expect(nested.textContent).toBe("nested");
      expect(container.textContent).toBe(
        kind === "single" ? "new" : "stablenew",
      );
      if (kind === "array") expect(container.childNodes[0]).toBe(first);
    },
  );

  it("updates same-order keyed children without remounting", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Row({ label }: { label: string }) {
      const [initialLabel] = useState(label);
      return createElement("span", null, label, ":", initialLabel);
    }

    function List({ labels }: { labels: string[] }) {
      return createElement(
        "main",
        null,
        labels.map((label, index) => createElement(Row, { key: index, label })),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { labels: ["A1", "B1", "C1"] })),
    );
    flushSync(() =>
      root.render(createElement(List, { labels: ["A2", "B2", "C2"] })),
    );

    expect(container.textContent).toBe("A2:A1B2:B1C2:C1");
  });

  it("appends keyed children after a same-order prefix", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) => createElement("span", { key: item }, item)),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C"] })),
    );
    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C", "D"] })),
    );

    expect(container.textContent).toBe("ABCD");
  });

  it("prepends keyed children while preserving old child state", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Row({ label }: { label: string }) {
      const [initialLabel] = useState(label);
      return createElement("span", null, label, ":", initialLabel);
    }

    function List({ items }: { items: Array<{ id: string; label: string }> }) {
      return createElement(
        "main",
        null,
        items.map((item) =>
          createElement(Row, { key: item.id, label: item.label }),
        ),
      );
    }

    flushSync(() =>
      root.render(
        createElement(List, {
          items: [
            { id: "a", label: "A1" },
            { id: "b", label: "B1" },
          ],
        }),
      ),
    );
    flushSync(() =>
      root.render(
        createElement(List, {
          items: [
            { id: "x", label: "X1" },
            { id: "a", label: "A2" },
            { id: "b", label: "B2" },
          ],
        }),
      ),
    );

    expect(container.textContent).toBe("X1:X1A2:A1B2:B1");
  });

  it("throws duplicate keys before committing fast-path work", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) => createElement("span", { key: item }, item)),
      );
    }

    flushSync(() => root.render(createElement(List, { items: ["A"] })));

    expect(() =>
      flushSync(() => root.render(createElement(List, { items: ["A", "A"] }))),
    ).toThrow('Duplicate key "A" found among siblings.');
    expect(container.textContent).toBe("");
  });

  it("does not collide numeric explicit keys with implicit index keys", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          createElement("span", { key: 1 }, "A"),
          createElement("span", null, "B"),
        ),
      ),
    );

    expect(container.textContent).toBe("AB");

    flushSync(() =>
      root.render(
        createElement("main", null, createElement("span", null, "B")),
      ),
    );

    expect(container.textContent).toBe("B");
    expect((container.childNodes[0] as TestElement).childNodes).toHaveLength(1);
  });

  it("commits reversed keyed host children", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) => createElement("span", { key: item }, item)),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C", "D"] })),
    );
    flushSync(() =>
      root.render(createElement(List, { items: ["D", "C", "B", "A"] })),
    );

    expect(container.textContent).toBe("DCBA");
  });

  it("moves host subtrees without forcing descendant placement", () => {
    let liveInserts = 0;
    let hostUpdates = 0;
    let textUpdates = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      insertBefore: (parent, child, before) => {
        liveInserts += 1;
        parent.insertBefore(child, before);
      },
      commitUpdate: () => {
        hostUpdates += 1;
      },
      commitTextUpdate: (text, value) => {
        textUpdates += 1;
        text.nodeValue = value;
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) =>
          createElement("li", { key: item }, createElement("span", null, item)),
        ),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C"] })),
    );
    liveInserts = 0;
    hostUpdates = 0;
    textUpdates = 0;

    flushSync(() =>
      root.render(createElement(List, { items: ["C", "B", "A"] })),
    );

    expect(container.textContent).toBe("CBA");
    expect(liveInserts).toBe(2);
    expect(hostUpdates).toBe(0);
    expect(textUpdates).toBe(0);
  });

  it("commits a moved placement run before a stable anchor", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) => createElement("span", { key: item }, item)),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C", "D", "E"] })),
    );
    flushSync(() =>
      root.render(createElement(List, { items: ["D", "A", "B", "C", "E"] })),
    );

    expect(container.textContent).toBe("DABCE");
  });

  it("commits moved keyed function children", () => {
    let liveInserts = 0;
    const { createRoot, flushSync } = createRenderer({
      ...host,
      insertBefore: (parent, child, before) => {
        liveInserts += 1;
        parent.insertBefore(child, before);
      },
    });
    const container = new TestElement("root");
    const root = createRoot(container);

    function Row({ label }: { label: string }) {
      return createElement("span", null, label);
    }

    function List({ items }: { items: string[] }) {
      return createElement(
        "main",
        null,
        items.map((item) => createElement(Row, { key: item, label: item })),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C", "D"] })),
    );
    liveInserts = 0;
    flushSync(() =>
      root.render(createElement(List, { items: ["D", "C", "B", "A"] })),
    );

    expect(container.textContent).toBe("DCBA");
    expect(liveInserts).toBe(3);
  });

  it("commits text updates inside moved keyed children", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function List({ items, version }: { items: string[]; version: number }) {
      return createElement(
        "main",
        null,
        items.map((item) =>
          createElement("span", { key: item }, `${item}:${version}`),
        ),
      );
    }

    flushSync(() =>
      root.render(createElement(List, { items: ["A", "B", "C"], version: 1 })),
    );
    flushSync(() =>
      root.render(createElement(List, { items: ["C", "A", "B"], version: 2 })),
    );

    expect(container.textContent).toBe("C:2A:2B:2");
  });

  it("commits flat sibling lists without overflowing the commit stack", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const itemCount = 12_000;
    const items = Array.from({ length: itemCount }, (_item, index) => index);

    function App({ version }: { version: number }) {
      return createElement(
        "main",
        null,
        items.map((item) =>
          createElement("span", { key: item }, `${version}:${item}`),
        ),
      );
    }

    flushSync(() => root.render(createElement(App, { version: 1 })));
    flushSync(() => root.render(createElement(App, { version: 2 })));

    const main = container.childNodes[0] as TestElement;
    expect(main.childNodes).toHaveLength(itemCount);
  });

  it("reschedules remaining lanes after a root-level suspension", async () => {
    const suspended = deferred<string>();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const controls: {
      setValue: ((value: string) => void) | null;
      start: StartTransition | null;
      suspend: ((value: Promise<string>) => void) | null;
    } = {
      setValue: null,
      start: null,
      suspend: null,
    };

    function MaybeSuspend({ value }: { value: Promise<string> | null }) {
      if (value !== null) readPromise(value);
      return null;
    }

    function App() {
      const [value, set] = useState("A");
      const [promise, setPromise] = useState<Promise<string> | null>(null);
      const [isPending, startTransition] = useTransition();
      const deferred = useDeferredValue(value);
      controls.setValue = set;
      controls.suspend = setPromise;
      controls.start = startTransition;

      return createElement(
        "main",
        null,
        isPending ? "Pending " : "Idle ",
        deferred,
        createElement(MaybeSuspend, { value: promise }),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Idle A");

    flushSync(() => controls.setValue?.("B"));
    expect(container.textContent).toBe("Idle A");

    const startTransition = controls.start;
    const suspendWith = controls.suspend;
    if (startTransition === null || suspendWith === null) {
      throw new Error("Expected transition controls to be captured.");
    }
    startTransition(() => suspendWith(suspended.promise));
    await waitForHostTurns();

    expect(container.textContent).toBe("Pending B");
  });

  it("reschedules remaining lanes after preserving a committed Suspense boundary", async () => {
    const suspended = deferred<string>();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const controls: {
      setValue: ((value: string) => void) | null;
      start: StartTransition | null;
      suspend: ((value: Promise<string>) => void) | null;
    } = {
      setValue: null,
      start: null,
      suspend: null,
    };

    function MaybeSuspend({ value }: { value: Promise<string> | null }) {
      if (value !== null) readPromise(value);
      return createElement("span", null, "Ready");
    }

    function App() {
      const [value, set] = useState("A");
      const [promise, setPromise] = useState<Promise<string> | null>(null);
      const [isPending, startTransition] = useTransition();
      const deferred = useDeferredValue(value);
      controls.setValue = set;
      controls.suspend = setPromise;
      controls.start = startTransition;

      return createElement(
        "main",
        null,
        isPending ? "Pending " : "Idle ",
        deferred,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(MaybeSuspend, { value: promise }),
        ),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Idle AReady");

    flushSync(() => controls.setValue?.("B"));
    expect(container.textContent).toBe("Idle AReady");

    const startTransition = controls.start;
    const suspendWith = controls.suspend;
    if (startTransition === null || suspendWith === null) {
      throw new Error("Expected transition controls to be captured.");
    }
    startTransition(() => suspendWith(suspended.promise));
    await waitForHostTurns();

    expect(container.textContent).toBe("Pending BReady");
  });

  it("flushes useBeforePaint state updates before flushSync returns", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      const [value, setValue] = useState(0);
      useBeforePaint(() => {
        if (value === 0) setValue(1);
      }, [value]);
      return createElement("span", null, value);
    }

    flushSync(() => root.render(createElement(App, null)));

    expect(container.textContent).toBe("1");
  });

  it("runs commit effects for sparse leaf updates under stable siblings", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const effectRuns: number[] = [];
    let increment: (() => void) | null = null;

    function Leaf() {
      const [count, setCount] = useState(0);
      increment = () => setCount((value) => value + 1);
      useBeforeLayout(() => {
        effectRuns.push(count);
      }, [count]);
      return createElement("span", null, count);
    }

    const stableTree = createElement(
      "main",
      null,
      ...Array.from({ length: 50 }, (_, index) =>
        createElement("span", { key: `before-${index}` }, "stable"),
      ),
      createElement("section", null, createElement(Leaf, null)),
      ...Array.from({ length: 50 }, (_, index) =>
        createElement("span", { key: `after-${index}` }, "stable"),
      ),
    );

    flushSync(() => root.render(stableTree));
    expect(effectRuns.length).toBeGreaterThan(0);
    expect(effectRuns.every((value) => value === 0)).toBe(true);

    effectRuns.length = 0;
    flushSync(() => increment?.());

    expect(effectRuns).toEqual([1]);
  });

  it("throws when post-commit sync updates exceed the nested update limit", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      const [value, setValue] = useState(0);
      useBeforePaint(() => {
        setValue((current) => current + 1);
      });
      return createElement("span", null, value);
    }

    expect(() =>
      flushSync(() => root.render(createElement(App, null))),
    ).toThrow("Maximum update depth exceeded.");
  });

  it("flushes pending reactive effects before a useBeforePaint update re-renders", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const calls: string[] = [];

    function App() {
      const [value, setValue] = useState(0);
      useBeforePaint(() => {
        if (value === 0) setValue(1);
      }, [value]);
      useReactive(() => {
        calls.push(`reactive:${value}`);
      }, [value]);
      return createElement("span", null, value);
    }

    flushSync(() => root.render(createElement(App, null)));

    expect(container.textContent).toBe("1");
    expect(calls).toEqual(["reactive:0", "reactive:0"]);

    await waitForHostTurns();
    expect(calls).toEqual(["reactive:0", "reactive:0", "reactive:1"]);
  });

  it("defers re-entrant flushSync from useBeforePaint until the active commit finishes", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      const [value, setValue] = useState(0);
      useBeforePaint(() => {
        if (value === 0) {
          flushSync(() => setValue(1));
        }
      }, [value]);
      return createElement("span", null, value);
    }

    expect(() =>
      flushSync(() => root.render(createElement(App, null))),
    ).not.toThrow();
    expect(container.textContent).toBe("1");
  });

  it("updates stable event handlers after walking past an adopted subtree", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setValue: ((value: string) => void) | null = null;
    let readValue: (() => string) | null = null;

    function CleanSubtree() {
      return createElement(
        "section",
        null,
        createElement("span", null, "clean"),
      );
    }

    function EventOwner() {
      const [value, set] = useState("initial");
      setValue = set;
      readValue = useStableEvent(() => value);
      return createElement("span", null, value);
    }

    function App() {
      return createElement(
        "main",
        null,
        createElement(CleanSubtree, null),
        createElement(EventOwner, null),
      );
    }

    function requireReadValue(): () => string {
      if (readValue === null) {
        throw new Error("Expected stable event handler to be captured.");
      }
      return readValue;
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(requireReadValue()()).toBe("initial");

    flushSync(() => setValue?.("updated"));

    expect(container.textContent).toBe("cleanupdated");
    expect(requireReadValue()()).toBe("updated");
  });

  it("keeps stable events disabled while hidden and re-enables them on reveal", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let readSignal: (() => boolean) | null = null;

    function EventOwner() {
      readSignal = useStableEvent((signal: AbortSignal) => signal.aborted);
      return createElement("span", null, "owner");
    }

    function App({ mode }: { mode: "hidden" | "visible" }) {
      return createElement(
        Activity,
        { mode },
        createElement("section", null, createElement(EventOwner, null)),
      );
    }

    function requireReadSignal(): () => boolean {
      if (readSignal === null) {
        throw new Error("Expected stable event handler to be captured.");
      }
      return readSignal;
    }

    flushSync(() => root.render(createElement(App, { mode: "hidden" })));
    expect(requireReadSignal()()).toBe(true);

    flushSync(() => root.render(createElement(App, { mode: "visible" })));
    expect(container.textContent).toBe("owner");
    expect(requireReadSignal()()).toBe(false);
  });

  it("defers external store subscriptions while hidden and subscribes on reveal", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;
    let value = "initial";
    let notify: () => void = () => {
      throw new Error("Expected store subscription.");
    };
    const subscribe = (callback: () => void) => {
      subscribeCalls += 1;
      notify = callback;
      return () => {
        unsubscribeCalls += 1;
        notify = () => {
          throw new Error("Expected store subscription.");
        };
      };
    };

    function StoreReader() {
      const snapshot = useSyncExternalStore(subscribe, () => value);
      return createElement("span", null, snapshot);
    }

    function App({ mode, tick }: { mode: "hidden" | "visible"; tick: number }) {
      return createElement(
        "main",
        null,
        createElement(Activity, { mode }, createElement(StoreReader, null)),
        createElement("span", null, tick),
      );
    }

    flushSync(() =>
      root.render(createElement(App, { mode: "hidden", tick: 0 })),
    );
    expect(subscribeCalls).toBe(0);

    flushSync(() =>
      root.render(createElement(App, { mode: "visible", tick: 0 })),
    );
    expect(container.textContent).toBe("initial0");
    expect(subscribeCalls).toBe(1);

    flushSync(() =>
      root.render(createElement(App, { mode: "visible", tick: 1 })),
    );
    expect(subscribeCalls).toBe(1);
    expect(unsubscribeCalls).toBe(0);

    value = "updated";
    notify();
    flushSync(() => undefined);
    expect(container.textContent).toBe("updated1");
  });

  it("does not poll external stores in adopted subtrees during unrelated commits", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const listeners = new Set<() => void>();
    let snapshotReads = 0;
    let update: (() => void) | null = null;

    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
    const getSnapshot = () => {
      snapshotReads += 1;
      return "store";
    };

    function StoreConsumer() {
      const snapshot = useSyncExternalStore(subscribe, getSnapshot);
      return createElement("span", null, snapshot);
    }

    function Ticker() {
      const [count, setCount] = useState(0);
      update = () => setCount((value) => value + 1);
      return createElement("b", null, count);
    }

    const stableStoreSubtree = createElement(
      "section",
      null,
      Array.from({ length: 5 }, (_, index) =>
        createElement(StoreConsumer, { key: index }),
      ),
    );

    function App() {
      return createElement(
        "main",
        null,
        stableStoreSubtree,
        createElement(Ticker),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(listeners.size).toBe(5);
    expect(container.textContent).toBe("storestorestorestorestore0");

    snapshotReads = 0;
    flushSync(() => update?.());

    expect(container.textContent).toBe("storestorestorestorestore1");
    expect(snapshotReads).toBe(0);
  });

  it("unwinds context providers from suspended branches before rendering later siblings", () => {
    const Theme = createContext("default");
    const pending = deferred<string>();
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const reads: string[] = [];

    function InnerProvider() {
      return createElement(
        Theme,
        { value: "inner" },
        createElement(SuspendingReader, null),
      );
    }

    function SuspendingReader() {
      reads.push(readContext(Theme));
      readPromise(pending.promise);
      return createElement("span", null, "inner");
    }

    function SiblingReader() {
      const value = readContext(Theme);
      reads.push(value);
      return createElement("span", null, value);
    }

    function App() {
      return createElement(
        Theme,
        { value: "outer" },
        createElement(
          Suspense,
          { fallback: createElement("em", null, "Loading") },
          createElement(InnerProvider, null),
        ),
        createElement(SiblingReader, null),
      );
    }

    flushSync(() => root.render(createElement(App, null)));

    expect(reads[0]).toBe("inner");
    expect(reads.slice(1)).toEqual(reads.slice(1).map(() => "outer"));
    expect(container.textContent).toBe("Loadingouter");
  });

  it("keeps stable provider context available while rendering child updates", () => {
    const Theme = createContext("default");
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let increment: (() => void) | null = null;

    function Consumer() {
      const theme = readContext(Theme);
      const [count, setCount] = useState(0);
      increment = () => setCount((value) => value + 1);
      return createElement("span", null, `${theme}:${count}`);
    }

    const stableChild = createElement("section", null, createElement(Consumer));
    const tree = createElement(Theme, { value: "provided" }, stableChild);

    flushSync(() => root.render(tree));
    expect(container.textContent).toBe("provided:0");

    flushSync(() => increment?.());
    expect(container.textContent).toBe("provided:1");
  });

  it("updates consumers when provider values change", () => {
    const Theme = createContext("default");
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Consumer() {
      return createElement("span", null, readContext(Theme));
    }

    function App({ value }: { value: string }) {
      return createElement(
        Theme,
        { value },
        createElement("section", null, createElement(Consumer)),
      );
    }

    flushSync(() => root.render(createElement(App, { value: "first" })));
    expect(container.textContent).toBe("first");

    flushSync(() => root.render(createElement(App, { value: "second" })));
    expect(container.textContent).toBe("second");
  });

  it("checks context dependencies before bailing out visited consumers", () => {
    const Theme = createContext("default");
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let bump: (() => void) | null = null;
    let consumerRenders = 0;

    function Consumer() {
      consumerRenders += 1;
      return createElement("span", null, readContext(Theme));
    }

    function Ticker() {
      const [count, setCount] = useState(0);
      bump = () => setCount((value) => value + 1);
      return createElement("b", null, count);
    }

    const tree = createElement(
      Theme,
      { value: "first" },
      createElement(Consumer),
      createElement(Ticker),
    );

    flushSync(() => root.render(tree));
    expect(container.textContent).toBe("first0");
    expect(consumerRenders).toBe(2);

    // Keep provider props identity stable so only the context dependency check
    // prevents the visited consumer from taking the early bailout.
    tree.props.value = "second";
    flushSync(() => bump?.());

    expect(container.textContent).toBe("second1");
    expect(consumerRenders).toBe(4);
  });

  it("lazily propagates provider changes into bailed-out subtrees", () => {
    const Theme = createContext("default");
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let wrapperRenders = 0;

    function Consumer() {
      return createElement("span", null, readContext(Theme));
    }

    function Wrapper() {
      wrapperRenders += 1;
      return createElement("div", null, createElement(Consumer));
    }

    // Hoisted so the wrapper keeps props identity across renders: with no own
    // work and clean childLanes it is a whole-subtree bailout candidate, and
    // only lazy propagation at the skip point can reach the consumer inside.
    const wrapped = createElement(Wrapper);

    function App({ value }: { value: string }) {
      return createElement(Theme, { value }, wrapped);
    }

    flushSync(() => root.render(createElement(App, { value: "first" })));
    expect(container.textContent).toBe("first");
    expect(wrapperRenders).toBe(2);

    flushSync(() => root.render(createElement(App, { value: "second" })));
    expect(container.textContent).toBe("second");
    // The wrapper bailed out; only the consumer below it re-rendered.
    expect(wrapperRenders).toBe(2);
  });

  it("throws a diagnostic for state updates scheduled from useBeforeLayout effects", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function App() {
      const [value, setValue] = useState("initial");
      useBeforeLayout(() => {
        setValue("measured");
      }, []);
      return createElement("span", null, value);
    }

    expect(() =>
      flushSync(() => root.render(createElement(App, null))),
    ).toThrow("State updates are not allowed from useBeforeLayout effects.");
  });

  it("keeps same-lane updates dispatched while a time-sliced render is yielded", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setCount: ((updater: (count: number) => number) => void) | null = null;
    let yieldThenUpdate = false;

    function Counter() {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("span", null, "count:", count);
    }

    function Yielding() {
      if (yieldThenUpdate) {
        yieldThenUpdate = false;
        requestPaint();
        queueMicrotask(() => {
          // The counter fiber already rendered in this pass, and this update
          // shares its lane with the yielded render — it must survive the
          // commit of that in-flight pass.
          setCount?.((count) => count + 1);
        });
      }

      return null;
    }

    function App({ label }: { label: string }) {
      return createElement(
        "main",
        null,
        createElement(Counter, null),
        createElement(Yielding, null),
        createElement("span", null, label),
      );
    }

    flushSync(() => root.render(createElement(App, { label: "first" })));
    expect(container.textContent).toBe("count:0first");

    yieldThenUpdate = true;
    root.render(createElement(App, { label: "second" }));

    await expect.poll(() => container.textContent).toBe("count:1second");
  });

  it("does not blame a previous placement for a sibling visibility error", () => {
    const error = new Error("hide failed");
    const { createRoot, flushSync } = createRenderer({
      ...host,
      hideInstance() {
        throw error;
      },
    });
    const stacks: string[] = [];
    const root = createRoot(new TestElement("root"), {
      onUncaughtError: (_, info) => stacks.push(info.componentStack),
    });
    function Visible() {
      return createElement("span");
    }

    const tree = [
      createElement(Visible),
      createElement(Activity, { mode: "hidden" }, createElement("i")),
    ];
    expect(() => flushSync(() => root.render(tree))).toThrow(error);
    expect(stacks).toHaveLength(1);
    expect(stacks[0]).not.toContain("Visible");
  });

  it("routes uncaught reactive effect errors to onUncaughtError and clears the root", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const uncaught: Array<{ error: unknown; stack: string }> = [];
    const root = createRoot(container, {
      onUncaughtError(error, info) {
        uncaught.push({ error, stack: info.componentStack });
      },
    });

    function Broken() {
      useReactive(() => {
        throw new Error("reactive boom");
      }, []);
      return createElement("span", null, "Primary");
    }

    flushSync(() => root.render(createElement(Broken, null)));
    expect(container.textContent).toBe("Primary");

    await waitForHostTurns();

    expect(uncaught.map((report) => (report.error as Error).message)).toEqual([
      "reactive boom",
    ]);
    expect(uncaught[0]?.stack).toContain("at Broken");
    expect(container.textContent).toBe("");

    // The scheduler tick must survive the failure: later work still runs.
    flushSync(() => root.render(createElement("span", null, "Recovered")));
    expect(container.textContent).toBe("Recovered");
  });

  it("releases data owners for every root child after an uncaught error", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const errors: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError(error) {
        errors.push(error);
      },
    });
    const firstResource = dataResource({
      key: (id: string) => ["uncaught-root-first", id],
      load: (id: string) => `first-${id}`,
    });
    const secondResource = dataResource({
      key: (id: string) => ["uncaught-root-second", id],
      load: (id: string) => `second-${id}`,
    });

    function Reader({
      id,
      resource,
    }: {
      id: string;
      resource: typeof firstResource;
    }) {
      return createElement("span", null, readData(resource, id));
    }

    function Broken(_props: { key?: string }): never {
      throw new Error("root failed");
    }

    flushSync(() =>
      root.render([
        createElement(Reader, {
          id: "one",
          key: "first",
          resource: firstResource,
        }),
        createElement(Reader, {
          id: "one",
          key: "second",
          resource: secondResource,
        }),
      ]),
    );
    expect(dataSubscriberCounts(root.data)).toEqual([1, 1]);

    expect(() =>
      flushSync(() =>
        root.render([
          createElement(Reader, {
            id: "one",
            key: "first",
            resource: firstResource,
          }),
          createElement(Broken, { key: "broken" }),
        ]),
      ),
    ).toThrow("root failed");

    expect(errors).toHaveLength(1);
    expect(container.textContent).toBe("");
    expect(dataSubscriberCounts(root.data)).toEqual([0, 0]);
  });

  it("routes standalone reactive effect errors to ancestor error boundaries", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const reports: string[] = [];
    const root = createRoot(container);

    function Broken() {
      useReactive(() => {
        throw new Error("reactive failed");
      }, []);
      return createElement("span", null, "Primary");
    }

    flushSync(() =>
      root.render(
        createElement(
          ErrorBoundary,
          {
            fallback: createElement("span", null, "Crashed"),
            onError(error: unknown) {
              reports.push((error as Error).message);
            },
          },
          createElement(Broken, null),
        ),
      ),
    );
    expect(container.textContent).toBe("Primary");

    await waitForHostTurns();

    expect(container.textContent).toBe("Crashed");
    expect(reports).toEqual(["reactive failed"]);
  });

  it("restarts yielded work when flushSync schedules higher-priority work", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setCount: ((updater: (count: number) => number) => void) | null = null;
    let yieldThenFlush = false;
    let textAfterFlush = "";
    let resolveFlushed: () => void = () => undefined;
    const flushed = new Promise<void>((resolve) => {
      resolveFlushed = resolve;
    });

    function Yielding() {
      if (yieldThenFlush) {
        yieldThenFlush = false;
        requestPaint();
        queueMicrotask(() => {
          flushSync(() => setCount?.((count) => count + 1));
          textAfterFlush = container.textContent;
          resolveFlushed();
        });
      }

      return null;
    }

    function Counter() {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("span", null, "count:", count);
    }

    function App({ label }: { label: string }) {
      return createElement(
        "main",
        null,
        createElement(Yielding, null),
        createElement(Counter, null),
        createElement("span", null, label),
      );
    }

    flushSync(() => root.render(createElement(App, { label: "first" })));
    expect(container.textContent).toBe("count:0first");

    yieldThenFlush = true;
    root.render(createElement(App, { label: "second" }));

    await flushed;

    expect(textAfterFlush).toBe("count:1first");
    await waitForHostTurns();
    expect(container.textContent).toBe("count:1second");
  });

  it("derives effect phase and deletion commit gates from the finished tree after rollback and Activity reveal", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const log: string[] = [];
    const gate = deferred<string>();
    let ready = false;

    function DiscardedEffects() {
      useBeforeLayout((signal) => {
        log.push("discarded:before-layout");
        signal.addEventListener("abort", () =>
          log.push("discarded:before-layout:abort"),
        );
      }, []);
      useBeforePaint((signal) => {
        log.push("discarded:before-paint");
        signal.addEventListener("abort", () =>
          log.push("discarded:before-paint:abort"),
        );
      }, []);
      return createElement("span", null, "BeforeSuspend");
    }

    function Suspender() {
      if (!ready) readPromise(gate.promise);
      return createElement("span", null, "Ready");
    }

    function HiddenEffects() {
      useBeforeLayout((signal) => {
        log.push("activity:before-layout");
        signal.addEventListener("abort", () =>
          log.push("activity:before-layout:abort"),
        );
      }, []);
      useBeforePaint((signal) => {
        log.push("activity:before-paint");
        signal.addEventListener("abort", () =>
          log.push("activity:before-paint:abort"),
        );
      }, []);
      return createElement("span", null, "Panel");
    }

    function Fallback() {
      useBeforePaint((signal) => {
        log.push("fallback:before-paint");
        signal.addEventListener("abort", () =>
          log.push("fallback:before-paint:abort"),
        );
      }, []);
      return createElement("span", null, "Loading");
    }

    const suspendedBranch = createElement(
      Suspense,
      { fallback: createElement(Fallback, null) },
      createElement(DiscardedEffects, null),
      createElement(Suspender, null),
    );

    // Mount a Suspense fallback whose discarded primary attempted effects,
    // alongside a hidden Activity whose effects must stay deferred until reveal.
    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          suspendedBranch,
          createElement(
            Activity,
            { mode: "hidden" },
            createElement(HiddenEffects, null),
          ),
        ),
      ),
    );
    expect(container.textContent).toBe("Loading");
    expect(log).toEqual([
      "fallback:before-paint",
      "fallback:before-paint:abort",
      "fallback:before-paint",
    ]);

    // Reveal the hidden Activity: both before-layout and before-paint phase
    // flags must propagate through the finished tree in phase order.
    log.length = 0;
    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          suspendedBranch,
          createElement(
            Activity,
            { mode: "visible" },
            createElement(HiddenEffects, null),
          ),
        ),
      ),
    );
    expect(container.textContent).toBe("LoadingPanel");
    expect(log).toEqual([
      "activity:before-layout",
      "activity:before-layout:abort",
      "activity:before-layout",
      "activity:before-paint",
      "activity:before-paint:abort",
      "activity:before-paint",
    ]);

    // Resolve the suspended boundary and confirm fallback DOM removal, fallback
    // effect cleanup, and primary effects in phase order.
    log.length = 0;
    ready = true;
    gate.resolve("ok");
    await waitForHostTurns();
    expect(container.textContent).toBe("BeforeSuspendReadyPanel");
    expect(log).toEqual([
      "discarded:before-layout",
      "discarded:before-layout:abort",
      "discarded:before-layout",
      "fallback:before-paint:abort",
      "discarded:before-paint",
      "discarded:before-paint:abort",
      "discarded:before-paint",
    ]);
  });

  it("isolates hidden-boundary tracking per root when another root commits while a hidden root is deferred", async () => {
    const renderer = createRenderer(host);
    const containerA = new TestElement("root-a");
    const containerB = new TestElement("root-b");
    const rootA = renderer.createRoot(containerA);
    const rootB = renderer.createRoot(containerB);
    const log: string[] = [];
    let resumeA: (() => void) | null = null;

    renderer.installCommitCoordinator({
      name: "defer-root-a",
      commit(context) {
        if (context.container !== containerA || resumeA !== null) {
          context.runMutation(() => undefined);
          return "committed";
        }
        resumeA = () => {
          context.runMutation(() => undefined);
          context.captureFinished();
        };
        return { kind: "deferred", interrupt: () => undefined };
      },
    });

    function HiddenChild() {
      useBeforeLayout(() => {
        log.push("hidden:before-layout");
      }, []);
      useBeforePaint(() => {
        log.push("hidden:before-paint");
      }, []);
      return createElement("span", null, "Secret");
    }

    // Root A defers a commit mounting a hidden Activity.
    rootA.render(
      createElement(
        Activity,
        { mode: "hidden" },
        createElement(HiddenChild, null),
      ),
    );
    await waitForHostTurns();
    expect(resumeA).not.toBeNull();

    // Root B commits an ordinary visible tree on the same renderer; this must
    // not clear Root A's hidden-boundary gating.
    rootB.render(createElement("span", null, "B"));
    await waitForHostTurns();
    expect(containerB.textContent).toBe("B");

    // Resuming Root A must commit cleanly without running hidden effects or
    // failing dev effect parity checks.
    expect(() => resumeA!()).not.toThrow();
    expect(log).toEqual([]);
  });

  it("does not expose stale hidden state for one commit after a blocked retry on a retained primary", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const gate = deferred<string>();
    let suspend = false;
    let setCount!: (next: number) => void;
    let setSuspend!: (next: boolean) => void;
    const observedCounts: number[] = [];

    function Suspender({ blocked }: { blocked: boolean }) {
      if (blocked) readPromise(gate.promise);
      return createElement("span", null, "OK:");
    }

    function Counter() {
      const [count, set] = useState(0);
      setCount = set;
      useBeforePaint(() => {
        observedCounts.push(count);
      }, [count]);
      return createElement("span", null, count);
    }

    const stableCounter = createElement(Counter, null);

    function App() {
      const [blocked, set] = useState(false);
      setSuspend = set;
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "Loading") },
        createElement(Suspender, { blocked }),
        stableCounter,
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("OK:0");
    observedCounts.length = 0;

    // Suspend the first child to hide the committed primary behind its fallback.
    suspend = true;
    flushSync(() => setSuspend(suspend));
    expect(container.textContent).toBe("Loading");

    // Update the hidden counter while the primary is blocked, then let the
    // retry attempt run and re-suspend before reaching Counter.
    setCount(5);
    await waitForHostTurns();
    expect(container.textContent).toBe("Loading");
    expect(observedCounts).toEqual([]);

    // Resolve the promise: reveal must include the parked update
    // immediately so useBeforePaint never observes stale 0.
    gate.resolve("done");
    await waitForHostTurns();
    expect(container.textContent).toBe("OK:5");
    expect(observedCounts).toEqual([5]);
  });

  it("subscribes once to a single-consumption thenable in useTransition", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let start!: StartTransition;
    let subscriptions = 0;
    let finish!: () => void;
    const singleUseThenable: PromiseLike<void> = {
      // oxlint-disable-next-line unicorn/no-thenable -- exercises single-subscription custom thenable
      then(onFulfilled) {
        subscriptions += 1;
        if (subscriptions > 1) {
          throw new Error("useTransition subscribed more than once.");
        }
        finish = () => {
          onFulfilled?.(undefined);
        };
        return new Promise(() => undefined);
      },
    };

    function App() {
      const [isPending, startTransition] = useTransition();
      start = startTransition;
      return createElement("span", null, isPending ? "pending" : "idle");
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("idle");

    let capturedSignal!: AbortSignal;
    flushSync(() => {
      start((signal) => {
        capturedSignal = signal;
        return singleUseThenable;
      });
    });
    expect(subscriptions).toBe(1);
    expect(capturedSignal.aborted).toBe(false);
    expect(container.textContent).toBe("pending");

    flushSync(() => finish());
    expect(capturedSignal.aborted).toBe(true);
    expect(container.textContent).toBe("idle");
  });

  it("checks live hook instance parity iteratively on deep component trees without overflowing the stack", () => {
    // Null-leaf hydration skips host placement recursion so commit walks
    // straight into assertLiveHookInstanceParity across all 7,000 frames,
    // exceeding V8's recursive call-stack limit for that walk.
    const { hydrateRoot, flushSync } = createRenderer({
      ...host,
      getFirstHydratableChild: () => null,
      getNextHydratableSibling: () => null,
      canHydrateInstance: () => false,
      canHydrateTextInstance: () => false,
      clearContainer: () => undefined,
    });
    const container = new TestElement("root");
    let setLeafValue!: (next: number) => void;
    let readLeafValue!: () => number;

    function Leaf() {
      const [value, setValue] = useState(0);
      setLeafValue = setValue;
      readLeafValue = useStableEvent(() => value);
      return null;
    }

    function Chain({
      depth,
    }: {
      depth: number;
    }): ReturnType<typeof createElement> {
      return depth <= 0
        ? createElement(Leaf, null)
        : createElement(Chain, { depth: depth - 1 });
    }

    flushSync(() =>
      hydrateRoot(container, createElement(Chain, { depth: 7000 }), {
        devtools: false,
      }),
    );
    expect(readLeafValue()).toBe(0);

    flushSync(() => setLeafValue(1));
    expect(readLeafValue()).toBe(1);
  }, 20_000);

  it("merges colliding suspended data holds across repeated parked transition commits", async () => {
    const renderer = createRenderer(host);
    let parkNext = false;
    let resumeParked: (() => void) | null = null;
    renderer.installCommitCoordinator({
      name: "parked-hold-merge-test",
      suspend(_root, resume) {
        if (!parkNext) return false;
        parkNext = false;
        resumeParked = resume;
        return true;
      },
      commit: () => false,
    });

    const watches: DataResourceWatchContext<string>[] = [];
    const liveWatch = dataResource<[], string>({
      key: () => ["parked-hold-merge"],
      watch: (context) => {
        watches.push(context);
      },
    });

    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    const store = root.data as FigDataStore;
    const liveHolds = new Set<FigDataReads>();
    let holdCalls = 0;

    const originalHold = store.holdDataRead.bind(store);
    const originalRelease = store.releaseDataReads.bind(store);
    store.holdDataRead = (reads, key) => {
      holdCalls += 1;
      liveHolds.add(reads);
      originalHold(reads, key);
    };
    store.releaseDataReads = (reads) => {
      liveHolds.delete(reads);
      originalRelease(reads);
    };

    let startWatch!: StartTransition;
    let startCounter!: StartTransition;
    let setShowWatch!: (next: boolean) => void;
    let setCount!: (next: (prev: number) => number) => void;

    function WatchValue({ active }: { active: boolean }) {
      return createElement("span", null, active ? readData(liveWatch) : "idle");
    }

    function WatchBranch() {
      const [showWatch, set] = useState(false);
      const [, start] = useTransition();
      setShowWatch = set;
      startWatch = start;
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "loading") },
        createElement(WatchValue, { active: showWatch }),
      );
    }

    function CounterBranch() {
      const [count, set] = useState(0);
      const [, start] = useTransition();
      setCount = set;
      startCounter = start;
      return createElement("span", null, `:${count}`);
    }

    renderer.flushSync(() =>
      root.render(
        createElement(
          "div",
          null,
          createElement(WatchBranch, null),
          createElement(CounterBranch, null),
        ),
      ),
    );
    expect(container.textContent).toBe("idle:0");

    // Start a preserved transition suspended on the push-only watch.
    startWatch(() => setShowWatch(true));
    await waitForHostTurns();
    expect(container.textContent).toBe("idle:0");
    expect(watches).toHaveLength(1);
    expect(watches[0]?.signal.aborted).toBe(false);
    expect(liveHolds.size).toBe(1);

    // Repeatedly park independent counter transitions so each speculative
    // extension coalesces with the suspended transition lane, then commits and
    // masks the surviving hold back to the suspended lane. Skip past the
    // suspended lane whenever the 10-lane transition ring wraps around.
    for (let i = 1; i <= 25; i += 1) {
      if (i > 1 && (i - 1) % 9 === 0) transition(() => undefined);
      parkNext = true;
      resumeParked = null;
      startCounter(() => setCount((c) => c + 1));
      await waitForHostTurns();
      expect(resumeParked).not.toBeNull();
      resumeParked!();
      await waitForHostTurns();
      expect(container.textContent).toBe(`idle:${i}`);
      expect(liveHolds.size).toBe(1);
      expect(watches).toHaveLength(1);
      expect(watches[0]?.signal.aborted).toBe(false);
    }

    // Confirm speculative extensions actually created colliding holds that
    // were merged rather than skipped.
    expect(holdCalls).toBeGreaterThan(25);

    // Publishing the watch commits the suspended transition and releases the
    // single merged hold cleanly.
    watches[0]!.publish("ready");
    await waitForHostTurns();
    expect(container.textContent).toBe("ready:25");
    expect(liveHolds.size).toBe(0);
  });

  it("skips queued reactive effects for siblings removed or hidden synchronously by an earlier effect", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const uncaught: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => uncaught.push(error),
    });

    const removerSignals: AbortSignal[] = [];
    const deletedSignals: AbortSignal[] = [];
    const hiddenSignals: AbortSignal[] = [];
    let setShowDeleted!: (show: boolean) => void;
    let setActivityMode!: (mode: "visible" | "hidden") => void;

    function Remover() {
      useReactive((signal) => {
        removerSignals.push(signal);
        flushSync(() => {
          setShowDeleted(false);
          setActivityMode("hidden");
        });
      }, []);
      return createElement("span", null, "A");
    }

    function RemovedSibling() {
      useReactive((signal) => {
        deletedSignals.push(signal);
      }, []);
      return createElement("span", null, "B");
    }

    function HiddenSibling() {
      useReactive((signal) => {
        hiddenSignals.push(signal);
      }, []);
      return createElement("span", null, "C");
    }

    function App() {
      const [showDeleted, setShow] = useState(true);
      const [mode, setMode] = useState<"visible" | "hidden">("visible");
      setShowDeleted = setShow;
      setActivityMode = setMode;
      return createElement(
        "div",
        null,
        createElement(Remover, null),
        showDeleted ? createElement(RemovedSibling, null) : null,
        createElement(Activity, { mode }, createElement(HiddenSibling, null)),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    await waitForHostTurns();

    expect(uncaught).toEqual([]);
    expect(deletedSignals).toEqual([]);
    expect(hiddenSignals).toEqual([]);

    // Revealing the hidden Activity runs its deferred effect cleanly, and
    // unmounting the root aborts every signal (including Remover's) with no leaks.
    flushSync(() => setActivityMode("visible"));
    await waitForHostTurns();
    expect(hiddenSignals.length).toBeGreaterThan(0);
    expect(hiddenSignals.at(-1)?.aborted).toBe(false);

    root.unmount();
    expect(uncaught).toEqual([]);
    expect(deletedSignals).toEqual([]);
    expect(removerSignals.length).toBeGreaterThan(0);
    expect(removerSignals.every((signal) => signal.aborted)).toBe(true);
    expect(hiddenSignals.every((signal) => signal.aborted)).toBe(true);
  });

  it("does not run a replacement reactive effect when the previous abort listener unmounts the root", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const uncaught: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => uncaught.push(error),
    });

    const runs: number[] = [];
    const signals: AbortSignal[] = [];
    let setDep!: (next: number) => void;
    let unmountOnAbort = false;

    function App() {
      const [dep, set] = useState(0);
      setDep = set;
      useReactive(
        (signal) => {
          runs.push(dep);
          signals.push(signal);
          signal.addEventListener("abort", () => {
            if (unmountOnAbort) {
              unmountOnAbort = false;
              root.unmount();
            }
          });
        },
        [dep],
      );
      return createElement("span", null, dep);
    }

    flushSync(() => root.render(createElement(App, null)));
    await waitForHostTurns();
    expect(runs).toEqual([0, 0]);
    expect(signals.at(-1)?.aborted).toBe(false);

    // Updating dep aborts the active signal; its listener synchronously
    // unmounts the root, so the dep=1 replacement must not run or leak.
    unmountOnAbort = true;
    flushSync(() => setDep(1));
    await waitForHostTurns();

    expect(uncaught).toEqual([]);
    expect(runs).toEqual([0, 0]);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it("does not orphan sibling reactive effect controllers when an earlier effect hides and re-reveals an Activity", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const uncaught: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => uncaught.push(error),
    });

    const togglerSignals: AbortSignal[] = [];
    const siblingSignals: AbortSignal[] = [];
    let setMode!: (mode: "visible" | "hidden") => void;
    let didToggle = false;

    function Toggler() {
      useReactive((signal) => {
        togglerSignals.push(signal);
        if (didToggle) return;
        didToggle = true;
        flushSync(() => setMode("hidden"));
        flushSync(() => setMode("visible"));
      }, []);
      return createElement("span", null, "T");
    }

    function Sibling() {
      useReactive((signal) => {
        siblingSignals.push(signal);
      }, []);
      return createElement("span", null, "S");
    }

    function App() {
      const [mode, set] = useState<"visible" | "hidden">("visible");
      setMode = set;
      return createElement(
        "div",
        null,
        createElement(Toggler, null),
        createElement(Activity, { mode }, createElement(Sibling, null)),
      );
    }

    flushSync(() => root.render(createElement(App, null)));
    await waitForHostTurns();

    expect(uncaught).toEqual([]);
    expect(siblingSignals.length).toBeGreaterThan(0);
    expect(siblingSignals.at(-1)?.aborted).toBe(false);
    // Only the latest sibling signal should remain active while mounted.
    expect(siblingSignals.slice(0, -1).every((signal) => signal.aborted)).toBe(
      true,
    );

    root.unmount();
    expect(uncaught).toEqual([]);
    expect(togglerSignals.every((signal) => signal.aborted)).toBe(true);
    expect(siblingSignals.every((signal) => signal.aborted)).toBe(true);
  });

  it("places newly mounted host children before untouched permanent siblings under partial children", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let toggleTail: (() => void) | null = null;
    let toggleEarly: (() => void) | null = null;

    function Slot({
      id,
      bindToggle,
    }: {
      id: number;
      bindToggle?: (fn: () => void) => void;
    }) {
      const [open, setOpen] = useState(false);
      bindToggle?.(() => setOpen((value) => !value));
      return open ? createElement("b", null, `[${id}]`) : null;
    }

    function Empty() {
      return null;
    }

    const width = 40;
    const children = Array.from({ length: width }, (_, index) => {
      if (index === 2) {
        return createElement(Slot, {
          key: index,
          id: index,
          bindToggle: (fn) => {
            toggleEarly = fn;
          },
        });
      }
      if (index === 35) {
        return createElement(Slot, {
          key: index,
          id: index,
          bindToggle: (fn) => {
            toggleTail = fn;
          },
        });
      }
      if (index === 36) return createElement(Empty, { key: index });
      return createElement("span", { key: index }, `${index}`);
    });
    const tree = createElement("section", null, children);

    flushSync(() => root.render(tree));
    expect(container.textContent).not.toContain("[35]");

    // The only visited child must walk past Empty (index 36) to anchor before span 37.
    flushSync(() => toggleTail?.());
    expect(container.textContent).toContain("34[35]37");

    flushSync(() => toggleEarly?.());
    expect(container.textContent).toContain("1[2]3");
    expect(container.textContent).toContain("34[35]37");

    // Multiple dirty children in one commit both land at their exact sibling anchors.
    flushSync(() => {
      toggleEarly?.();
      toggleTail?.();
    });
    expect(container.textContent).not.toContain("[2]");
    expect(container.textContent).not.toContain("[35]");
    expect(container.textContent).toContain("13");
    expect(container.textContent).toContain("3437");
  });

  it("preserves skipped lower-priority sibling lanes across higher-priority partial commits", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setUrgent: ((value: string) => void) | null = null;
    let setDeferred: ((value: string) => void) | null = null;

    function DeferredLeaf() {
      const [value, set] = useState("t0");
      setDeferred = set;
      return createElement("span", null, value);
    }

    function UrgentLeaf() {
      const [value, set] = useState("u0");
      setUrgent = set;
      return createElement("span", null, value);
    }

    const items = Array.from({ length: 40 }, (_, index) => {
      if (index === 5) return createElement(DeferredLeaf, { key: index });
      if (index === 38) return createElement(UrgentLeaf, { key: index });
      return createElement("i", { key: index }, ".");
    });

    flushSync(() => root.render(createElement("section", null, items)));
    expect(container.textContent).toContain("t0");
    expect(container.textContent).toContain("u0");

    // Queue a lower-priority transition on child 5, then flush a sync update on child 38.
    transition(() => setDeferred?.("t1"));
    flushSync(() => setUrgent?.("u1"));
    expect(container.textContent).toContain("t0");
    expect(container.textContent).toContain("u1");

    // The skipped transition lane on child 5 must survive complete() and commit.
    await waitForHostTurns();
    expect(container.textContent).toContain("t1");
    expect(container.textContent).toContain("u1");
  });

  it("updates untouched context consumers when a provider changes above a wide parent with a dirty child", () => {
    const Theme = createContext("light");
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let setCount: ((value: number) => void) | null = null;

    function Consumer() {
      return createElement("span", null, readContext(Theme));
    }

    function Counter() {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("b", null, count);
    }

    const wide = createElement(
      "section",
      null,
      Array.from({ length: 40 }, (_, index) => {
        if (index === 10) return createElement(Consumer, { key: index });
        if (index === 38) return createElement(Counter, { key: index });
        return createElement("i", { key: index }, "");
      }),
    );

    flushSync(() =>
      root.render(createElement(Theme, { value: "light" }, wide)),
    );
    expect(container.textContent).toBe("light0");

    // Change provider value AND schedule a state update on child 38 together.
    flushSync(() => {
      setCount?.(1);
      root.render(createElement(Theme, { value: "dark" }, wide));
    });
    expect(container.textContent).toBe("dark1");
  });

  it("reverts to a previously rendered element", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    const firstRow = createElement(
      "li",
      { key: "a" },
      createElement("span", null, "first"),
    );
    const secondRow = createElement(
      "li",
      { key: "a" },
      createElement("span", null, "second"),
    );

    function List({ row }: { row: ReturnType<typeof createElement> }) {
      return createElement("ul", null, row);
    }

    flushSync(() => root.render(createElement(List, { row: firstRow })));
    expect(container.textContent).toBe("first");

    flushSync(() => root.render(createElement(List, { row: secondRow })));
    expect(container.textContent).toBe("second");

    // Reverting to the exact original element/props reference must still update
    // the DOM back to "first".
    flushSync(() => root.render(createElement(List, { row: firstRow })));
    expect(container.textContent).toBe("first");
  });

  it("discards children matched in place when their list changes structure or suspends", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    let resolveGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    let shouldSuspend = false;

    function MaybeSuspend() {
      if (shouldSuspend) readPromise(gate);
      return createElement("b", null, "ok");
    }

    function App({ label, extra }: { label: string; extra: boolean }) {
      return createElement(
        Suspense,
        { fallback: createElement("em", null, "fallback") },
        createElement(
          "div",
          null,
          createElement("span", { key: "s" }, label),
          createElement(MaybeSuspend, { key: "m" }),
          extra ? createElement("i", { key: "e" }, "!") : null,
        ),
      );
    }

    flushSync(() =>
      root.render(createElement(App, { label: "v0", extra: false })),
    );
    expect(container.textContent).toBe("v0ok");

    // The span matches in place before the new trailing child starts the list over.
    flushSync(() =>
      root.render(createElement(App, { label: "v1", extra: true })),
    );
    expect(container.textContent).toBe("v1ok!");

    // The span has an update to commit when MaybeSuspend discards the primary.
    shouldSuspend = true;
    flushSync(() =>
      root.render(createElement(App, { label: "v2", extra: true })),
    );
    expect(container.textContent).toBe("fallback");

    shouldSuspend = false;
    resolveGate();
    await waitForHostTurns();
    expect(container.textContent).toBe("v2ok!");
  });

  it("settles deeply nested fiber trees without stack overflow", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Nested({ depth, value }: { depth: number; value: string }) {
      if (depth === 0) return createElement("span", null, value);
      return createElement(Nested, { depth: depth - 1, value });
    }

    flushSync(() =>
      root.render(createElement(Nested, { depth: 600, value: "a" })),
    );
    expect(container.textContent).toBe("a");

    flushSync(() =>
      root.render(createElement(Nested, { depth: 600, value: "b" })),
    );
    expect(container.textContent).toBe("b");
  });

  it("commits host updates in document order", () => {
    const log: string[] = [];
    const orderedHost: HostConfig<TestElement, TestElement, TestText> = {
      ...host,
      commitUpdate(instance, previousProps, nextProps) {
        host.commitUpdate(instance, previousProps, nextProps, instance.type);
        if (nextProps.id !== undefined) {
          log.push(`${String(nextProps.id)}:${String(nextProps.title)}`);
        }
      },
    };
    const { createRoot, flushSync } = createRenderer(orderedHost);
    const container = new TestElement("root");
    const root = createRoot(container);

    function Comp({
      id,
      title,
      children,
    }: {
      id: string;
      title: string;
      children?: FigNode;
    }) {
      return createElement("item", { id, title }, children);
    }

    function App({ value }: { value: string }) {
      return createElement(
        "section",
        null,
        createElement("item", { id: "a", title: value }),
        createElement(Comp, { id: "b", title: value }),
        createElement(
          "p",
          { id: "p1", title: value },
          createElement("item", { id: "c", title: value }),
          createElement(
            "item",
            { id: "d", title: value },
            createElement("item", { id: "e", title: value }),
          ),
        ),
        createElement(
          Comp,
          { id: "f", title: value },
          createElement("item", { id: "g", title: value }),
        ),
        createElement(
          "p",
          { id: "p2", title: value },
          createElement("item", { id: "h", title: value }),
          createElement(Comp, { id: "i", title: value }),
          createElement("item", { id: "j", title: value }),
        ),
        createElement("item", { id: "k", title: value }),
      );
    }

    flushSync(() => root.render(createElement(App, { value: "old" })));
    log.length = 0;

    flushSync(() => root.render(createElement(App, { value: "new" })));
    expect(log).toEqual([
      "a:new",
      "b:new",
      "p1:new",
      "c:new",
      "d:new",
      "e:new",
      "f:new",
      "g:new",
      "p2:new",
      "h:new",
      "i:new",
      "j:new",
      "k:new",
    ]);
  });

  it("restarts a list in full when a later child no longer matches in place", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const still = (key: string) => createElement("i", { key }, key);
    const kept = ["a", "b", "c"].map(still);
    const show = (...children: FigNode[]) => {
      flushSync(() => root.render(createElement("p", null, children)));
      return container.textContent;
    };

    show(...kept);
    const list = container.childNodes[0] as TestElement;
    const [a, b, c] = list.childNodes;
    // Unchanged elements are left out until the first difference.
    expect(show(kept[0], kept[2], kept[1])).toBe("acb");
    expect(list.childNodes).toEqual([a, c, b]);
    expect(show(kept[0], still("d"))).toBe("ad");
    expect(show(kept[0], still("d"), kept[2])).toBe("adc");
    expect(list.childNodes[0]).toBe(a);
  });

  it("finds every child with work in a wide list", async () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    const setters: Array<(value: string) => void> = [];

    function Row({ index }: { index: number }) {
      const [value, set] = useState(".");
      setters[index] = set;
      return createElement("i", null, value);
    }
    const rows = (count: number) =>
      createElement(
        "ul",
        null,
        Array.from({ length: count }, (_, index) =>
          createElement(Row, { key: index, index }),
        ),
      );
    const text = (count: number, changed: Record<number, string>) =>
      Array.from({ length: count }, (_, i) => changed[i] ?? ".").join("");

    flushSync(() => root.render(rows(60)));
    flushSync(() => {
      for (const index of [50, 3, 3, 41]) setters[index]("x");
    });
    expect(container.textContent).toBe(text(60, { 3: "x", 41: "x", 50: "x" }));

    // Most rows in one lane and another row in a second lane.
    transition(() => {
      for (let index = 0; index < 40; index += 1) setters[index]("y");
    });
    flushSync(() => setters[55]("z"));
    expect(container.textContent).toBe(
      text(60, { 3: "x", 41: "x", 50: "x", 55: "z" }),
    );
    await waitForHostTurns();
    const y = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [i, "y"]),
    );
    expect(container.textContent).toBe(
      text(60, { ...y, 41: "x", 50: "x", 55: "z" }),
    );

    // A row takes its pending work along when it is removed.
    transition(() => {
      setters[59]("gone");
      setters[34]("w");
    });
    flushSync(() => root.render(rows(58)));
    await waitForHostTurns();
    expect(container.textContent).toBe(
      text(58, { ...y, 34: "w", 41: "x", 50: "x", 55: "z" }),
    );
  });

  it("places content that appears in neighboring empty components", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);
    // Letters in a group share a parent component. A dot is an empty one, and
    // a dash is an element without a component.
    function Letter({ value }: { value: string }) {
      if (value === ".") return null;
      return [
        createElement("b", { key: "b" }, value),
        createElement("i", { key: "i" }, value),
      ];
    }
    function Group({ letters }: { letters: string }) {
      return [...letters].map((value, key) =>
        value === "-"
          ? createElement("u", { key }, value)
          : createElement(Letter, { key, value }),
      );
    }
    const render = (...groups: string[]) => {
      flushSync(() =>
        root.render(
          groups.map((letters, key) => createElement(Group, { key, letters })),
        ),
      );
      return container.textContent;
    };

    expect(render("....", "..", "", ".x.", "...")).toBe("xx");
    expect(render("ab.c", "d.", "", "exf", ".g.")).toBe("aabbccddeexxffgg");
    expect(render("....", "..", "", "..f", "...")).toBe("ff");
    expect(render("abcd", "ef", "", "ghf", "ijk")).toBe(
      "aabbccddeeffgghhffiijjkk",
    );
    expect(render("...-", "..", "-..", ".")).toBe("--");
    expect(render("abc-", "de", "-fg", "h")).toBe("aabbcc-ddee-ffgghh");
  });

  // Elements of the first group appear, and those of the second stay empty.
  it.each([
    ["in one list", false],
    ["before another group", true],
  ])(
    "places content in many empty components in linear time (%s)",
    // Other tests that run at the same time can slow down one of the two.
    { retry: 2 },
    (_name, grouped) => {
      const { createRoot, flushSync } = createRenderer(host);
      const Item = ({ shown }: { shown: boolean }) =>
        shown ? createElement("i", null) : null;
      const Group = ({ children }: { children?: FigNode }) => children;
      const fill = (length: number) => {
        const items = (shown: boolean) =>
          Array.from({ length }, (_, key) =>
            createElement(Item, { key, shown }),
          );
        const render = (shown: boolean) =>
          flushSync(() =>
            root.render(
              grouped
                ? [
                    createElement(Group, { key: "a" }, items(shown)),
                    createElement(
                      Group,
                      { key: "b" },
                      items(false),
                      createElement("b", null),
                    ),
                  ]
                : items(shown),
            ),
          );
        const root = createRoot(new TestElement("root"));
        render(false);
        const start = performance.now();
        render(true);
        return performance.now() - start;
      };
      fill(1_000);
      // In turns, and until one is fast enough: other work on the machine can
      // slow down any of them.
      let few = Infinity;
      let many = Infinity;
      for (let round = 0; round < 10 && many >= few * 25; round += 1) {
        few = Math.min(few, fill(1_000));
        many = Math.min(many, fill(8_000));
      }
      // 8 times as many took more than 50 times as long.
      expect(many / few).toBeLessThan(25);
    },
  );
});
