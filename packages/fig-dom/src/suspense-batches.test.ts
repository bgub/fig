import {
  Activity,
  createElement,
  readPromise,
  Suspense,
  transition,
  useActionState,
  useBeforePaint,
  useState,
  useTransition,
} from "@bgub/fig";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import { act } from "./act.ts";
import { deferred, FakeElement, installFakeDocument } from "./test-utils.ts";

import { IdleLane, runWithPriority } from "../../fig-reconciler/src/lanes.ts";
import * as scheduler from "../../fig-reconciler/src/scheduler.ts";

function idle(fn: () => void) {
  runWithPriority(IdleLane, fn);
}

const textCache = new Map<string, ReturnType<typeof deferred<string>>>();
function getText(text: string) {
  let entry = textCache.get(text);
  if (!entry) {
    entry = deferred<string>();
    textCache.set(text, entry);
  }
  return entry;
}
async function resolveText(text: string) {
  getText(text).resolve(text);
  await Promise.resolve();
}
function AsyncText({ text }: { text: string }) {
  readPromise(getText(text).promise);
  return h("span", null, text);
}

installFakeDocument();

const h = createElement;
beforeEach(() => {
  textCache.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

function Text({ text }: { text: string }) {
  return h("span", null, text);
}
// Text of nodes not hidden by a Suspense/Activity display:none.
function visible(node: FakeElement): string {
  let out = "";
  for (const child of node.childNodes as unknown as {
    nodeType: number;
    textContent: string;
    style?: { display?: string };
  }[]) {
    if (child.nodeType === 3) out += child.textContent;
    else if (child.nodeType === 1 && child.style?.display !== "none")
      out += visible(child as unknown as FakeElement);
  }
  return out;
}
function mount() {
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  return { container, root };
}

for (const [firstIsIdle, viaTransition] of [
  [false, false],
  [true, false],
  [false, true],
]) {
  it(`keeps the last committed batch visible during a suspended ${viaTransition ? "transition" : "idle update"} after a ${firstIsIdle ? "same-lane" : "default"} update`, async () => {
    let setChild!: (n: number) => void;
    function Child() {
      const [step, _set] = useState(0);
      setChild = _set;
      return step === 1
        ? h(AsyncText, { text: "C1" })
        : h(Text, { text: `C${step}` });
    }
    let setOuter!: (n: number) => void;
    function Outer() {
      const [step, _set] = useState(0);
      setOuter = _set;
      return step === 0
        ? h(Text, { text: "O0" })
        : h(AsyncText, { text: `O${step}` });
    }
    const { container, root } = mount();
    await act(() =>
      root.render([
        h(
          Suspense,
          { key: "s", fallback: h(Text, { text: "Loading..." }) },
          h(Child, null),
        ),
        h(Outer, { key: "o" }),
      ]),
    );
    await act(() => (firstIsIdle ? idle(() => setChild(1)) : setChild(1)));
    await act(() =>
      (viaTransition ? transition : idle)(() => {
        setChild(0);
        setOuter(1);
      }),
    );
    expect(visible(container)).toBe("Loading...O0");
    await act(() => resolveText("C1"));
    expect(container.textContent).toBe("C1O0");
    await act(() => resolveText("O1"));
    expect(container.textContent).toBe("C0O1");
    flushSync(() => root.unmount());
  });
}

it("clears retired useTransition pending state on Suspense reveal even while DefaultLane is suspended", async () => {
  const blocker = deferred<string>();
  const outer = deferred<string>();
  const runGate = deferred<void>();
  let setBlock!: (v: boolean) => void;
  let setOuter!: (v: boolean) => void;
  let start!: ReturnType<typeof useTransition>[1];

  function Blocker() {
    const [blocked, set] = useState(false);
    setBlock = set;
    if (blocked) readPromise(blocker.promise);
    return h(Text, { text: blocked ? "B1" : "B0" });
  }
  function Inner() {
    const [pending, startTransition] = useTransition();
    start = startTransition;
    return h(Text, { text: pending ? "I:pending" : "I:idle" });
  }
  function Outer() {
    const [loading, set] = useState(false);
    setOuter = set;
    if (loading) readPromise(outer.promise);
    return h(Text, { text: loading ? "O:1" : "O:0" });
  }

  const { container, root } = mount();
  await act(() =>
    root.render([
      h(Suspense, { key: "s", fallback: h(Text, { text: "Loading..." }) }, [
        h(Blocker, { key: "b" }),
        h(Inner, { key: "i" }),
      ]),
      h(Outer, { key: "o" }),
    ]),
  );
  expect(visible(container)).toBe("B0I:idleO:0");

  start(async () => {
    await runGate.promise;
  });
  await act(() => {});
  expect(visible(container)).toBe("B0I:pendingO:0");

  // Suspend DefaultLane on Outer, then hide Suspense via SyncLane so Inner's
  // transition is aborted while DefaultLane stays pending.
  await act(() => setOuter(true));
  flushSync(() => setBlock(true));
  expect(visible(container)).toBe("Loading...O:0");

  await act(() => blocker.resolve("ok"));
  expect(visible(container)).toBe("B1I:idleO:0");

  runGate.resolve();
  await act(() => outer.resolve("ok"));
  expect(visible(container)).toBe("B1I:idleO:1");
  flushSync(() => root.unmount());
});

it("clears retired useActionState pending state on Suspense reveal even while DefaultLane is suspended", async () => {
  const blocker = deferred<string>();
  const outer = deferred<string>();
  const runGate = deferred<void>();
  let setBlock!: (v: boolean) => void;
  let setOuter!: (v: boolean) => void;
  let run!: () => void;

  function Blocker() {
    const [blocked, set] = useState(false);
    setBlock = set;
    if (blocked) readPromise(blocker.promise);
    return h(Text, { text: blocked ? "B1" : "B0" });
  }
  function Inner() {
    const [count, dispatch, pending] = useActionState<number, []>(
      async (prev) => {
        await runGate.promise;
        return prev + 1;
      },
      0,
    );
    run = dispatch;
    return h(Text, { text: `A:${count}:${pending ? "pending" : "idle"}` });
  }
  function Outer() {
    const [loading, set] = useState(false);
    setOuter = set;
    if (loading) readPromise(outer.promise);
    return h(Text, { text: loading ? "O:1" : "O:0" });
  }

  const { container, root } = mount();
  await act(() =>
    root.render([
      h(Suspense, { key: "s", fallback: h(Text, { text: "Loading..." }) }, [
        h(Blocker, { key: "b" }),
        h(Inner, { key: "i" }),
      ]),
      h(Outer, { key: "o" }),
    ]),
  );
  expect(visible(container)).toBe("B0A:0:idleO:0");

  run();
  await act(() => {});
  expect(visible(container)).toBe("B0A:0:pendingO:0");

  await act(() => setOuter(true));
  flushSync(() => setBlock(true));
  expect(visible(container)).toBe("Loading...O:0");

  await act(() => blocker.resolve("ok"));
  expect(visible(container)).toBe("B1A:0:idleO:0");

  runGate.resolve();
  await act(() => outer.resolve("ok"));
  expect(visible(container)).toBe("B1A:0:idleO:1");
  flushSync(() => root.unmount());
});

for (const revealMode of ["default", "idle"] as const) {
  it(`does not tear when a pre-fallback transition commits before a ${revealMode} reveal`, async () => {
    const setters: ((fn: (n: number) => number) => void)[] = [];
    const seen: string[] = [];
    const { container, root } = mount();

    function Counter({ id, gateMax }: { id: number; gateMax?: number }) {
      const [n, setN] = useState(0);
      setters[id] = setN;
      if (gateMax !== undefined && n >= 1 && n <= gateMax) {
        readPromise(getText(`gate:${id}:${n}`).promise);
      }
      useBeforePaint(() => {
        seen.push(visible(container));
      });
      return h("span", null, `${n}`);
    }

    await act(() =>
      root.render([
        h(Counter, { key: "outer", id: 0 }),
        h(
          Suspense,
          { key: "s", fallback: h("span", null, "F") },
          h(Counter, { key: "inner", id: 1, gateMax: 2 }),
        ),
      ]),
    );
    seen.length = 0;

    // 1. Transition queues +1 on both counters while Suspense is visible;
    //    inner suspends at 1, so the transition stays pending on both fibers.
    await act(() =>
      transition(() => {
        for (const set of setters) set((n) => n + 1);
      }),
    );

    // 2. Default queues +1 on both counters; outer commits 1, inner suspends
    //    at 1 and hides behind the fallback. Then the transition commits outer=2
    //    while inner stays suspended at 2 behind the fallback.
    await act(() => {
      for (const set of setters) set((n) => n + 1);
    });
    expect(visible(container)).toBe("2F");

    // 3. A third update advances both counters past the gated values and reveals
    //    inner. Inner must include the committed transition update (3,3), never (3,2).
    const step = () => {
      for (const set of setters) set((n) => n + 1);
    };
    await act(() => (revealMode === "idle" ? idle(step) : step()));

    expect(visible(container)).toBe("33");
    expect(seen.length).toBeGreaterThan(0);
    for (const frame of seen) {
      if (frame.includes("F")) continue;
      expect(frame[0]).toBe(frame[1]);
    }
    flushSync(() => root.unmount());
  });
}

it("retries a Suspense fallback when a pending hidden Activity batch resolves on an outer sibling", async () => {
  for (const suspenseInsideActivity of [true, false]) {
    textCache.clear();
    let setOuter!: (n: number) => void;
    let setStep!: (u: number | ((n: number) => number)) => void;
    let setHidden!: (v: boolean) => void;
    const { container, root } = mount();

    function Outer() {
      const [n, set] = useState(0);
      setOuter = set;
      return h(AsyncText, { text: `O${n}` });
    }
    function Child() {
      const [step, set] = useState(0);
      setStep = set;
      return step === 1
        ? h(AsyncText, { text: "Async1" })
        : h(Text, { text: `S${step}` });
    }
    function App() {
      const [hidden, set] = useState(false);
      setHidden = set;
      const body = suspenseInsideActivity
        ? h(
            Activity,
            { mode: hidden ? "hidden" : "visible" },
            h(Suspense, { fallback: h(Text, { text: "Loading" }) }, h(Child)),
          )
        : h(
            Suspense,
            { fallback: h(Text, { text: "Loading" }) },
            h(Activity, { mode: hidden ? "hidden" : "visible" }, h(Child)),
          );
      return [h(Outer, { key: "o" }), h("div", { key: "b" }, body)];
    }

    await resolveText("O0");
    await act(() => root.render(h(App)));
    await act(() => setHidden(true));
    expect(visible(container)).toBe("O0");

    // Idle batch suspends Outer on O1 and queues +1 on hidden Child.
    idle(() => {
      setStep((n) => n + 1);
      setOuter(1);
    });
    // Urgent reveal + +1 skips the pending Idle batch, hits step=1, and falls back.
    flushSync(() => {
      setStep((n) => n + 1);
      setHidden(false);
    });
    expect(visible(container)).toBe("O0Loading");

    // Resolving Outer's Idle batch retries Suspense so Child advances to S2 atomically.
    await act(() => resolveText("O1"));
    expect(visible(container)).toBe("O1S2");
    flushSync(() => root.unmount());
  }
});

it("retries a Suspense fallback when a pre-fallback Idle batch unblocks the primary", async () => {
  let setOuter!: (n: number) => void;
  let setStep!: (u: number | ((n: number) => number)) => void;
  const { container, root } = mount();

  function Outer() {
    const [n, set] = useState(0);
    setOuter = set;
    return h(AsyncText, { text: `O${n}` });
  }
  function Child() {
    const [step, set] = useState(0);
    setStep = set;
    return step === 1
      ? h(AsyncText, { text: "Async1" })
      : h(Text, { text: `S${step}` });
  }

  await resolveText("O0");
  await act(() =>
    root.render([
      h(Outer, { key: "o" }),
      h(
        Suspense,
        { key: "s", fallback: h(Text, { text: "Loading" }) },
        h(Child),
      ),
    ]),
  );
  expect(visible(container)).toBe("O0S0");

  // Pending Idle batch suspends on Outer and queues +1 on Child.
  await act(() =>
    idle(() => {
      setOuter(1);
      setStep((n) => n + 1);
    }),
  );
  // Sync +1 skips the pending Idle batch, hits suspended S1, and shows fallback.
  flushSync(() => setStep((n) => n + 1));
  expect(visible(container)).toBe("O0Loading");

  // Resolving Outer commits O1 and retries Suspense so Child advances to S2.
  await act(() => resolveText("O1"));
  expect(visible(container)).toBe("O1S2");
  flushSync(() => root.unmount());
});

it("does not resurrect DefaultLane or spuriously retry Suspense from nested hidden Activity updates", async () => {
  let setOuter!: (n: number) => void;
  let setHiddenCount!: (fn: (n: number) => number) => void;
  let setBlock!: (v: boolean) => void;
  let blockerRenders = 0;
  const { container, root } = mount();

  function Outer() {
    const [n, set] = useState(0);
    setOuter = set;
    return h(AsyncText, { text: `O${n}` });
  }
  function Blocker() {
    const [block, set] = useState(false);
    setBlock = set;
    blockerRenders += 1;
    if (block) readPromise(getText("Blocked").promise);
    return h(Text, { text: "Ready" });
  }
  function HiddenChild() {
    const [n, set] = useState(0);
    setHiddenCount = set;
    return h(Text, { text: `H${n}` });
  }

  await resolveText("O0");
  await act(() =>
    root.render([
      h(Outer, { key: "o" }),
      h(
        Suspense,
        { key: "s", fallback: h(Text, { text: "Loading" }) },
        h(Blocker),
        h(Activity, { mode: "hidden" }, h(HiddenChild)),
      ),
    ]),
  );
  expect(visible(container)).toBe("O0Ready");

  // 1. Interleaved DefaultLane update on nested hidden Activity must not
  //    resurrect DefaultLane and trigger a spurious second Blocker render.
  blockerRenders = 0;
  let yielded = false;
  const origShouldYield = scheduler.shouldYieldToHost;
  vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
    if (!yielded) {
      yielded = true;
      setHiddenCount((n) => n + 1);
      return true;
    }
    return origShouldYield();
  });
  await act(() => setBlock(true));
  vi.restoreAllMocks();
  expect(visible(container)).toBe("O0Loading");
  expect(blockerRenders).toBe(1);

  // 2. An unrelated Idle batch updating Outer + HiddenChild must not
  //    spuriously retry Blocker when Outer resolves.
  await act(() => setBlock(false));
  expect(visible(container)).toBe("O0Ready");
  blockerRenders = 0;
  await act(() =>
    idle(() => {
      setOuter(1);
      setHiddenCount((n) => n + 1);
    }),
  );
  flushSync(() => setBlock(true));
  expect(visible(container)).toBe("O0Loading");
  expect(blockerRenders).toBe(1);

  await act(() => resolveText("O1"));
  expect(visible(container)).toBe("O1Loading");
  expect(blockerRenders).toBe(1);
  flushSync(() => root.unmount());
});

it("does not eagerly retry Suspense at visible priority when hidden inside an outer hidden Activity", async () => {
  let setOuter!: (n: number) => void;
  let setHidden!: (v: boolean) => void;
  let setStep!: (u: number | ((n: number) => number)) => void;
  let childRenders = 0;
  const { container, root } = mount();

  function Outer() {
    const [n, set] = useState(0);
    setOuter = set;
    return h(AsyncText, { text: `O${n}` });
  }
  function Child() {
    const [step, set] = useState(0);
    setStep = set;
    childRenders += 1;
    return step === 1
      ? h(AsyncText, { text: "Async1" })
      : h(Text, { text: `S${step}` });
  }
  function App() {
    const [hidden, set] = useState(false);
    setHidden = set;
    return [
      h(Outer, { key: "o" }),
      h(
        Activity,
        { key: "a", mode: hidden ? "hidden" : "visible" },
        h(Suspense, { fallback: h(Text, { text: "Loading" }) }, h(Child)),
      ),
    ];
  }

  await resolveText("O0");
  await act(() => root.render(h(App)));
  expect(visible(container)).toBe("O0S0");

  // Pending Idle batch on Outer + Child, then hide outer Activity while Child
  // also suspends on step=1 in the same commit.
  await act(() =>
    idle(() => {
      setOuter(1);
      setStep((n) => n + 1);
    }),
  );
  flushSync(() => {
    setHidden(true);
    setStep((n) => n + 1);
  });
  expect(visible(container)).toBe("O0");
  const rendersAfterHide = childRenders;

  // Resolving Outer commits O1 without eagerly retrying the hidden Suspense
  // primary at visible priority; revealing Activity later commits S2.
  await act(() => resolveText("O1"));
  expect(visible(container)).toBe("O1");
  expect(childRenders).toBe(rendersAfterHide);

  await act(() => setHidden(false));
  expect(visible(container)).toBe("O1S2");
  flushSync(() => root.unmount());
});

for (const mode of ["transition", "idle"] as const) {
  it(`retries Suspense when an interleaved ${mode} update arrives on a child inside a revealing Activity`, async () => {
    let setHidden!: (v: boolean) => void;
    let setStep!: (u: number | ((n: number) => number)) => void;
    const { container, root } = mount();

    function Child() {
      const [step, set] = useState(0);
      setStep = set;
      return step === 1
        ? h(AsyncText, { text: "Async1" })
        : h(Text, { text: `S${step}` });
    }
    function App() {
      const [hidden, set] = useState(true);
      setHidden = set;
      return h(
        Activity,
        { mode: hidden ? "hidden" : "visible" },
        h(Suspense, { fallback: h(Text, { text: "Loading" }) }, h(Child)),
      );
    }

    await act(() => root.render(h(App)));
    expect(visible(container)).toBe("");

    let yielded = false;
    const origShouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (!yielded) {
        yielded = true;
        const schedule = () => setStep((n) => n + 1);
        if (mode === "transition") transition(schedule);
        else idle(schedule);
        return true;
      }
      return origShouldYield();
    });

    await act(() => {
      setHidden(false);
      setStep((n) => n + 1);
    });
    vi.restoreAllMocks();
    expect(visible(container)).toBe("S2");
    flushSync(() => root.unmount());
  });
}

it("applies a pre-fallback transition update on the reveal commit without a stale frame", async () => {
  let setCount!: (fn: (n: number) => number) => void;
  let setBlock!: (v: boolean) => void;
  const blocker = deferred<string>();
  const seen: string[] = [];
  const { container, root } = mount();

  function Counter() {
    const [n, setN] = useState(0);
    setCount = setN;
    useBeforePaint(() => {
      seen.push(visible(container));
    });
    return h("span", null, `C${n}`);
  }
  function Blocker() {
    const [blocked, set] = useState(false);
    setBlock = set;
    if (blocked) readPromise(blocker.promise);
    return h("span", null, blocked ? "B1" : "B0");
  }

  await act(() =>
    root.render(
      h(Suspense, { fallback: h("span", null, "Loading") }, [
        h(Blocker, { key: "b" }),
        h(Counter, { key: "c" }),
      ]),
    ),
  );
  expect(visible(container)).toBe("B0C0");

  // Queue a transition update on Counter and a default fallback trigger on Blocker
  // in the same turn so DefaultLane hides the primary before TransitionLane commits.
  await act(() => {
    transition(() => setCount((n) => n + 1));
    setBlock(true);
  });
  expect(visible(container)).toBe("Loading");

  seen.length = 0;
  await act(() => blocker.resolve("ok"));
  expect(visible(container)).toBe("B1C1");
  expect(seen).toEqual(["B1C1"]);
  flushSync(() => root.unmount());
});

it("keeps repeated hide/reveal cycles consistent while a transition stays suspended elsewhere", async () => {
  const outerGate = deferred<string>();
  const blocker1 = deferred<string>();
  const blocker2 = deferred<string>();
  let setOuter!: (fn: (n: number) => number) => void;
  let setInner!: (fn: (n: number) => number) => void;
  let setBlock!: (n: number) => void;
  const seen: string[] = [];
  const { container, root } = mount();

  function Outer() {
    const [n, setN] = useState(0);
    setOuter = setN;
    if (n === 1) readPromise(outerGate.promise);
    return h("span", null, `O${n}`);
  }
  function Blocker() {
    const [b, set] = useState(0);
    setBlock = set;
    if (b === 1) readPromise(blocker1.promise);
    if (b === 2) readPromise(blocker2.promise);
    return h("span", null, `B${b}`);
  }
  function Inner() {
    const [n, setN] = useState(0);
    setInner = setN;
    useBeforePaint(() => {
      seen.push(visible(container));
    });
    return h("span", null, `I${n}`);
  }

  await act(() =>
    root.render([
      h(Suspense, { key: "o", fallback: h("span", null, "OF") }, h(Outer)),
      h(Suspense, { key: "i", fallback: h("span", null, "IF") }, [
        h(Blocker, { key: "b" }),
        h(Inner, { key: "c" }),
      ]),
    ]),
  );
  expect(visible(container)).toBe("O0B0I0");

  // Transition suspends on Outer while Inner is visible.
  await act(() =>
    transition(() => {
      setOuter((n) => n + 1);
      setInner((n) => n + 1);
    }),
  );
  expect(visible(container)).toBe("O0B0I0");

  // Hide and reveal Inner twice while Outer's transition is still suspended.
  await act(() => setBlock(1));
  expect(visible(container)).toBe("O0IF");
  await act(() => blocker1.resolve("ok"));
  expect(visible(container)).toBe("O0B1I0");

  await act(() => setBlock(2));
  expect(visible(container)).toBe("O0IF");

  // Now resolve Outer's transition while Inner is hidden, then reveal Inner.
  await act(() => outerGate.resolve("ok"));
  expect(visible(container)).toBe("O1IF");
  seen.length = 0;
  await act(() => blocker2.resolve("ok"));
  expect(visible(container)).toBe("O1B2I1");
  expect(seen).toEqual(["O1B2I1"]);
  flushSync(() => root.unmount());
});

it("releases settled useTransition pending decrements when a Suspense primary hides", async () => {
  const outerGate = deferred<string>();
  const blocker = deferred<string>();
  let setOuter!: (v: number) => void;
  let setBlock!: (v: boolean) => void;
  let start!: ReturnType<typeof useTransition>[1];
  const seen: string[] = [];
  const { container, root } = mount();

  function Outer() {
    const [n, setN] = useState(0);
    setOuter = setN;
    if (n === 1) readPromise(outerGate.promise);
    return h("span", null, `O${n}`);
  }
  function Blocker() {
    const [blocked, set] = useState(false);
    setBlock = set;
    if (blocked) readPromise(blocker.promise);
    return h("span", null, blocked ? "B1" : "B0");
  }
  function Inner() {
    const [pending, startTransition] = useTransition();
    start = startTransition;
    useBeforePaint(() => {
      seen.push(visible(container));
    });
    return h("span", null, pending ? "P1" : "P0");
  }

  await act(() =>
    root.render([
      h(Suspense, { key: "o", fallback: h("span", null, "OF") }, h(Outer)),
      h(Suspense, { key: "i", fallback: h("span", null, "IF") }, [
        h(Blocker, { key: "b" }),
        h(Inner, { key: "c" }),
      ]),
    ]),
  );
  expect(visible(container)).toBe("O0B0P0");

  // Synchronous transition callback settles immediately (queuing -1 on TransitionLane)
  // while Outer suspends on that TransitionLane.
  await act(() => {
    start(() => setOuter(1));
  });
  expect(visible(container)).toBe("O0B0P1");

  // Hide Inner behind Suspense fallback, then resolve Outer so TransitionLane commits.
  await act(() => setBlock(true));
  expect(visible(container)).toBe("O0IF");
  await act(() => outerGate.resolve("ok"));
  expect(visible(container)).toBe("O1IF");

  seen.length = 0;
  await act(() => blocker.resolve("ok"));
  expect(visible(container)).toBe("O1B1P0");
  expect(seen).toEqual(["O1B1P0"]);
  flushSync(() => root.unmount());
});

it("tracks inner Suspense updates when an outer Activity hides in the same commit", async () => {
  const setters: ((fn: (n: number) => number) => void)[] = [];
  let setHidden!: (v: boolean) => void;
  const seen: string[] = [];
  const { container, root } = mount();

  function Counter({ id, gateAt }: { id: number; gateAt?: number }) {
    const [n, setN] = useState(0);
    setters[id] = setN;
    if (gateAt !== undefined && n === gateAt) {
      readPromise(getText(`act-gate:${id}:${n}`).promise);
    }
    useBeforePaint(() => {
      seen.push(visible(container));
    });
    return h("span", null, `${n}`);
  }
  function App() {
    const [hidden, set] = useState(false);
    setHidden = set;
    return [
      h(Counter, { key: "outer", id: 0 }),
      h(
        Activity,
        { key: "act", mode: hidden ? "hidden" : "visible" },
        h(
          Suspense,
          { fallback: h("span", null, "F") },
          h(Counter, { key: "inner", id: 1, gateAt: 1 }),
        ),
      ),
    ];
  }

  await act(() => root.render(h(App)));
  seen.length = 0;

  await act(() =>
    transition(() => {
      for (const set of setters) set((n) => n + 1);
    }),
  );
  await act(() => {
    setHidden(true);
    for (const set of setters) set((n) => n + 1);
  });
  expect(visible(container)).toBe("2");

  seen.length = 0;
  await act(() => {
    setHidden(false);
    for (const set of setters) set((n) => n + 1);
  });
  expect(visible(container)).toBe("33");
  expect(seen.length).toBeGreaterThan(0);
  for (const frame of seen) {
    if (frame.includes("F")) continue;
    expect(frame[0]).toBe(frame[1]);
  }
  flushSync(() => root.unmount());
});

it("preserves hidden Activity batch markers when revealing into a Suspense fallback", async () => {
  const outerGate = deferred<string>();
  const blocker = deferred<string>();
  let setOuter!: (fn: (n: number) => number) => void;
  let setInner!: (fn: (n: number) => number) => void;
  let setHidden!: (v: boolean) => void;
  let setBlock!: (v: boolean) => void;
  const { container, root } = mount();

  function Outer() {
    const [n, setN] = useState(0);
    setOuter = setN;
    if (n === 1) readPromise(outerGate.promise);
    return h("span", null, `O${n}`);
  }
  function Inner() {
    const [n, setN] = useState(0);
    setInner = setN;
    return h("span", null, `I${n}`);
  }
  function Blocker() {
    const [blocked, set] = useState(false);
    setBlock = set;
    if (blocked) readPromise(blocker.promise);
    return h("span", null, blocked ? "B1" : "B0");
  }
  function App() {
    const [hidden, set] = useState(true);
    setHidden = set;
    return [
      h(Suspense, { key: "o", fallback: h("span", null, "OF") }, h(Outer)),
      h(
        Activity,
        { key: "a", mode: hidden ? "hidden" : "visible" },
        h(Suspense, { fallback: h("span", null, "IF") }, [
          h(Inner, { key: "i" }),
          h(Blocker, { key: "b" }),
        ]),
      ),
    ];
  }

  await act(() => root.render(h(App)));
  expect(visible(container)).toBe("O0");

  // Queue a transition while Activity is hidden; Outer suspends on TransitionLane.
  await act(() =>
    transition(() => {
      setOuter((n) => n + 1);
      setInner((n) => n + 1);
    }),
  );

  // Reveal Activity and trigger inner Suspense fallback in the same sync commit.
  flushSync(() => {
    setHidden(false);
    setBlock(true);
  });
  expect(visible(container)).toBe("O0IF");

  // Resolving Blocker while Outer is still suspended must keep Inner at I0, not tear to O0I1B1.
  await act(() => blocker.resolve("ok"));
  expect(visible(container)).toBe("O0I0B1");

  // Resolving Outer commits the transition cleanly across both counters.
  await act(() => outerGate.resolve("ok"));
  expect(visible(container)).toBe("O1I1B1");
  flushSync(() => root.unmount());
});
