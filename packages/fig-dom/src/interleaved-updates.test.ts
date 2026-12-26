import {
  Activity,
  createElement as h,
  readPromise,
  Suspense,
  transition,
  type StateSetter,
  useBeforePaint,
  useState,
} from "@bgub/fig";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRenderer } from "../../fig-reconciler/src/index.ts";
import {
  IdleLane,
  runWithPriority,
  SyncLane,
} from "../../fig-reconciler/src/lanes.ts";
import * as scheduler from "../../fig-reconciler/src/scheduler.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import {
  deferred,
  FakeElement,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";

installFakeDocument();
const roots: FigRoot[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
});

// Yields the concurrent render at its nth check and runs `update` meanwhile.
function yieldAt(check: number, update: () => void): () => boolean {
  let checks = 0;
  let injected = false;
  const shouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (!injected && checks++ === check) {
      injected = true;
      scheduler.requestPaint();
      queueMicrotask(update);
      return true;
    }
    return shouldYield();
  });
  return () => injected;
}

describe("updates that arrive while a render is yielded", () => {
  it("rebases an Idle update onto its own lane when its Activity is revealed", async () => {
    let setShow!: StateSetter<boolean>;
    let setChild!: StateSetter<number>;
    const childCommits: number[] = [];

    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      useBeforePaint(() => {
        childCommits.push(n);
      });
      return h("span", null, n);
    }

    function App() {
      const [show, set] = useState(false);
      setShow = set;
      return h(Activity, { mode: show ? "visible" : "hidden" }, h(Child, null));
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    childCommits.length = 0;

    const injected = yieldAt(3, () => {
      runWithPriority(IdleLane, () => setChild(1));
    });

    setShow(true);
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(container.textContent).toBe("1");
    expect(childCommits).toEqual([0, 0, 1]);
  });

  it("rebases a Sync update onto its own lane when its Activity is revealed", async () => {
    let setShow!: StateSetter<boolean>;
    let setChild!: StateSetter<number>;
    const childCommits: number[] = [];

    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      useBeforePaint(() => {
        childCommits.push(n);
      });
      return h("span", null, n);
    }

    function App() {
      const [show, set] = useState(false);
      setShow = set;
      return h(Activity, { mode: show ? "visible" : "hidden" }, h(Child, null));
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    childCommits.length = 0;

    const injected = yieldAt(3, () => {
      runWithPriority(SyncLane, () => setChild(1));
    });

    transition(() => setShow(true));
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(container.textContent).toBe("1");
    expect(childCommits).toEqual([0, 0, 1]);
  });

  it("does not commit a revealed Activity's Idle update ahead of a transition", async () => {
    let setShow!: StateSetter<boolean>;
    let setChild!: StateSetter<number>;
    let setOther!: StateSetter<number>;
    const events: string[] = [];

    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      useBeforePaint(() => {
        events.push(`child:${n}`);
      });
      return h("span", null, n);
    }

    function Other() {
      const [m, set] = useState(0);
      setOther = set;
      useBeforePaint(() => {
        events.push(`other:${m}`);
      });
      return h("b", null, m);
    }

    const staticOther = h(Other, null);
    function App() {
      const [show, set] = useState(false);
      setShow = set;
      return h(
        "div",
        null,
        h(Activity, { mode: show ? "visible" : "hidden" }, h(Child, null)),
        staticOther,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    events.length = 0;

    const injected = yieldAt(4, () => {
      runWithPriority(IdleLane, () => setChild(1));
      transition(() => setOther(1));
    });

    transition(() => setShow(true));
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(events).toEqual(["child:0", "child:0", "other:1", "child:1"]);
  });

  it("does not re-render an unrelated component or re-run its effects", async () => {
    let setA!: StateSetter<number>;
    let setB!: StateSetter<number>;
    const bCommits: number[] = [];
    const bAborts: number[] = [];

    function CounterA() {
      const [a, set] = useState(0);
      setA = set;
      return h("span", null, a);
    }

    function CounterB() {
      const [b, set] = useState(0);
      setB = set;
      useBeforePaint((signal) => {
        bCommits.push(b);
        signal.addEventListener("abort", () => bAborts.push(b));
      });
      return h("span", null, b);
    }

    const staticA = h(CounterA, null);
    const staticB = h(CounterB, null);
    function App() {
      return h("div", null, staticA, staticB);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    bCommits.length = 0;
    bAborts.length = 0;

    const injected = yieldAt(4, () => {
      setB(1);
    });

    setA(1);
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(container.textContent).toBe("11");
    expect(bCommits).toEqual([1]);
    expect(bAborts).toEqual([0]);
  });

  it("does not reveal a hidden Suspense primary with stale state", async () => {
    const gate = deferred<void>();
    let setA!: StateSetter<number>;
    let setPrimary!: StateSetter<number>;
    const observedSnapshots: string[] = [];
    let gateResolved = false;

    function CounterA() {
      const [a, set] = useState(0);
      setA = set;
      return h("span", null, a);
    }

    function Primary() {
      const [n, set] = useState(0);
      setPrimary = set;
      if (n === 1 && !gateResolved) readPromise(gate.promise);
      useBeforePaint(() => {
        observedSnapshots.push(container.textContent);
      });
      return h("b", null, n);
    }

    const staticA = h(CounterA, null);
    const staticSusp = h(
      Suspense,
      { fallback: h("i", null, "loading") },
      h(Primary, null),
    );
    function App() {
      return h("div", null, staticA, staticSusp);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    expect(container.textContent).toBe("00");

    flushSync(() => setPrimary(1));
    expect(container.textContent).toBe("00loading");
    observedSnapshots.length = 0;

    const injected = yieldAt(4, () => {
      gateResolved = true;
      gate.resolve(undefined);
      setPrimary(2);
    });

    setA(2);
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(container.textContent).toBe("22");
    expect(observedSnapshots).toEqual(["22"]);
  });

  it("does not retry a Suspense primary hidden together with its Activity", async () => {
    const gate = deferred<void>();
    let setHideAndSuspend!: StateSetter<boolean>;
    let setPrimary!: StateSetter<number>;
    const primaryLog: string[] = [];
    let appCommittedHidden = false;

    function Primary({ blocked }: { blocked: boolean }) {
      const [n, set] = useState(0);
      setPrimary = set;
      primaryLog.push(
        `primary(n=${n},blocked=${blocked},afterCommit=${appCommittedHidden})`,
      );
      if (blocked) readPromise(gate.promise);
      return h("span", null, n);
    }

    function App() {
      const [flag, set] = useState(false);
      setHideAndSuspend = set;
      useBeforePaint(() => {
        if (flag) appCommittedHidden = true;
      });
      return h(
        Activity,
        { mode: flag ? "hidden" : "visible" },
        h(
          Suspense,
          { fallback: h("i", null, "loading") },
          h(Primary, { blocked: flag }),
        ),
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));
    primaryLog.length = 0;

    const injected = yieldAt(6, () => {
      setPrimary(1);
    });

    setHideAndSuspend(true);
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(appCommittedHidden).toBe(true);
    const rendersAfterCommit = primaryLog.filter((s) =>
      s.includes("afterCommit=true"),
    );
    expect(rendersAfterCommit).toEqual([]);
    gate.resolve(undefined);
    await waitForHostTurns(10);
  });

  it("does not treat deletion inside a hidden Activity as a reveal", async () => {
    const commitPriorities: string[] = [];
    const renderer = createRenderer<FakeElement, FakeElement, FakeElement>({
      createInstance: (type) => new FakeElement(type),
      createTextInstance: () =>
        new FakeElement("#text") as unknown as FakeElement,
      appendInitialChild: (p, c) => p.appendChild(c),
      insertBefore: (p, c, b) => p.insertBefore(c, b),
      removeChild: (p, c) => p.removeChild(c),
      commitUpdate: () => {},
      commitTextUpdate: () => {},
      hideInstance: () => {},
      unhideInstance: () => {},
      hideTextInstance: () => {},
      unhideTextInstance: () => {},
    });
    renderer.installCommitCoordinator({
      name: "priority-observer",
      commit(ctx) {
        commitPriorities.push(ctx.priority);
        return false;
      },
    });

    let setShowChild!: StateSetter<boolean>;
    let setChild!: StateSetter<number>;

    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      return h("span", null, n);
    }

    function Sibling() {
      return h("b", null, "sib");
    }

    function App() {
      const [showChild, set] = useState(true);
      setShowChild = set;
      return h(
        "div",
        null,
        h(Activity, { mode: "hidden" }, showChild ? h(Child, null) : null),
        h(Sibling, null),
      );
    }

    const container = new FakeElement("root");
    const root = renderer.createRoot(container);
    renderer.flushSync(() => root.render(h(App, null)));
    commitPriorities.length = 0;

    const injected = yieldAt(4, () => {
      runWithPriority(SyncLane, () => setChild(1));
    });

    transition(() => setShowChild(false));
    await waitForHostTurns(20);

    expect(injected()).toBe(true);
    expect(commitPriorities).not.toContain("blocking");
    renderer.flushSync(() => root.unmount());
  });

  it("renders an update behind a Suspense fallback abandoned by an earlier attempt", async () => {
    const unresolved = new Promise<void>(() => {});
    let setOther!: StateSetter<number>;
    let setChild!: StateSetter<number>;
    let setTail!: StateSetter<number>;
    let childSuspended = false;
    let tailRendered = false;
    const snapshots: string[] = [];

    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      useBeforePaint(() => {
        if (n === 1) snapshots.push(container.textContent);
      });
      return h("span", null, `${n};`);
    }
    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      if (n === 10) {
        childSuspended = true;
        readPromise(unresolved);
      }
      return h("span", null, `${n};`);
    }
    function Tail() {
      const [n, set] = useState(0);
      setTail = set;
      if (n === 1) tailRendered = true;
      return h("span", null, `${n};`);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() =>
      root.render([
        h(Other, { key: "o" }),
        h(
          Suspense,
          { key: "s", fallback: h("i", null, "loading") },
          h(Child, null),
        ),
        h(Tail, { key: "t" }),
      ]),
    );

    let stage = 0;
    const shouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (stage === 0 && childSuspended) {
        // Abandon the Idle attempt that was about to hide the boundary.
        stage = 1;
        setTail(1);
        return true;
      }
      if (stage === 1 && tailRendered) {
        stage = 2;
        setOther(1);
        setChild((n) => n + 1);
        return true;
      }
      return shouldYield();
    });

    runWithPriority(IdleLane, () => setChild((n) => n + 10));
    await waitForHostTurns(25);

    expect(stage).toBe(2);
    expect(snapshots[0]).toBe("1;1;1;");
    expect(container.textContent).toBe("1;11;1;");
  });

  it("does not let a deleted component's update hold back other hidden Activities", async () => {
    const gate = deferred<void>();
    let setShowChild!: StateSetter<boolean>;
    let setChild!: StateSetter<number>;
    let setSibling!: StateSetter<number>;
    let setOther!: StateSetter<number>;
    let renderedOther = 0;

    function Sibling() {
      const [n, set] = useState(0);
      setSibling = set;
      if (n === 1) readPromise(gate.promise);
      return h("span", null, n);
    }
    function Child() {
      const [n, set] = useState(0);
      setChild = set;
      return h("span", null, n);
    }
    function Other() {
      const [n, set] = useState(0);
      setOther = set;
      renderedOther = n;
      return h("span", null, n);
    }
    function App() {
      const [showChild, set] = useState(true);
      setShowChild = set;
      return h(
        "div",
        null,
        h(Suspense, { fallback: h("i", null, "loading") }, h(Sibling, null)),
        h(Activity, { mode: "hidden" }, showChild ? h(Child, null) : null),
        h(Activity, { mode: "hidden" }, h(Other, null)),
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    roots.push(root);
    flushSync(() => root.render(h(App, null)));

    const injected = yieldAt(4, () => {
      transition(() => {
        setSibling(1);
        setChild(1);
      });
    });
    setShowChild(false);
    await waitForHostTurns(20);
    expect(injected()).toBe(true);

    // The transition is still suspended on Sibling.
    setOther(42);
    await waitForHostTurns(20);
    expect(renderedOther).toBe(42);

    gate.resolve(undefined);
    await waitForHostTurns(10);
  });
});
