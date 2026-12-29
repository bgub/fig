// @vitest-environment happy-dom
import {
  Activity,
  createDataStore,
  createElement,
  dataResource,
  type FigNode,
  readData,
  readPromise,
  type StateSetter,
  Suspense,
  transition,
  useState,
  ViewTransition,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { requestPaint } from "../../fig-reconciler/src/scheduler.ts";
import {
  type FigRoot,
  createRoot,
  flushSync,
  hydrateRoot,
  on,
} from "./index.ts";
import {
  domRefreshAdapter,
  type RefreshFamily,
  scheduleRefresh,
} from "./refresh.ts";
import { waitForHostTurns } from "./test-utils.ts";
import { enableViewTransitions } from "./view-transitions.ts";

enableViewTransitions();

// Only requestPaint may end a turn, however slow the machine is.
beforeAll(() => void vi.spyOn(performance, "now").mockReturnValue(100));
afterAll(() => void vi.restoreAllMocks());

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

it.each(["a mounted component", "nothing else"])(
  "discards a yielded render on hot refresh (with %s changed)",
  async (changed) => {
    const OtherV1 = () => createElement("b", null, "o1");
    const OtherV2 = () => createElement("b", null, "o2");
    const AddedV1 = () => createElement("u", null, "a1");
    const AddedV2 = () => createElement("u", null, "a2");
    const other: RefreshFamily = { current: OtherV1 };
    const added: RefreshFamily = { current: AddedV1 };
    domRefreshAdapter.setRefreshHandler((type: unknown) =>
      type === OtherV1 || type === OtherV2
        ? other
        : type === AddedV1 || type === AddedV2
          ? added
          : undefined,
    );
    try {
      let setTab: StateSetter<number> = () => undefined;
      function App() {
        const [tab, set] = useState(0);
        setTab = set;
        return createElement(
          "div",
          null,
          createElement(OtherV1, null),
          tab === 1 ? createElement(AddedV1, null) : null,
          createElement(Slow, { tab }),
        );
      }
      const container = document.createElement("div");
      const root = createRoot(container);
      roots.push(root);
      armed = false;
      flushSync(() => root.render(createElement(App, null)));
      armed = true;
      onPause = () => {};
      transition(() => setTab(1));
      await waitForHostTurns(1);
      expect(armed).toBe(false);
      expect(container.textContent).toBe("o1-");
      added.current = AddedV2;
      const updatedFamilies = new Set([added]);
      if (changed === "a mounted component") {
        other.current = OtherV2;
        updatedFamilies.add(other);
      }
      scheduleRefresh({ staleFamilies: new Set(), updatedFamilies });
      await waitForHostTurns(10);
      expect(container.textContent).toBe(
        changed === "a mounted component" ? "o2a2-" : "o1a2-",
      );
    } finally {
      domRefreshAdapter.setRefreshHandler(() => undefined);
    }
  },
);

it("finishes a transition whose capture is pending when hot refresh runs", async () => {
  const BoxV1 = () => createElement("b", null, "v1");
  const BoxV2 = () => createElement("b", null, "v2");
  const box: RefreshFamily = { current: BoxV1 };
  domRefreshAdapter.setRefreshHandler((type: unknown) =>
    type === BoxV1 || type === BoxV2 ? box : undefined,
  );
  // The browser captures the old state first, and runs the update later.
  const updates: (() => void)[] = [];
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: vi.fn((input: (() => void) | { update: () => void }) => {
      const update = typeof input === "function" ? input : input.update;
      let done!: () => void;
      const finished = new Promise<void>((resolve) => (done = resolve));
      const run = () => {
        update();
        done();
      };
      updates.push(run);
      return {
        finished,
        ready: finished,
        skipTransition: () => {},
        types: new Set(),
        updateCallbackDone: finished,
      };
    }),
  });
  try {
    let setTab: StateSetter<number> = () => undefined;
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return createElement(
        ViewTransition,
        { name: "box" },
        createElement("p", { title: String(tab) }, tab),
        createElement(BoxV1, null),
      );
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    flushSync(() => root.render(createElement(App, null)));
    for (const element of container.querySelectorAll("p, b"))
      element.getBoundingClientRect = () =>
        ({
          bottom: 9,
          height: 9,
          left: 0,
          right: 9,
          top: 0,
          width: 9,
        }) as DOMRect;
    transition(() => setTab(1));
    await waitForHostTurns(5);
    expect(updates).toHaveLength(1);
    expect(container.textContent).toBe("0v1");
    box.current = BoxV2;
    scheduleRefresh({
      staleFamilies: new Set(),
      updatedFamilies: new Set([box]),
    });
    for (const run of updates.splice(0)) run();
    await waitForHostTurns(10);
    for (const run of updates.splice(0)) run();
    await waitForHostTurns(10);
    expect(container.textContent).toBe("1v2");
    expect(container.querySelector("p")!.title).toBe("1");
  } finally {
    domRefreshAdapter.setRefreshHandler(() => undefined);
  }
});

it.each(["waits for an animation", "is being captured"])(
  "refreshes a new component of a commit that %s",
  async (state) => {
    const captured = state === "is being captured";
    const AddedV1 = () => createElement("u", null, "a1");
    const AddedV2 = () => createElement("u", null, "a2");
    const added: RefreshFamily = { current: AddedV1 };
    domRefreshAdapter.setRefreshHandler((type: unknown) =>
      type === AddedV1 || type === AddedV2 ? added : undefined,
    );
    const pending: (() => void)[] = [];
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (input: (() => void) | { update: () => void }) => {
        const update = typeof input === "function" ? input : input.update;
        let done!: () => void;
        const finished = new Promise<void>((resolve) => (done = resolve));
        if (!captured) update();
        pending.push(() => {
          if (captured) update();
          done();
        });
        const ready = captured ? finished : Promise.resolve();
        return {
          finished,
          ready,
          skipTransition: () => {},
          types: new Set(),
          updateCallbackDone: ready,
        };
      },
    });
    try {
      let setStep: StateSetter<number> = () => undefined;
      function App() {
        const [step, set] = useState(0);
        setStep = set;
        return createElement(
          ViewTransition,
          { name: "box" },
          createElement("p", { title: String(step) }, step),
          step === 2 ? createElement(AddedV1, null) : null,
        );
      }
      const container = document.createElement("div");
      document.body.append(container);
      const root = createRoot(container);
      roots.push(root);
      flushSync(() => root.render(createElement(App, null)));
      container.querySelector("p")!.getBoundingClientRect = () =>
        ({
          bottom: 9,
          height: 9,
          left: 0,
          right: 9,
          top: 0,
          width: 9,
        }) as DOMRect;
      if (!captured) {
        transition(() => setStep(1));
        await waitForHostTurns(5);
        expect(container.textContent).toBe("1");
      }
      const before = container.textContent;
      transition(() => setStep(2));
      await waitForHostTurns(5);
      expect(pending).toHaveLength(1);
      expect(container.textContent).toBe(before);

      added.current = AddedV2;
      scheduleRefresh({
        staleFamilies: new Set(),
        updatedFamilies: new Set([added]),
      });
      for (let turn = 0; turn < 3; turn += 1) {
        for (const finish of pending.splice(0)) finish();
        await waitForHostTurns(10);
      }
      expect(container.textContent).toBe("2a2");
    } finally {
      domRefreshAdapter.setRefreshHandler(() => undefined);
    }
  },
);

it("keeps finished components of a transition that may animate", async () => {
  let calls = 0;
  let setTab: StateSetter<number> = () => undefined;
  let setUrgent: StateSetter<number> = () => undefined;
  function Row({ tab }: { tab: number }) {
    calls += 1;
    return createElement("b", null, tab);
  }
  function Urgent() {
    setUrgent = useState(0)[1];
    return null;
  }
  function App() {
    const [tab, set] = useState(0);
    setTab = set;
    return [
      createElement(
        ViewTransition,
        { key: "v", name: "row" },
        createElement("p", null, createElement(Row, { tab })),
      ),
      createElement(Slow, { key: "slow", tab }),
    ];
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  flushSync(() =>
    root.render([
      createElement(Urgent, { key: "u" }),
      createElement(App, { key: "app" }),
    ]),
  );
  calls = 0;
  armed = true;
  onPause = () => {};
  transition(() => setTab(1));
  await waitForHostTurns(1);
  expect(armed).toBe(false);
  flushSync(() => setUrgent(1));
  await waitForHostTurns(10);
  expect(container.textContent).toBe("1-");
  // Development calls a component twice per render.
  expect(calls).toBe(2);
});

it.each([false, true])(
  "keeps the events of an element around equal content (mounted: %s)",
  async (mounted) => {
    let setShown: StateSetter<boolean> = () => undefined;
    let setText: StateSetter<string> = () => undefined;
    const clicks: string[] = [];
    const Label = () => "ok";
    function App() {
      const [shown, show] = useState(false);
      const [text, set] = useState("a");
      setShown = show;
      setText = set;
      return [
        (mounted || shown) &&
          createElement(
            "button",
            {
              key: "button",
              title: String(shown),
              mix: on("click", () => void clicks.push(text)),
            },
            createElement(Label, null),
          ),
        createElement(Slow, { key: "slow", tab: Number(shown) }),
        text,
      ];
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    flushSync(() => root.render(createElement(App, null)));
    armed = true;
    onPause = () => {};
    transition(() => setShown(true));
    await waitForHostTurns(1);
    expect(armed).toBe(false);
    flushSync(() => setText("b"));
    await waitForHostTurns(10);
    const button = container.querySelector("button")!;
    expect(button.title).toBe("true");
    button.click();
    expect(clicks).toEqual(["b"]);
  },
);

it.each([
  // Eight elements in between two looks at the clock take 3 ms each here.
  ["a revealed Activity", 5 + 8 * 3],
  ["a component that suspends", 48],
])("gives no extra time to hydrating %s", async (content, longest) => {
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
  const suspended = new Promise<void>(() => {});
  let setTab: StateSetter<number> = () => undefined;
  let setUrgent: StateSetter<number> = () => undefined;
  let ready = false;
  function Late() {
    if (ready) {
      time += 40;
      readPromise(suspended);
    }
    return createElement("p", null);
  }
  function Row() {
    time += 4;
    return null;
  }
  const many = (type: string | typeof Row) =>
    Array.from({ length: 100 }, (_, key) => createElement(type, { key }));
  const items = many("i");
  const boundary = createElement(
    Suspense,
    { key: "boundary", fallback: null },
    createElement(Late, null),
  );
  const rows = many(Row);
  function Page() {
    const [tab, set] = useState(0);
    setTab = set;
    const mode = tab > 0 ? "visible" : "hidden";
    return createElement(
      "div",
      null,
      content === "a revealed Activity"
        ? createElement(Activity, { key: "boundary", mode }, items)
        : boundary,
      tab > 0 && rows,
    );
  }
  const page = createElement(Page, null);
  function App() {
    const [urgent, set] = useState(0);
    setUrgent = set;
    return [createElement("u", { key: "u" }, urgent), page];
  }
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = await renderToHtml(createElement(App, null));
  const start = container.querySelector("div")!.firstChild as Comment & {
    __figRetry?: () => void;
  };
  if (content !== "a revealed Activity") start.data = "fig:suspense:pending:0";
  // Hydrating one of these takes 1 ms.
  const template = container.querySelector("template");
  for (const element of (template?.content ?? container).querySelectorAll("i"))
    Object.defineProperty(element, "localName", {
      get: () => ((time += 1), "i"),
    });
  let root!: FigRoot;
  flushSync(() => {
    root = hydrateRoot(container, createElement(App, null));
  });
  roots.push(root);
  if (content !== "a revealed Activity") {
    start.data = "fig:suspense:completed";
    ready = true;
    start.__figRetry!();
  }
  setTab(1);
  const turns: number[] = [];
  try {
    for (let turn = 0; turn < 24; turn += 1) {
      const before = time;
      await waitForHostTurns(1);
      turns.push(time - before);
      if (turn >= 5) flushSync(() => setUrgent(turn));
    }
  } finally {
    clock.mockReturnValue(100);
  }
  expect(turns.filter((turn) => turn > longest)).toEqual([]);
});
