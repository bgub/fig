import {
  createElement,
  readPromise,
  Suspense,
  transition,
  useState,
} from "@bgub/fig";
import { beforeEach, expect, it } from "vitest";
import { createRoot } from "./index.ts";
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
  });
}
