// @vitest-environment happy-dom
import {
  createElement as h,
  type FigNode,
  transition,
  ViewTransition,
} from "@bgub/fig";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import { enableViewTransitions } from "./view-transitions.ts";

enableViewTransitions();

type Update = () => void;
const mockDocument = document as unknown as {
  startViewTransition?: (update: Update) => {
    finished: Promise<void>;
    ready: Promise<void>;
  };
};
const rowHeight = 100;

let container: HTMLElement;
let root: FigRoot;
let events: string[];
let named: string[][];
let rootName: string | null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  events = [];
  named = [];
  rootName = null;
  const names = () =>
    [...container.querySelectorAll<HTMLElement>("section")]
      .filter((element) => element.style.viewTransitionName)
      .map((element) => element.id);
  mockDocument.startViewTransition = (update) => {
    named.push(names());
    update();
    named.push(names());
    rootName = document.documentElement.style.viewTransitionName;
    return { finished: Promise.resolve(), ready: Promise.resolve() };
  };
  // happy-dom has no layout: stack the rows in document order.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const rows = [...container.querySelectorAll("section, p")];
      return new DOMRect(0, rows.indexOf(this) * rowHeight, 100, 50);
    },
  );
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  delete mockDocument.startViewTransition;
  vi.restoreAllMocks();
});

const card = (id: string, enter?: string) =>
  h(
    ViewTransition,
    {
      enter,
      key: id,
      name: id,
      onTransition: ({ phase }) => void events.push(`${id}:${phase}`),
    },
    h("section", { id }, id),
  );
const plain = h("p", { key: "plain" }, "plain");

async function change(from: FigNode[], to: FigNode[]) {
  await act(() => root.render(h("main", null, ...from)));
  await act(() => transition(() => root.render(h("main", null, ...to))));
  events.sort();
}

it("slides the cards that an inserted card pushes away", async () => {
  await change([card("a"), card("b")], [card("a"), card("new"), card("b")]);
  expect(events).toEqual(["b:update", "new:enter"]);
  expect(named).toEqual([
    ["a", "b"],
    ["new", "b"],
  ]);
});

it("slides cards inside untouched elements", async () => {
  const row = (id: string) => h("article", { key: id }, card(id));
  const a = row("a");
  await change([a], [row("new"), a]);
  expect(events).toEqual(["a:update", "new:enter"]);
});

it.each([
  ["a plain element", plain],
  ['a card with enter="none"', card("quiet", "none")],
])("slides cards that %s pushes away", async (_, inserted) => {
  await change([card("a")], [inserted, card("a")]);
  expect(events).toEqual(["a:update"]);
  expect(rootName).not.toBe("none");
});

it.each([
  ["inserting a plain element", [card("a")], [card("a"), plain]],
  ["removing a plain element", [card("a"), plain], [card("a")]],
  [
    'inserting a card with enter="none"',
    [card("a")],
    [card("a"), card("quiet", "none")],
  ],
])("does not fade the page when %s moves nothing", async (_, from, to) => {
  await change(from, to);
  expect(events).toEqual([]);
  expect(named).toEqual([["a"], []]);
  expect(rootName).toBe("none");
});

it("names only cards within a screen of the viewport", async () => {
  const ids = Array.from({ length: 60 }, (_, index) => `c${index}`);
  const cards = ids.map((id) => card(id));
  await change(cards, [card("new"), ...cards]);

  const visible = Math.floor(window.innerHeight / rowHeight) + 1;
  const near = Math.floor((2 * window.innerHeight) / rowHeight) + 1;
  expect(named[0]).toEqual(ids.slice(0, near));
  // One card leaves the viewport while it slides.
  expect(named[1]).toEqual(["new", ...ids.slice(0, visible)]);
});

it("still shows a card that jumps in from far away", async () => {
  const cards = Array.from({ length: 60 }, (_, index) => card(`c${index}`));
  await change(cards, [cards[59], ...cards.slice(0, 59)]);
  expect(named[0]).not.toContain("c59");
  expect(named[1]).toContain("c59");
  expect(events).toContain("c59:update");
});
