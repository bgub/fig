import {
  createElement,
  readPromise,
  Suspense,
  transition,
  useActionState,
  useState,
  useTransition,
} from "@bgub/fig";
import { beforeEach, expect, it } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import { act } from "./act.ts";
import { deferred, FakeElement, installFakeDocument } from "./test-utils.ts";

import { IdleLane, runWithPriority } from "../../fig-reconciler/src/lanes.ts";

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
