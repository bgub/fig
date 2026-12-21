// @vitest-environment happy-dom
import {
  Activity,
  createElement as h,
  transition,
  ViewTransition,
  type ViewTransitionEvent,
} from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import { enableViewTransitions } from "./view-transitions.ts";
import { act } from "./act.ts";
import { waitForHostTurns } from "./test-utils.ts";

enableViewTransitions();

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.head.replaceChildren();
  document.body.replaceChildren();
});

type Start = (input: (() => void) | { update: () => void }) => {
  ready: Promise<void>;
  finished: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition(): void;
};
const doc = document as unknown as { startViewTransition?: Start };
let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});
function mockStart() {
  const previous = doc.startViewTransition;
  const previousRect = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "getBoundingClientRect",
  )!;
  Element.prototype.getBoundingClientRect = function () {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 100,
      bottom: 50,
      width: 100,
      height: 50,
      toJSON: () => ({}),
    } as DOMRect;
  };
  doc.startViewTransition = (input) => {
    const update = typeof input === "function" ? input : input.update;
    update();
    const updateCallbackDone = Promise.resolve();
    return {
      ready: updateCallbackDone,
      finished: updateCallbackDone,
      updateCallbackDone,
      skipTransition() {},
    };
  };
  restore = () => {
    doc.startViewTransition = previous;
    Object.defineProperty(
      Element.prototype,
      "getBoundingClientRect",
      previousRect,
    );
  };
}
function mountVT() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}

function phases() {
  const calls: string[] = [];
  const cb =
    (label: string) =>
    (event: ViewTransitionEvent): undefined => {
      calls.push(`${label}:${event.phase}`);
    };
  return { calls, cb };
}

it("does not fire exit for a hidden ViewTransition replaced as its parent reveals", async () => {
  mockStart();
  const p = phases();
  const App = ({ mode, id }: { mode: "visible" | "hidden"; id: number }) =>
    h(
      Activity,
      { mode },
      h(
        ViewTransition,
        { key: id, onTransition: p.cb(`item${id}`) },
        h("div", null, `Item ${id}`),
      ),
    );
  const { root } = mountVT();
  await act(() => root.render(h(App, { mode: "hidden", id: 1 })));
  await act(() =>
    transition(() => root.render(h(App, { mode: "visible", id: 2 }))),
  );
  await waitForHostTurns(10);
  expect(p.calls).toEqual(["item2:enter"]);
});
