import { Activity, createElement, useState, useTransition } from "@bgub/fig";
import { expect, it } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import { act } from "./act.ts";
import {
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
