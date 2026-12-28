// @vitest-environment happy-dom
import {
  Activity,
  createElement as h,
  type FigNode,
  transition,
  ViewTransition,
} from "@bgub/fig";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "./act.ts";
import { createPortal, createRoot, type FigRoot, flushSync } from "./index.ts";
import { enableViewTransitions } from "./view-transitions.ts";

enableViewTransitions();

type Update = () => void;
const mockDocument = document as unknown as {
  startViewTransition?: (update: Update) => {
    finished: Promise<void>;
    ready: Promise<void>;
    skipTransition(): void;
  };
};
const rowHeight = 100;

let container: HTMLElement;
let root: FigRoot;
let events: string[];
let named: string[][];
let pageFades: boolean;
let skipped: boolean;
let finish: () => void;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  events = [];
  named = [];
  pageFades = false;
  skipped = false;
  finish = () => {};
  const names = () =>
    [...container.querySelectorAll<HTMLElement>("section")]
      .filter((element) => element.style.viewTransitionName)
      .map((element) => element.id);
  mockDocument.startViewTransition = (update) => {
    named.push(names());
    update();
    named.push(names());
    pageFades = document.documentElement.style.viewTransitionName !== "none";
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const skipTransition = () => {
      skipped = true;
      finish();
    };
    return { finished, ready: Promise.resolve(), skipTransition };
  };
  // happy-dom has no layout: stack the rows in document order.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.style.display === "none") return new DOMRect();
      const rows = [...container.querySelectorAll("section, p")];
      const height = this.id === "grows" && rows[0] === this ? 200 : 50;
      return new DOMRect(0, rows.indexOf(this) * rowHeight, 100, height);
    },
  );
});

afterEach(() => {
  finish();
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
  expect(pageFades).toBe(true);
  expect(skipped).toBe(false);
});

it.each([
  ["inserting a plain element", [card("a")], [card("a"), plain]],
  ["removing a plain element", [card("a"), plain], [card("a")]],
  [
    'inserting a card with enter="none"',
    [card("a")],
    [card("a"), card("quiet", "none")],
  ],
])("skips the animation when %s moves nothing", async (_, from, to) => {
  await change(from, to);
  expect(events).toEqual([]);
  expect(named).toEqual([["a"], []]);
  expect(skipped).toBe(true);

  // The next transition does not wait for it.
  await act(() => transition(() => root.render(h("main", null, card("next")))));
  expect(container.textContent).toBe("next");
});

it("does not start a transition for a portal, which pushes nothing", async () => {
  const a = card("a");
  await change([a], [createPortal("modal", document.body, "modal"), a]);
  expect(document.body.textContent).toContain("modal");
  expect(named).toEqual([]);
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

it.each([
  ["keeps the page still around", "same", false],
  ["fades the page around", "grows", true],
])("%s a far card that jumps in", async (_, id, fades) => {
  const cards = Array.from({ length: 60 }, (_, index) => card(`c${index}`));
  const far = card(id);
  await change([...cards, far], [far, ...cards]);
  expect(named[0]).not.toContain(id);
  expect(named[1]).toContain(id);
  expect(pageFades).toBe(fades);
});

it("does not animate far content that hides", async () => {
  const cards = Array.from({ length: 60 }, (_, index) => card(`c${index}`));
  const far = (mode: "hidden" | "visible") =>
    h(Activity, { key: "far", mode }, card("far"));
  await change([...cards, far("visible")], [...cards, far("hidden")]);
  expect(events).toEqual([]);
});
