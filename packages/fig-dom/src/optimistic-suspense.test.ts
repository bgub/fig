import {
  createElement,
  readPromise,
  Suspense,
  transition,
  useOptimistic,
} from "@bgub/fig";
import { beforeEach, expect, it } from "vitest";
import { createRoot } from "./index.ts";
import { act } from "./act.ts";
import {
  deferred,
  FakeElement,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";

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

it("reverts an update when the render that applied it was thrown away", async () => {
  let setOptimisticText!: (n: string) => void;
  function App() {
    const [optimistic, set] = useOptimistic("A");
    setOptimisticText = set;
    return h(AsyncText, { text: optimistic });
  }
  const { container, root } = mount();
  await resolveText("A");
  await act(() =>
    root.render(
      h(Suspense, { fallback: h(Text, { text: "Loading..." }) }, h(App, null)),
    ),
  );
  expect(container.textContent).toBe("A");
  const wait = getText("Wait");
  void transition(async () => {
    setOptimisticText("B");
    await wait.promise;
  });
  await waitForHostTurns(10);
  expect(visible(container)).toBe("Loading...");
  await act(() => resolveText("Wait"));
  await waitForHostTurns(10);
  expect(visible(container)).toBe("A");
  await act(() => resolveText("B"));
  expect(visible(container)).toBe("A");
});
