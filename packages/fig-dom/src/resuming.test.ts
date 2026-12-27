// @vitest-environment happy-dom
import {
  createDataStore,
  createElement,
  dataResource,
  type FigNode,
  readData,
  type StateSetter,
  Suspense,
  transition,
  useState,
  ViewTransition,
} from "@bgub/fig";
import { afterEach, expect, it, vi } from "vitest";
import { requestPaint } from "../../fig-reconciler/src/scheduler.ts";
import { type FigRoot, createRoot, flushSync, hydrateRoot } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";
import { enableViewTransitions } from "./view-transitions.ts";

enableViewTransitions();

const roots: FigRoot[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "startViewTransition");
  await waitForHostTurns();
});

let armed = false;
let onPause = () => {};
function Slow(_props: { tab: number }) {
  if (armed) {
    armed = false;
    requestPaint();
    onPause();
  }
  return createElement("i", null, "-");
}

it("starts over after hydrating a boundary in the interrupted render", async () => {
  const resource = dataResource<[], string>({ key: () => ["value"] });
  const store = createDataStore({
    initialData: [{ key: ["value"], value: "A" }],
  });
  let setTab: StateSetter<number> = () => undefined;
  function Reader() {
    return createElement("b", null, readData(resource));
  }
  function App() {
    const [tab, set] = useState(0);
    setTab = set;
    return createElement(
      "div",
      null,
      createElement(
        Suspense,
        { fallback: null },
        createElement("p", { title: String(tab) }, createElement(Reader, null)),
      ),
      createElement(Slow, { tab }),
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML =
    '<div><!--fig:suspense:pending:0--><p title="0"><b>A</b></p><!--/fig:suspense--><i>-</i></div>';
  armed = false;
  let root!: FigRoot;
  flushSync(() => {
    root = hydrateRoot(container, createElement(App, null), {
      dataStore: store,
    });
  });
  roots.push(root);
  const server = container.querySelector("b");
  expect(server?.textContent).toBe("A");
  armed = true;
  onPause = () => store.hydrate([{ key: ["value"], value: "B" }]);
  // The streamed content arrives together with an update, so that one render
  // hydrates the boundary and then pauses at a later sibling.
  const start = container.firstChild!.firstChild as Comment & {
    __figRetry?: () => void;
  };
  start.data = "fig:suspense:completed";
  start.__figRetry!();
  setTab(1);
  await waitForHostTurns(15);
  expect(armed).toBe(false);
  expect(container.querySelectorAll("b")).toHaveLength(1);
  expect(container.querySelector("b")!.textContent).toBe("B");
});

it("animates a boundary that mounted while a transition was paused", async () => {
  let setTab: StateSetter<number> = () => undefined;
  let setBoundary: StateSetter<boolean> = () => undefined;
  function Hero() {
    const [boundary, set] = useState(false);
    setBoundary = set;
    const box = createElement("b", null, "hero");
    return boundary
      ? createElement(ViewTransition, { name: "hero" }, box)
      : box;
  }
  // The same element every time, which its parent may leave out.
  const hero: FigNode = createElement("p", null, createElement(Hero, null));
  function List({ tab }: { tab: number }) {
    return createElement("div", null, hero, createElement(Slow, { tab }));
  }
  function App() {
    const [tab, set] = useState(0);
    setTab = set;
    const items = [
      createElement("s", { key: "a" }),
      createElement("u", { key: "b" }),
    ];
    return createElement(
      "section",
      null,
      tab === 0 ? items : items.reverse(),
      createElement(List, { tab }),
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  flushSync(() => root.render(createElement(App, null)));

  const names: string[] = [];
  const animated = () =>
    (
      container.querySelector("b")!.style as CSSStyleDeclaration & {
        viewTransitionName: string;
      }
    ).viewTransitionName;
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: vi.fn((input: (() => void) | { update: () => void }) => {
      names.push(animated());
      (typeof input === "function" ? input : input.update)();
      return {
        finished: Promise.resolve(),
        ready: Promise.resolve(),
        skipTransition() {},
        types: new Set(),
        updateCallbackDone: Promise.resolve(),
      };
    }),
  });
  armed = true;
  onPause = () => {};
  transition(() => setTab(1));
  await waitForHostTurns(1);
  expect(armed).toBe(false);
  flushSync(() => setBoundary(true));
  // The boundary's sibling position is unchanged, so give it a new place.
  container.querySelector("b")!.getBoundingClientRect = () =>
    ({ height: 1, left: 0, top: names.length, width: 1 }) as DOMRect;
  await waitForHostTurns(15);
  expect(container.querySelector("section")!.firstElementChild!.tagName).toBe(
    "U",
  );
  expect(names).toContain("hero");
});
