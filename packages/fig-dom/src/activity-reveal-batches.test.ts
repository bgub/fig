import {
  Activity,
  createElement,
  readPromise,
  Suspense,
  useReactive,
  useState,
  useTransition,
} from "@bgub/fig";
import { expect, it } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import { act } from "./act.ts";
import {
  deferred,
  FakeElement,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";
import { requestPaint } from "../../fig-reconciler/src/scheduler.ts";
import { IdleLane, runWithPriority } from "../../fig-reconciler/src/lanes.ts";

function idle(fn: () => void) {
  runWithPriority(IdleLane, fn);
}

installFakeDocument();

const h = createElement;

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

let armed: (() => void) | null = null;
function PauseAfter() {
  const next = armed;
  if (next !== null) {
    armed = null;
    requestPaint();
    queueMicrotask(next);
  }
  return null;
}

for (const [childAlsoUpdated, lane, revealDuringRender] of [
  [false, "idle"],
  [true, "idle"],
  [true, "default"],
  [true, "default", true],
] as const) {
  it(
    "update to a hidden tree is revealed with its batch when its lane is updated again during the render" +
      (childAlsoUpdated ? " (second batch also updates the hidden tree)" : "") +
      (revealDuringRender ? " (reveal in first batch)" : "") +
      ` [${lane}]`,
    async () => {
      const batch = lane === "idle" ? idle : (fn: () => void) => fn();
      let setOuter!: (n: number) => void;
      function Outer() {
        const [step, set] = useState(0);
        setOuter = set;
        return [
          h("span", { key: "o" }, h(Text, { text: `Outer${step}` })),
          h(PauseAfter, { key: "p" }),
          h("span", { key: "s" }, h(Text, { text: `Sibling${step}` })),
        ];
      }
      let setChild!: (n: number) => void;
      function Child() {
        const [step, set] = useState(0);
        setChild = set;
        return h(Text, { text: `Child${step}` });
      }
      let setMode!: (m: "visible" | "hidden") => void;
      function App() {
        const [mode, set] = useState<"visible" | "hidden">("hidden");
        setMode = set;
        return [
          h(Outer, { key: "o" }),
          h(Activity, { key: "a", mode }, h("span", null, h(Child, null))),
        ];
      }
      const { container, root } = mount();
      await act(() => root.render(h(App, null)));
      armed = () =>
        batch(() => {
          setOuter(2);
          if (childAlsoUpdated) setChild(2);
        });
      batch(() => {
        setOuter(1);
        setChild(1);
        if (revealDuringRender) setMode("visible");
      });
      // Wait for the first batch to commit only.
      for (let i = 0; i < 30 && !visible(container).startsWith("Outer1"); i++)
        await waitForHostTurns(1);
      expect(armed).toBe(null);
      if (!revealDuringRender) {
        expect(visible(container)).toBe("Outer1Sibling1");
        flushSync(() => setMode("visible"));
      }
      expect(visible(container)).toBe("Outer1Sibling1Child1");
      await waitForHostTurns(30);
      expect(visible(container)).toBe(
        `Outer2Sibling2Child${childAlsoUpdated ? 2 : 1}`,
      );
      flushSync(() => root.unmount());
    },
  );
}

it("does not reveal a pending transition batch queued while idle on flushSync reveal", async () => {
  let setOuter!: (n: number) => void;
  let setChild!: (n: number) => void;
  let setMode!: (m: "visible" | "hidden") => void;
  let start!: (fn: () => void) => void;
  function Outer() {
    const [step, set] = useState(0);
    setOuter = set;
    return h(Text, { text: `Outer${step}` });
  }
  function Child() {
    const [step, set] = useState(0);
    setChild = set;
    return h(Text, { text: `Child${step}` });
  }
  function App() {
    const [mode, set] = useState<"visible" | "hidden">("hidden");
    const [, startTransition] = useTransition();
    setMode = set;
    start = startTransition;
    return [
      h(Outer, { key: "o" }),
      h(Activity, { key: "a", mode }, h("span", null, h(Child, null))),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  setOuter(1);
  setChild(1);
  start(() => {
    setOuter(2);
    setChild(2);
  });
  for (let i = 0; i < 30 && visible(container) !== "Outer1"; i++)
    await waitForHostTurns(1);
  expect(visible(container)).toBe("Outer1");
  flushSync(() => setMode("visible"));
  expect(visible(container)).toBe("Outer1Child1");
  await waitForHostTurns(30);
  expect(visible(container)).toBe("Outer2Child2");
  flushSync(() => root.unmount());
});

it("rebases a pending transition updater ahead of a sync reveal updater", async () => {
  let setOuter!: (fn: (s: string) => string) => void;
  let setChild!: (fn: (s: string) => string) => void;
  let setMode!: (m: "visible" | "hidden") => void;
  let start!: (fn: () => void) => void;
  function Outer() {
    const [step, set] = useState("0");
    setOuter = set;
    return h(Text, { text: `O:${step}` });
  }
  function Child() {
    const [step, set] = useState("0");
    setChild = set;
    return h(Text, { text: `C:${step}` });
  }
  function App() {
    const [mode, set] = useState<"visible" | "hidden">("hidden");
    const [, startTransition] = useTransition();
    setMode = set;
    start = startTransition;
    return [
      h(Outer, { key: "o" }),
      h(Activity, { key: "a", mode }, h("span", null, h(Child, null))),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  start(() => {
    setOuter((s) => s + "A");
    setChild((s) => s + "A");
  });
  flushSync(() => {
    setOuter((s) => s + "B");
    setChild((s) => s + "B");
    setMode("visible");
  });
  expect(visible(container)).toBe("O:0BC:0B");
  await waitForHostTurns(30);
  expect(visible(container)).toBe("O:0ABC:0AB");
  flushSync(() => root.unmount());
});

it("keeps a still-hidden Activity offscreen when a sibling batch suspends", async () => {
  const p1 = deferred<string>();
  const p2 = deferred<string>();
  let outerRenders = 0;
  let setStep!: (n: number) => void;
  let setHiddenStep!: (n: number) => void;
  let start!: (fn: () => void) => void;
  function Outer() {
    outerRenders += 1;
    const [step, set] = useState(0);
    setStep = set;
    return h(Text, { text: step === 0 ? "Outer0" : readPromise(p1.promise) });
  }
  function HiddenChild() {
    const [step, set] = useState(0);
    setHiddenStep = set;
    return h(Text, { text: step === 0 ? "Hidden0" : readPromise(p2.promise) });
  }
  function App() {
    const [, startTransition] = useTransition();
    start = startTransition;
    return [
      h(Suspense, { key: "o", fallback: "Loading" }, h(Outer, null)),
      h(
        Activity,
        { key: "a", mode: "hidden" },
        h(Suspense, { fallback: "HiddenLoading" }, h(HiddenChild, null)),
      ),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  start(() => {
    setStep(1);
    setHiddenStep(1);
  });
  await waitForHostTurns(10);
  expect(visible(container)).toBe("Outer0");
  const rendersWhileSuspended = outerRenders;
  await waitForHostTurns(10);
  expect(outerRenders).toBe(rendersWhileSuspended);

  await act(() => p1.resolve("Outer1"));
  expect(visible(container)).toBe("Outer1");
  flushSync(() => root.unmount());
});

it("does not let OffscreenLane preempt a pinged foreground lane", async () => {
  const p1 = deferred<string>();
  const p2 = deferred<string>();
  const log: string[] = [];
  let setStep1!: (n: number) => void;
  let setStep2!: (n: number) => void;
  let setHiddenStep!: (n: number) => void;
  let start1!: (fn: () => void) => void;
  let start2!: (fn: () => void) => void;
  function Outer1() {
    const [step, set] = useState(0);
    const [, start] = useTransition();
    setStep1 = set;
    start1 = start;
    const text = step === 0 ? "O1:0" : readPromise(p1.promise);
    log.push(text);
    return h(Text, { text });
  }
  function Outer2() {
    const [step, set] = useState(0);
    const [, start] = useTransition();
    setStep2 = set;
    start2 = start;
    if (step !== 0) log.push("O2:try");
    return h(Text, { text: step === 0 ? "O2:0" : readPromise(p2.promise) });
  }
  function HiddenChild() {
    const [step, set] = useState(0);
    setHiddenStep = set;
    log.push(`H:${step}`);
    return h(Text, { text: `H:${step}` });
  }
  function App() {
    return [
      h(Suspense, { key: "o1", fallback: "L1" }, h(Outer1, null)),
      h(Suspense, { key: "o2", fallback: "L2" }, h(Outer2, null)),
      h(Activity, { key: "a", mode: "hidden" }, h(HiddenChild, null)),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  start1(() => {
    setStep1(1);
    setHiddenStep(1);
  });
  start2(() => setStep2(1));
  await waitForHostTurns(10);
  expect(visible(container)).toBe("O1:0O2:0");

  log.length = 0;
  p1.resolve("O1:1");
  await waitForHostTurns(10);
  // Pinged TransitionLane1 must commit Outer1 first, without a preempting
  // no-op OffscreenLane render or premature retry of still-suspended Outer2.
  expect(visible(container)).toBe("O1:1O2:0");
  expect(log.indexOf("O1:1")).toBe(0);
  expect(log).not.toContain("H:0");
  expect(log).toContain("H:1");
  flushSync(() => root.unmount());
});

it("does not promote a still-hidden sibling Activity when another Activity reveals", async () => {
  const pB = deferred<string>();
  let setOuter!: (n: number) => void;
  let setChildA!: (n: number) => void;
  let setChildB!: (n: number) => void;
  let setModeA!: (m: "visible" | "hidden") => void;
  let start!: (fn: () => void) => void;
  function Outer() {
    const [step, set] = useState(0);
    setOuter = set;
    return h(Text, { text: `Outer${step}` });
  }
  function ChildA() {
    const [step, set] = useState(0);
    setChildA = set;
    return h(Text, { text: `A${step}` });
  }
  function ChildB() {
    const [step, set] = useState(0);
    setChildB = set;
    return h(Text, { text: step === 0 ? "B0" : readPromise(pB.promise) });
  }
  function App() {
    const [modeA, set] = useState<"visible" | "hidden">("hidden");
    const [, startTransition] = useTransition();
    setModeA = set;
    start = startTransition;
    return [
      h(Outer, { key: "o" }),
      h(Activity, { key: "a", mode: modeA }, h("span", null, h(ChildA, null))),
      h(
        Activity,
        { key: "b", mode: "hidden" },
        h("span", null, h(ChildB, null)),
      ),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  start(() => {
    setOuter(1);
    setChildA(1);
    setChildB(1);
  });
  flushSync(() => setModeA("visible"));
  expect(visible(container)).toBe("Outer0A0");
  await waitForHostTurns(30);
  expect(visible(container)).toBe("Outer1A1");
  flushSync(() => root.unmount());
});

it("keeps a batch dispatched from commit-phase effect cleanup out of an earlier reveal", async () => {
  let armedCleanup = false;
  let setOuter!: (n: number) => void;
  let setChild!: (n: number) => void;
  let setMode!: (m: "visible" | "hidden") => void;
  function UnmountingChild() {
    useReactive((signal) => {
      signal.addEventListener("abort", () => {
        if (!armedCleanup) return;
        armedCleanup = false;
        setOuter(2);
        setChild(2);
      });
    }, []);
    return null;
  }
  function Outer() {
    const [step, set] = useState(0);
    setOuter = set;
    return [
      h(Text, { key: "t", text: `Outer${step}` }),
      step === 0 ? h(UnmountingChild, { key: "u" }) : null,
    ];
  }
  function Child() {
    const [step, set] = useState(0);
    setChild = set;
    return h(Text, { text: `Child${step}` });
  }
  function App() {
    const [mode, set] = useState<"visible" | "hidden">("hidden");
    setMode = set;
    return [
      h(Outer, { key: "o" }),
      h(Activity, { key: "a", mode }, h("span", null, h(Child, null))),
    ];
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  armedCleanup = true;
  setOuter(1);
  setChild(1);
  for (let i = 0; i < 30 && visible(container) !== "Outer1"; i++)
    await waitForHostTurns(1);
  expect(armedCleanup).toBe(false);
  expect(visible(container)).toBe("Outer1");
  flushSync(() => setMode("visible"));
  expect(visible(container)).toBe("Outer1Child1");
  await waitForHostTurns(30);
  expect(visible(container)).toBe("Outer2Child2");
  flushSync(() => root.unmount());
});

it("updates an Activity urgently after it became visible inside a hidden one", async () => {
  const { container, root } = mount();
  let setInner: (value: string) => void = () => undefined;
  let setOuter: (value: string) => void = () => undefined;
  function Inner() {
    const [text, set] = useState("a");
    setInner = set;
    return h(Text, { text });
  }
  function Outer() {
    const [text, set] = useState("a");
    setOuter = set;
    return h(Text, { text });
  }
  type Mode = "hidden" | "visible";
  const render = async (outer: Mode, inner: Mode) => {
    flushSync(() =>
      root.render(
        h(
          "main",
          null,
          h(Outer),
          h(Activity, { mode: outer }, h(Activity, { mode: inner }, h(Inner))),
        ),
      ),
    );
    await waitForHostTurns();
  };
  await render("hidden", "hidden");
  await render("hidden", "visible");
  await render("visible", "visible");
  expect(visible(container)).toBe("aa");
  flushSync(() => {
    setInner("b");
    setOuter("b");
  });
  expect(visible(container)).toBe("bb");
  flushSync(() => root.unmount());
});
