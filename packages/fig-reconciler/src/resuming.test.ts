import {
  Activity,
  createContext,
  createDataStore,
  createElement,
  dataResource,
  ErrorBoundary,
  type FigNode,
  type Props,
  readContext,
  readData,
  readPromise,
  Suspense,
  type StateSetter,
  transition,
  useBeforePaint,
  useDeferredValue,
  useState,
  useSyncExternalStore,
} from "@bgub/fig";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createRenderer, type HostConfig } from "./index.ts";
import { runWithPriority, TransitionLanes } from "./lanes.ts";
import { act, requestPaint } from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";

class TestText {
  parentNode: TestElement | null = null;
  hidden = false;

  constructor(public nodeValue: string) {}

  get textContent(): string {
    return this.hidden ? "" : this.nodeValue;
  }

  serialize(): string {
    return this.hidden ? "" : this.nodeValue;
  }
}

class TestElement {
  childNodes: Array<TestElement | TestText> = [];
  parentNode: TestElement | null = null;
  props: Record<string, unknown> = {};
  hidden = false;

  constructor(public type: string) {}

  insertBefore(
    node: TestElement | TestText,
    before: TestElement | TestText | null,
  ): void {
    node.parentNode?.removeChild(node);
    if (before === null) {
      this.childNodes.push(node);
    } else {
      const index = this.childNodes.indexOf(before);
      if (index === -1) this.childNodes.push(node);
      else this.childNodes.splice(index, 0, node);
    }
    node.parentNode = this;
  }

  removeChild(node: TestElement | TestText): void {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) this.childNodes.splice(index, 1);
    node.parentNode = null;
  }

  get textContent(): string {
    if (this.hidden) return "";
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (value !== "") {
      const text = new TestText(value);
      text.parentNode = this;
      this.childNodes.push(text);
    }
  }

  serialize(): string {
    if (this.hidden) return "";
    const attrs = Object.entries(this.props)
      .filter(([key, value]) => key !== "children" && value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ` ${key}=${JSON.stringify(value)}`)
      .join("");
    const inner = this.childNodes.map((child) => child.serialize()).join("");
    return `<${this.type}${attrs}>${inner}</${this.type}>`;
  }
}

function applyProps(instance: TestElement, props: Props): void {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (key !== "children") next[key] = value;
  }
  instance.props = next;
}

function createTestHost(): HostConfig<TestElement, TestElement, TestText> {
  return {
    createInstance(type, props) {
      const el = new TestElement(type);
      applyProps(el, props);
      return el;
    },
    createTextInstance(text) {
      return new TestText(text);
    },
    appendInitialChild(parent, child) {
      parent.insertBefore(child, null);
    },
    finalizeInitialInstance(instance, props) {
      applyProps(instance, props);
    },
    setTextContent(instance, text) {
      instance.textContent = text;
    },
    insertBefore(parent, child, before) {
      parent.insertBefore(child, before);
    },
    removeChild(parent, child) {
      parent.removeChild(child);
    },
    commitUpdate(instance, _previousProps, nextProps) {
      applyProps(instance, nextProps);
    },
    commitTextUpdate(text, value) {
      text.nodeValue = value;
    },
    hideInstance(instance) {
      instance.hidden = true;
    },
    unhideInstance(instance) {
      instance.hidden = false;
    },
    hideTextInstance(text) {
      text.hidden = true;
    },
    unhideTextInstance(text) {
      text.hidden = false;
    },
  };
}

// In dev mode Fig runs a strict shadow pass, so each component invocation runs
// twice per render. Normalize counts by initial mount render invocations.
function normalizedRenderUnits(rawCount: number, perRender: number): number {
  return rawCount / perRender;
}

describe("paused-render resuming", () => {
  // Only requestPaint may end a turn: a slow machine would otherwise use up the
  // frame budget before a render reaches the point where a test pauses it.
  beforeAll(() => void vi.spyOn(performance, "now").mockReturnValue(100));
  afterAll(() => void vi.restoreAllMocks());

  // An unmounted root still finishes its pending lanes. Its commit asks the
  // next render to yield for paint, so do not let that reach another test.
  afterEach(() => waitForHostTurns());

  it("resumes an interrupted transition without re-rendering completed siblings", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setTab: StateSetter<number> = () => undefined;
    let setInput: StateSetter<string> = () => undefined;
    const itemRenders = Array.from({ length: 20 }, () => 0);
    let shouldYieldOnItem = -1;
    let yielded = false;

    function Input() {
      const [text, set] = useState("a");
      setInput = set;
      return createElement("input", { value: text });
    }

    function Item({ index, tab }: { index: number; tab: number }) {
      itemRenders[index] += 1;
      if (index === shouldYieldOnItem && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("li", null, `${tab}:${index}`);
    }

    function List() {
      const [tab, set] = useState(0);
      setTab = set;
      const children = [];
      for (let i = 0; i < 20; i += 1) {
        children.push(createElement(Item, { key: i, index: i, tab }));
      }
      return createElement("ul", null, children);
    }

    function App() {
      return createElement(
        "div",
        null,
        createElement(Input, null),
        createElement(List, null),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = itemRenders[0];
    itemRenders.fill(0);

    shouldYieldOnItem = 9;
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);
    // Still showing old committed tab 0 while transition is paused/yielded.
    expect(container.textContent).toContain("0:0");
    expect(normalizedRenderUnits(itemRenders[0], perRender)).toBe(1);
    expect(normalizedRenderUnits(itemRenders[9], perRender)).toBe(1);
    expect(itemRenders[19]).toBe(0);

    // Sync interrupt updates an unrelated sibling.
    renderer.flushSync(() => setInput("ab"));
    expect(container.serialize()).toContain('value="ab"');
    expect(container.textContent).toContain("0:0");

    // Let the paused transition resume and finish.
    await waitForHostTurns(10);
    expect(container.serialize()).toContain('value="ab"');
    expect(container.textContent).toContain("1:0");
    expect(container.textContent).toContain("1:19");

    // Items 0..8 completed before yield and must NOT have re-rendered on resume.
    for (let i = 0; i <= 8; i += 1) {
      expect(normalizedRenderUnits(itemRenders[i], perRender)).toBe(1);
    }
    // Items 10..19 ran once after resume.
    for (let i = 10; i < 20; i += 1) {
      expect(normalizedRenderUnits(itemRenders[i], perRender)).toBe(1);
    }

    root.unmount();
  });

  it("handles multiple consecutive interruptions mid-resume without losing updates", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setTab: StateSetter<number> = () => undefined;
    const setItem = Array.from<unknown, StateSetter<number>>(
      { length: 12 },
      () => () => undefined,
    );
    const renders = Array.from({ length: 12 }, () => 0);
    let yieldAt = -1;
    let didYield = false;

    function Item({ index, tab }: { index: number; tab: number }) {
      const [local, set] = useState(0);
      setItem[index] = set;
      renders[index] += 1;
      if (index === yieldAt && !didYield) {
        didYield = true;
        requestPaint();
      }
      return createElement("span", null, `[${index}:${tab}:${local}]`);
    }

    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      const items = [];
      for (let i = 0; i < 12; i += 1) {
        items.push(createElement(Item, { key: i, index: i, tab }));
      }
      return createElement("div", null, items);
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = renders[0];
    renders.fill(0);

    // Yield after item 7, interrupt on item 2.
    yieldAt = 7;
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(didYield).toBe(true);

    renderer.flushSync(() => setItem[2](10));
    expect(container.textContent).toContain("[2:0:10]");

    // Now yield again mid-resume right when item 2 re-renders, and interrupt item 5.
    didYield = false;
    yieldAt = 2;
    await waitForHostTurns(1);
    expect(didYield).toBe(true);

    renderer.flushSync(() => setItem[5](20));
    expect(container.textContent).toContain("[5:0:20]");

    // Let resumed transition finish.
    yieldAt = -1;
    await waitForHostTurns(10);

    for (let i = 0; i < 12; i += 1) {
      const expectedLocal = i === 2 ? 10 : i === 5 ? 20 : 0;
      expect(container.textContent).toContain(`[${i}:1:${expectedLocal}]`);
    }
    // Untouched early items (0, 1, 3, 4) stayed AlreadyComplete across both resumes.
    expect(normalizedRenderUnits(renders[0], perRender)).toBe(1);
    expect(normalizedRenderUnits(renders[1], perRender)).toBe(1);
    expect(normalizedRenderUnits(renders[3], perRender)).toBe(1);
    expect(normalizedRenderUnits(renders[4], perRender)).toBe(1);

    root.unmount();
  });

  it("re-renders only affected context consumers when an intervening commit changes a provider", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    const ThemeContext = createContext("light");

    let setTheme: StateSetter<string> = () => undefined;
    let setTab: StateSetter<number> = () => undefined;
    const plainRenders = Array.from({ length: 10 }, () => 0);
    let consumerRenders = 0;
    let mountedConsumerRenders = 0;
    let yieldAt = -1;
    let yielded = false;

    function Plain({ index, tab }: { index: number; tab: number }) {
      plainRenders[index] += 1;
      if (index === yieldAt && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("span", null, `p${index}:${tab}|`);
    }

    function Consumer({ tab }: { tab: number }) {
      consumerRenders += 1;
      const theme = readContext(ThemeContext);
      return createElement("span", null, `c:${theme}:${tab}|`);
    }

    function NewlyMountedConsumer() {
      mountedConsumerRenders += 1;
      const theme = readContext(ThemeContext);
      return createElement("span", null, `new:${theme}|`);
    }

    function Body() {
      const [tab, set] = useState(0);
      setTab = set;
      const items = [];
      for (let i = 0; i < 10; i += 1) {
        items.push(createElement(Plain, { key: `p${i}`, index: i, tab }));
        if (i === 2) {
          items.push(createElement(Consumer, { key: "consumer", tab }));
        }
        if (i === 3 && tab === 1) {
          items.push(createElement(NewlyMountedConsumer, { key: "new" }));
        }
      }
      return createElement("div", null, items);
    }

    function ThemeProvider({ children }: { children?: unknown }) {
      const [theme, set] = useState("light");
      setTheme = set;
      return createElement(ThemeContext, { value: theme }, children as never);
    }

    function App() {
      return createElement(ThemeProvider, null, createElement(Body, null));
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = plainRenders[0];
    plainRenders.fill(0);
    consumerRenders = 0;
    mountedConsumerRenders = 0;

    yieldAt = 6;
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);

    // Interrupt with a sync context change!
    renderer.flushSync(() => setTheme("dark"));
    expect(container.textContent).toContain("c:dark:0|");

    await waitForHostTurns(10);
    expect(container.textContent).toContain("c:dark:1|");
    expect(container.textContent).toContain("new:dark|");
    expect(container.textContent).toContain("p9:1|");

    // Non-consumers 0..5 completed before yield and stayed AlreadyComplete.
    for (let i = 0; i <= 5; i += 1) {
      expect(normalizedRenderUnits(plainRenders[i], perRender)).toBe(1);
    }
    // Both the existing and newly-mounted context consumers re-rendered with "dark".
    expect(
      normalizedRenderUnits(mountedConsumerRenders, perRender),
    ).toBeGreaterThanOrEqual(2);
    expect(
      normalizedRenderUnits(consumerRenders, perRender),
    ).toBeGreaterThanOrEqual(2);

    root.unmount();
  });

  it("re-renders only inconsistent readers on external-store and data-resource consistency retry", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const store = createDataStore({
      initialData: [{ key: ["item", "a"], value: "v1" }],
    });
    const resource = dataResource<[string], string>({
      key: (id) => ["item", id],
    });
    const root = renderer.createRoot(container, { dataStore: store });

    let externalValue = "e1";
    const listeners = new Set<() => void>();
    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };

    let setTab: StateSetter<number> = () => undefined;
    const siblingRenders = Array.from({ length: 12 }, () => 0);
    let storeReaderRenders = 0;
    let dataReaderRenders = 0;
    let mutateDuringRender = false;

    function StoreReader({ tab }: { tab: number }) {
      storeReaderRenders += 1;
      const val = useSyncExternalStore(subscribe, () => externalValue);
      return createElement("span", null, `s:${val}:${tab}|`);
    }

    function DataReader({ tab }: { tab: number }) {
      dataReaderRenders += 1;
      const val = readData(resource, "a");
      return createElement("span", null, `d:${val}:${tab}|`);
    }

    function Sibling({ index, tab }: { index: number; tab: number }) {
      siblingRenders[index] += 1;
      if (index === 8 && mutateDuringRender) {
        mutateDuringRender = false;
        externalValue = "e2";
        store.hydrate([{ key: ["item", "a"], value: "v2" }]);
      }
      return createElement("span", null, `n${index}:${tab}|`);
    }

    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      const children = [
        createElement(StoreReader, { key: "store", tab }),
        createElement(DataReader, { key: "data", tab }),
      ];
      for (let i = 0; i < 12; i += 1) {
        children.push(createElement(Sibling, { key: `n${i}`, index: i, tab }));
      }
      return createElement("div", null, children);
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = siblingRenders[0];
    siblingRenders.fill(0);
    storeReaderRenders = 0;
    dataReaderRenders = 0;

    mutateDuringRender = true;
    await act(() => {
      transition(() => setTab(1));
    });

    expect(container.textContent).toContain("s:e2:1|");
    expect(container.textContent).toContain("d:v2:1|");
    expect(container.textContent).toContain("n11:1|");

    // Inconsistent readers re-rendered during the partial retry (dataStore.hydrate
    // also notifies DataReader's committed subscription on DefaultLane).
    expect(normalizedRenderUnits(storeReaderRenders, perRender)).toBe(2);
    expect(
      normalizedRenderUnits(dataReaderRenders, perRender),
    ).toBeGreaterThanOrEqual(2);
    // Unaffected siblings were kept AlreadyComplete and NOT re-rendered!
    for (let i = 0; i < 12; i += 1) {
      expect(normalizedRenderUnits(siblingRenders[i], perRender)).toBe(1);
    }

    root.unmount();
  });

  it("resumes completed siblings after PreservedSuspense resolves", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setPage: StateSetter<number> = () => undefined;
    let resolveData: (value: string) => void = () => undefined;
    const pending = new Promise<string>((resolve) => {
      resolveData = resolve;
    });

    let sidebarRenders = 0;
    let heavyRenders = 0;
    let slowRenders = 0;

    function Sidebar({ page }: { page: number }) {
      sidebarRenders += 1;
      return createElement("aside", null, `side:${page}|`);
    }

    function Heavy({ page }: { page: number }) {
      heavyRenders += 1;
      return createElement("section", null, `heavy:${page}|`);
    }

    function Slow({ page }: { page: number }) {
      slowRenders += 1;
      const text = page === 0 ? "initial" : readPromise(pending);
      return createElement("main", null, `slow:${text}`);
    }

    function App() {
      const [page, set] = useState(0);
      setPage = set;
      return createElement(
        "div",
        null,
        createElement(Sidebar, { page }),
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(Heavy, { page }),
          createElement(Slow, { page }),
        ),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = sidebarRenders;
    sidebarRenders = 0;
    heavyRenders = 0;
    slowRenders = 0;

    await act(() => {
      transition(() => setPage(1));
    });
    // Still showing committed page 0 while transition waits on pending promise.
    expect(container.textContent).toBe("side:0|heavy:0|slow:initial");
    expect(normalizedRenderUnits(sidebarRenders, perRender)).toBe(1);
    expect(normalizedRenderUnits(heavyRenders, perRender)).toBe(1);

    resolveData("loaded");
    await act(async () => {
      await pending;
    });

    expect(container.textContent).toBe("side:1|heavy:1|slow:loaded");
    // Sidebar (outside Suspense) and Heavy (sibling inside Suspense) did NOT re-render!
    expect(normalizedRenderUnits(sidebarRenders, perRender)).toBe(1);
    expect(normalizedRenderUnits(heavyRenders, perRender)).toBe(1);
    // Slow threw during the first invocation and completed after resolve.
    expect(slowRenders).toBeGreaterThan(perRender);

    root.unmount();
  });

  it("resumes across stacked transitions and useDeferredValue without re-rendering clean siblings", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setA: StateSetter<number> = () => undefined;
    let setB: StateSetter<number> = () => undefined;
    let aRenders = 0;
    let bRenders = 0;
    let shouldYield = false;
    let yielded = false;

    function BranchA() {
      const [a, set] = useState(0);
      setA = set;
      aRenders += 1;
      if (shouldYield && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("span", null, `a:${a}|`);
    }

    function BranchB() {
      const [b, set] = useState(0);
      setB = set;
      const deferred = useDeferredValue(b);
      bRenders += 1;
      return createElement("span", null, `b:${b}/${deferred}`);
    }

    function App() {
      return createElement(
        "div",
        null,
        createElement(BranchA, null),
        createElement(BranchB, null),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = aRenders;
    aRenders = 0;
    bRenders = 0;

    // Start transition on BranchA and yield right after BranchA completes.
    shouldYield = true;
    transition(() => setA(1));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);
    expect(normalizedRenderUnits(aRenders, perRender)).toBe(1);

    // Start a second transition on BranchB while BranchA's transition is paused.
    transition(() => setB(2));
    await waitForHostTurns(10);

    expect(container.textContent).toBe("a:1|b:2/2");
    // BranchA was already complete and did not re-render when BranchB's lane joined.
    expect(normalizedRenderUnits(aRenders, perRender)).toBe(1);
    expect(normalizedRenderUnits(bRenders, perRender)).toBeGreaterThanOrEqual(
      1,
    );

    root.unmount();
  });

  it("merges newly-dirty PartialChildrenFlag siblings on resume", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    const setRow = Array.from<unknown, StateSetter<string>>(
      { length: 40 },
      () => () => undefined,
    );
    let yieldRow = -1;
    let yielded = false;

    function Row({ index }: { index: number }) {
      const [val, set] = useState(`r${index}`);
      setRow[index] = set;
      if (index === yieldRow && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("p", { title: val }, val);
    }

    function App() {
      const rows = [];
      for (let i = 0; i < 40; i += 1) {
        rows.push(createElement(Row, { key: i, index: i }));
      }
      return createElement("div", null, rows);
    }

    renderer.flushSync(() => root.render(createElement(App, null)));

    // Update row 5 (direct host update on <p>) and row 35 in one transition; yield at row 5.
    yieldRow = 5;
    transition(() => {
      setRow[5]("trans5");
      setRow[35]("trans35");
    });
    await waitForHostTurns(1);
    expect(yielded).toBe(true);

    // Intervening sync commit mutates row 5 (the direct-updated host!) and row 20.
    renderer.flushSync(() => {
      setRow[5]("sync5");
      setRow[20]("sync20");
    });
    const initialList = (container.childNodes[0] as TestElement).childNodes;
    expect(initialList[5].textContent).toBe("sync5");
    expect(initialList[20].textContent).toBe("sync20");

    // Also schedule another transition update on row 10 while paused.
    yieldRow = -1;
    transition(() => setRow[10]("trans10"));

    await waitForHostTurns(10);
    const list = (container.childNodes[0] as TestElement).childNodes;
    // Sync happened after transition on row 5's queue, so sync5 wins; row 10, 20, 35 all land.
    expect(list[5].textContent).toBe("sync5");
    expect(list[10].textContent).toBe("trans10");
    expect(list[20].textContent).toBe("sync20");
    expect(list[35].textContent).toBe("trans35");

    root.unmount();
  });

  it("reuses completed paused children under a re-rendered parent when props identity matches", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setTab: StateSetter<number> = () => undefined;
    let setBanner: StateSetter<string> = () => undefined;
    let expensiveRenders = 0;
    let tailYield = false;
    let yielded = false;

    const expensiveEl = createElement(Expensive, { label: "expensive" });

    function Expensive({ label }: { label: string }) {
      expensiveRenders += 1;
      return createElement("section", null, label);
    }

    function Tail({ tab }: { tab: number }) {
      if (tailYield && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("footer", null, `t:${tab}`);
    }

    function App() {
      const [banner, setB] = useState("b0");
      const [tab, setT] = useState(0);
      setBanner = setB;
      setTab = setT;
      return createElement(
        "div",
        null,
        createElement("header", null, banner),
        tab === 1 ? expensiveEl : null,
        createElement(Tail, { tab }),
        createElement("span", null, `end:${tab}`),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    const perRender = (() => {
      // Measure strict multiplier using a quick throwaway render count check.
      let probe = 0;
      const probeRoot = renderer.createRoot(new TestElement("probe"));
      function Probe() {
        probe += 1;
        return null;
      }
      renderer.flushSync(() => probeRoot.render(createElement(Probe, null)));
      probeRoot.unmount();
      return probe;
    })();

    // Transition mounts <Expensive /> and yields at <Tail /> (before <span>end</span>).
    tailYield = true;
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);
    expect(normalizedRenderUnits(expensiveRenders, perRender)).toBe(1);

    // Intervening sync commit re-renders App itself (changing banner).
    renderer.flushSync(() => setBanner("b1"));
    expect(container.textContent).toBe("b1t:0end:0");

    // Resume transition: App re-renders from current, passes identical stableProps
    // to <Expensive />, so the paused new mount <Expensive /> is reused without re-rendering!
    tailYield = false;
    await waitForHostTurns(10);
    expect(container.textContent).toBe("b1expensivet:1end:1");
    expect(normalizedRenderUnits(expensiveRenders, perRender)).toBe(1);

    root.unmount();
  });

  it("releases dataStore watches when paused renders are discarded or unmounted", async () => {
    let activeWatches = 0;
    const store = createDataStore();
    const res = dataResource<[string], string>({
      key: (id) => ["watch", id],
      inactiveRetentionMs: 0,
      watch: (_args, ctx) => {
        activeWatches += 1;
        ctx.signal.addEventListener("abort", () => {
          activeWatches -= 1;
        });
      },
    });
    store.hydrate([
      { key: ["watch", "k1"], value: "v1" },
      { key: ["watch", "k2"], value: "v2" },
    ]);

    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container, { dataStore: store });

    let setMode: StateSetter<string> = () => undefined;
    let shouldYield = false;
    let yielded = false;

    function Watcher({ id }: { id: string }) {
      const value = readData(res, id);
      return createElement("span", null, value);
    }

    function Tail() {
      if (shouldYield && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("span", null, "tail");
    }

    function App() {
      const [mode, set] = useState("idle");
      setMode = set;
      return createElement(
        "div",
        null,
        mode === "k1" ? createElement(Watcher, { id: "k1" }) : null,
        mode === "k2" ? createElement(Watcher, { id: "k2" }) : null,
        createElement(Tail, null),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    expect(activeWatches).toBe(0);

    // Pause a transition that speculatively read k1.
    shouldYield = true;
    transition(() => setMode("k1"));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);

    // Sync interrupt commits k2, then unmount while the paused k1 render exists.
    shouldYield = false;
    renderer.flushSync(() => setMode("k2"));
    expect(activeWatches).toBe(1);

    root.unmount();
    expect(activeWatches).toBe(0);
  });

  it("does not resume a corrupt render after an ErrorBoundary catches or Activity toggles visibility", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setCrash: StateSetter<boolean> = () => undefined;
    let setHidden: StateSetter<boolean> = () => undefined;
    let activeEffects = 0;
    let yieldAtTail = false;
    let yielded = false;

    function EffectChild({ tag }: { tag: string }) {
      useBeforePaint(
        (signal) => {
          activeEffects += 1;
          signal.addEventListener("abort", () => {
            activeEffects -= 1;
          });
        },
        [tag],
      );
      return createElement("span", null, tag);
    }

    function MaybeCrash({ crash }: { crash: boolean }) {
      if (crash) throw new Error("boom");
      return createElement("span", null, "ok");
    }

    function Tail() {
      if (yieldAtTail && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("span", null, "!");
    }

    function App() {
      const [crash, setC] = useState(false);
      const [hidden, setH] = useState(false);
      setCrash = setC;
      setHidden = setH;
      return createElement(
        "div",
        null,
        createElement(
          Activity,
          { mode: hidden ? "hidden" : "visible" },
          createElement(EffectChild, { tag: crash ? "crashed" : "alive" }),
        ),
        createElement(
          ErrorBoundary,
          { fallback: "caught" },
          createElement(MaybeCrash, { crash }),
        ),
        createElement(Tail, null),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    expect(activeEffects).toBe(1);
    expect(container.textContent).toBe("aliveok!");

    // Transition crashes inside ErrorBoundary and yields at Tail; intervening sync hides Activity.
    yieldAtTail = true;
    transition(() => setCrash(true));
    await waitForHostTurns(1);
    expect(yielded).toBe(true);

    renderer.flushSync(() => setHidden(true));
    expect(activeEffects).toBe(0);

    yieldAtTail = false;
    await waitForHostTurns(10);
    expect(activeEffects).toBe(0);
    expect(container.textContent).toBe("caught!");

    // Reveal Activity: effect arms cleanly once.
    renderer.flushSync(() => setHidden(false));
    expect(activeEffects).toBe(1);
    expect(container.textContent).toBe("crashedcaught!");

    root.unmount();
    expect(activeEffects).toBe(0);
  });

  it("does not mutate committed primary fibers when resuming a render paused inside a Suspense fallback", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let setPrimary: StateSetter<string> = () => undefined;
    let setSuspend: StateSetter<boolean> = () => undefined;
    let resolveGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    let yieldInFallback = false;
    let yielded = false;

    function PrimaryContent({ suspend }: { suspend: boolean }) {
      const [label, set] = useState("p0");
      setPrimary = set;
      if (suspend) readPromise(gate);
      return createElement("span", null, label);
    }

    function Fallback() {
      if (yieldInFallback && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("em", null, "loading");
    }

    function App() {
      const [suspend, setS] = useState(false);
      setSuspend = setS;
      return createElement(
        Suspense,
        { fallback: createElement(Fallback, null) },
        createElement(PrimaryContent, { suspend }),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("p0");

    // Non-transition concurrent render suspends inside committed Suspense and
    // yields while rendering its fallback, pausing the incomplete Suspense tree.
    yieldInFallback = true;
    setSuspend(true);
    await waitForHostTurns(1);
    expect(yielded).toBe(true);

    // Interrupting sync commit mutates a descendant of the still-committed
    // primary, stamping below-change on the hidden primary's permanent fiber.
    renderer.flushSync(() => setPrimary("p1"));
    expect(container.textContent).toBe("p1");

    // Resume the paused fallback render: must re-render Suspense cleanly from
    // current instead of descending into live permanent primary children.
    yieldInFallback = false;
    await waitForHostTurns(5);
    expect(container.textContent).toBe("loading");

    // Resolving the gate reveals the updated primary state ("p1").
    resolveGate();
    await waitForHostTurns(5);
    expect(container.textContent).toBe("p1");

    root.unmount();
  });

  it("prunes unreachable paused renders and releases their data watches once pending lanes commit", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const dataStore = createDataStore();
    const root = renderer.createRoot(container, { dataStore });

    let activeWatches = 0;
    const watched = dataResource<[string], string>({
      key: (id) => ["prune", id],
      inactiveRetentionMs: 0,
      watch: (_args, ctx) => {
        activeWatches += 1;
        ctx.signal.addEventListener("abort", () => {
          activeWatches -= 1;
        });
      },
    });
    dataStore.hydrate([
      { key: ["prune", "k1"], value: "v1" },
      { key: ["prune", "k2"], value: "v2" },
    ]);

    let resolveGate1: () => void = () => undefined;
    let resolveGate2: () => void = () => undefined;
    const gate1 = new Promise<void>((resolve) => {
      resolveGate1 = resolve;
    });
    const gate2 = new Promise<void>((resolve) => {
      resolveGate2 = resolve;
    });
    let ready1 = false;
    let ready2 = false;
    let setShow: StateSetter<boolean> = () => undefined;
    let shouldYield = false;
    let yielded = false;

    function FirstBranch({ show }: { show: boolean }) {
      if (!ready1) readPromise(gate1);
      const value = show ? readData(watched, "k1") : "off";
      if (shouldYield && !yielded) {
        yielded = true;
        requestPaint();
      }
      return createElement("span", null, value);
    }

    function SecondBranch() {
      if (!ready2) readPromise(gate2);
      return createElement("b", null, "r2");
    }

    function App() {
      const [show, set] = useState(true);
      setShow = set;
      return createElement(
        "div",
        null,
        createElement(
          Suspense,
          { fallback: createElement("em", null, "f1") },
          createElement(FirstBranch, { show }),
        ),
        createElement(
          Suspense,
          { fallback: createElement("em", null, "f2") },
          createElement(SecondBranch, null),
        ),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("f1f2");
    expect(activeWatches).toBe(0);

    // Resolve boundary 1 (claims RetryLane1), read k1, and yield mid-retry.
    shouldYield = true;
    ready1 = true;
    resolveGate1();
    await waitForHostTurns(2);
    expect(yielded).toBe(true);
    expect(activeWatches).toBe(1);

    // Sync interrupt hides k1 (pausing RetryLane1 while it holds k1's watch),
    // and boundary 2 resolves (claiming RetryLane2). Next render coalesces
    // RetryLane1 | RetryLane2 so the paused RetryLane1 entry cannot match and
    // must be pruned once all pending lanes commit.
    shouldYield = false;
    ready2 = true;
    resolveGate2();
    renderer.flushSync(() => setShow(false));
    await waitForHostTurns(5);

    expect(container.textContent).toBe("offr2");
    expect(activeWatches).toBe(0);

    root.unmount();
    expect(activeWatches).toBe(0);
  });

  it("ignores leaked state setters from components abandoned by an ErrorBoundary", () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);

    let leakedSet: StateSetter<number> = () => undefined;
    let appRenders = 0;

    function Crasher(): FigNode {
      const [value, set] = useState(0);
      leakedSet = set;
      throw new Error(`boom-${value}`);
    }

    function App() {
      appRenders += 1;
      return createElement(
        ErrorBoundary,
        { fallback: createElement("span", null, "fallback") },
        createElement(Crasher, null),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("fallback");
    const rendersAfterMount = appRenders;

    // Calling the leaked setter from the failed initial mount must not reach
    // the live root or schedule a spurious commit.
    renderer.flushSync(() => leakedSet(1));
    expect(appRenders).toBe(rendersAfterMount);
    expect(container.textContent).toBe("fallback");

    root.unmount();
  });

  it("updates a paused mount whose provider gets another value on resume", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    const Label = createContext("");
    let setTab: StateSetter<number> = () => undefined;
    let setUrgent: StateSetter<number> = () => undefined;
    let yieldOnce = true;

    function Reader() {
      return createElement("b", null, readContext(Label));
    }
    function Slow() {
      if (yieldOnce) {
        yieldOnce = false;
        requestPaint();
      }
      return createElement("i", null, "slow");
    }
    // The same elements every time, so that the paused mounts are reused.
    const reader = createElement("p", null, createElement(Reader, null));
    const slow = createElement(Slow, null);
    const last = createElement("u", null, "last");

    function App() {
      const [tab, updateTab] = useState(0);
      const [urgent, updateUrgent] = useState(0);
      setTab = updateTab;
      setUrgent = updateUrgent;
      return createElement(
        Label,
        { value: `${tab}/${urgent}` },
        tab === 0 ? null : [reader, slow, last],
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(yieldOnce).toBe(false);
    renderer.flushSync(() => setUrgent(1));
    expect(container.textContent).toBe("");

    await waitForHostTurns(10);
    expect(container.textContent).toBe("1/1slowlast");
    root.unmount();
  });

  it("keeps an update to a finished fiber of a resumed render", async () => {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    let setTab: StateSetter<number> = () => undefined;
    let setUrgent: StateSetter<number> = () => undefined;
    let setFirst: StateSetter<string> = () => undefined;
    const yields = new Set([1, 2]);
    let armed = false;

    function First({ tab }: { tab: number }) {
      const [value, set] = useState("a");
      setFirst = set;
      return createElement("b", null, value, tab);
    }
    function Slow({ index, tab }: { index: number; tab: number }) {
      if (armed && yields.delete(index)) requestPaint();
      return createElement("i", null, tab);
    }
    function List() {
      const [tab, set] = useState(0);
      setTab = set;
      return createElement("div", null, [
        createElement(First, { key: 0, tab }),
        ...[1, 2, 3].map((index) =>
          createElement(Slow, { key: index, index, tab }),
        ),
      ]);
    }
    function Urgent() {
      const [value, set] = useState(0);
      setUrgent = set;
      return createElement("u", null, value);
    }

    renderer.flushSync(() =>
      root.render([
        createElement(Urgent, { key: "u" }),
        createElement(List, { key: "l" }),
      ]),
    );
    armed = true;
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(yields).toEqual(new Set([2]));
    renderer.flushSync(() => setUrgent(1));
    for (let turn = 0; yields.size > 0 && turn < 10; turn += 1)
      await waitForHostTurns(1);
    expect(container.textContent).toBe("1a0000");

    // The resumed render already reused First and now waits to go on.
    transition(() => setFirst("b"));
    await waitForHostTurns(10);
    expect(container.textContent).toBe("1b1111");
    root.unmount();
  });

  // A component that yields once when armed, so that a sync update can pause
  // the render after everything before it has completed.
  function pausePoint() {
    let armed = false;
    return {
      arm: () => void (armed = true),
      paused: () => !armed,
      Slow: (_props: { tab?: number }) => {
        if (armed) {
          armed = false;
          requestPaint();
        }
        return createElement("i", null, "-");
      },
    };
  }

  function mountApp(node: FigNode) {
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const root = renderer.createRoot(container);
    let setUrgent: StateSetter<number> = () => undefined;
    function Urgent() {
      const [value, set] = useState(0);
      setUrgent = set;
      return createElement("u", null, value);
    }
    renderer.flushSync(() =>
      root.render([createElement(Urgent, { key: "u" }), node]),
    );
    return {
      renderer,
      container,
      root,
      interrupt: () => renderer.flushSync(() => setUrgent((n) => n + 1)),
    };
  }

  it.each(["directly", "below a finished component"])(
    "retries a boundary that suspended before the pause (%s)",
    async (where) => {
      const point = pausePoint();
      let setTab: StateSetter<number> = () => undefined;
      let open: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      function Load() {
        readPromise(gate);
        return "loaded";
      }
      const boundary = createElement(
        Suspense,
        { key: "s", fallback: "waiting" },
        createElement(Load, null),
      );
      function Box() {
        return createElement("p", null, boundary);
      }
      const box = createElement(Box, { key: "b" });
      function App() {
        const [tab, set] = useState(0);
        setTab = set;
        if (tab === 0) return null;
        return [
          where === "directly" ? boundary : box,
          createElement(point.Slow, { key: "slow" }),
        ];
      }
      const { container, root, interrupt } = mountApp(
        createElement(App, { key: "a" }),
      );
      point.arm();
      transition(() => setTab(1));
      await waitForHostTurns(1);
      expect(point.paused()).toBe(true);
      interrupt();
      await waitForHostTurns(10);
      expect(container.textContent).toBe("1waiting-");
      open();
      await waitForHostTurns(10);
      expect(container.textContent).toBe("1loaded-");
      root.unmount();
    },
  );

  it("restarts the effects of content that was hidden while its render was paused", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let setMode: StateSetter<"visible" | "hidden"> = () => undefined;
    let live = 0;
    function Content({ tab }: { tab: number }) {
      useBeforePaint((signal) => {
        live += 1;
        signal.addEventListener("abort", () => void (live -= 1));
      }, []);
      return createElement("b", null, tab);
    }
    function Shell({ children }: { children?: FigNode }) {
      const [mode, set] = useState<"visible" | "hidden">("visible");
      setMode = set;
      return createElement(Activity, { mode }, children);
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return [
        createElement(Shell, { key: "s" }, createElement(Content, { tab })),
        createElement(point.Slow, { key: "slow", tab }),
      ];
    }
    const { renderer, container, root } = mountApp(
      createElement(App, { key: "a" }),
    );
    expect(live).toBe(1);
    point.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(point.paused()).toBe(true);
    renderer.flushSync(() => setMode("hidden"));
    expect(live).toBe(0);
    await waitForHostTurns(10);
    expect(live).toBe(0);
    renderer.flushSync(() => setMode("visible"));
    await waitForHostTurns(10);
    expect(container.textContent).toBe("01-");
    expect(live).toBe(1);
    root.unmount();
  });

  it("hides all of an Activity when hiding it was interrupted", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    // The same element every time, which a list may leave out.
    const still = createElement("b", { key: "b" }, "still");
    function Group({ tab }: { tab: number }) {
      return [still, createElement("s", { key: "s" }, tab)];
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return createElement(
        Activity,
        { mode: tab === 1 ? "hidden" : "visible" },
        createElement(point.Slow, { key: "slow", tab }),
        createElement(Group, { key: "g", tab }),
      );
    }
    const { container, root, interrupt } = mountApp(
      createElement(App, { key: "a" }),
    );
    expect(container.textContent).toBe("0-still0");
    point.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(point.paused()).toBe(true);
    interrupt();
    await waitForHostTurns(10);
    expect(container.textContent).toBe("1");
    root.unmount();
  });

  it("keeps an update to a finished fiber that another suspended render also visited", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let setMiddle: StateSetter<number> = () => undefined;
    let setInner: StateSetter<string> = () => undefined;
    const gate = () => {
      let open: () => void = () => undefined;
      const promise = new Promise<void>((resolve) => {
        open = resolve;
      });
      return { promise, open: () => open() };
    };
    const first = gate();
    const second = gate();
    const late = gate();
    function Inner({ value }: { value: string }) {
      const [text, set] = useState("a");
      setInner = set;
      return createElement("b", null, text, value);
    }
    function Middle({ tab }: { tab: number }) {
      const [own, set] = useState(0);
      setMiddle = set;
      return [
        createElement(Inner, { key: "i", value: `${tab}${own}` }),
        createElement(Blocked, { key: "b", own }),
      ];
    }
    function Blocked({ own }: { own: number }) {
      if (own === 1) {
        readPromise(first.promise);
        readPromise(second.promise);
      }
      return null;
    }
    function Late({ tab }: { tab: number }) {
      if (tab === 1) readPromise(late.promise);
      return createElement("i", null, tab);
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return [
        createElement(Middle, { key: "m", tab }),
        createElement(Late, { key: "l", tab }),
        createElement(point.Slow, { key: "s", tab }),
      ];
    }
    const { container, root } = mountApp(createElement(App, { key: "a" }));
    transition(() => setMiddle(1));
    await waitForHostTurns(5);
    transition(() => setTab(1));
    await waitForHostTurns(5);
    // The first transition visits Inner again, and suspends again.
    first.open();
    await waitForHostTurns(5);
    expect(container.textContent).toBe("0a000-");
    // The second one resumes with Inner finished, and yields before its end.
    point.arm();
    late.open();
    for (let turn = 0; !point.paused() && turn < 10; turn += 1)
      await waitForHostTurns(1);
    expect(container.textContent).toBe("0a000-");
    transition(() => setInner("b"));
    await waitForHostTurns(10);
    expect(container.textContent).toBe("0b101-");
    second.open();
    await waitForHostTurns(10);
    expect(container.textContent).toBe("0b111-");
    root.unmount();
  });

  it("reads a store again for a hidden reader that finished before the pause", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let snapshot = "old";
    // Nothing hidden is subscribed, so only resuming can notice the change.
    function Reader({ tab }: { tab: number }) {
      const value = useSyncExternalStore(
        () => () => undefined,
        () => snapshot,
      );
      return createElement("b", { title: `${value}${tab}` });
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return createElement(
        Activity,
        { mode: "hidden" },
        createElement(Reader, { key: "r", tab }),
        createElement(point.Slow, { key: "s", tab }),
      );
    }
    const { container, root, interrupt } = mountApp(
      createElement(App, { key: "a" }),
    );
    await waitForHostTurns(10);
    point.arm();
    transition(() => setTab(1));
    for (let turn = 0; !point.paused() && turn < 10; turn += 1)
      await waitForHostTurns(1);
    snapshot = "new";
    interrupt();
    await waitForHostTurns(10);
    const title = (container.childNodes[1] as TestElement).props
      .title as string;
    expect(title).toBe("new1");
    root.unmount();
  });

  it("renders the pending work of a transition that joined a paused one", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let setSelf: StateSetter<number> = () => undefined;
    let setShared: StateSetter<number> = () => undefined;
    const seen = new Set<string>();
    const first = TransitionLanes & -TransitionLanes;
    const second = first << 1;
    function Reader({ tab }: { tab: number }) {
      const [self, set] = useState(0);
      setSelf = set;
      useBeforePaint(() => void seen.add(`${tab}${self}`), [tab, self]);
      return createElement("b", null, self);
    }
    function Shared() {
      const [value, set] = useState(0);
      setShared = set;
      return createElement("s", null, value);
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return [
        createElement(Reader, { key: "r", tab }),
        createElement(point.Slow, { key: "slow", tab }),
        createElement(Shared, { key: "s" }),
      ];
    }
    const { container, root, interrupt } = mountApp(
      createElement(App, { key: "a" }),
    );
    point.arm();
    runWithPriority(second, () => setSelf(1));
    runWithPriority(first, () => setTab(1));
    await waitForHostTurns(1);
    // Paused with Reader finished, but without its update in the other lane.
    expect(point.paused()).toBe(true);
    interrupt();
    // Updating the same state joins the two lanes.
    runWithPriority(first, () => setShared(1));
    runWithPriority(second, () => setShared(2));
    await waitForHostTurns(10);
    expect(container.textContent).toBe("11-2");
    expect([...seen]).toEqual(["00", "11"]);
    root.unmount();
  });

  it("discards paused renders and does not resume them after unmount", async () => {
    const point = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let tailRenders = 0;
    function Tail({ tab }: { tab: number }) {
      tailRenders += 1;
      return createElement("span", null, tab);
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return [
        createElement(point.Slow, { key: "slow", tab }),
        createElement(Tail, { key: "tail", tab }),
      ];
    }
    const { root, interrupt } = mountApp(createElement(App, { key: "a" }));
    tailRenders = 0;
    point.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(point.paused()).toBe(true);
    interrupt();
    // Transition is now sitting in root.paused; unmounting must drop it.
    root.unmount();
    await waitForHostTurns(10);
    expect(tailRenders).toBe(0);
  });

  it("discards paused renders and releases their watches on an uncaught error", async () => {
    const point = pausePoint();
    const renderer = createRenderer(createTestHost());
    const container = new TestElement("root");
    const store = createDataStore();
    let watchesOpen = 0;
    const key = dataResource<[number], string>({
      key: (id) => ["paused-error-watch", id],
      inactiveRetentionMs: 0,
      watch: (_args, ctx) => {
        watchesOpen += 1;
        ctx.signal.addEventListener("abort", () => {
          watchesOpen -= 1;
        });
      },
    });
    store.hydrate([
      { key: ["paused-error-watch", 0], value: "v0" },
      { key: ["paused-error-watch", 1], value: "v1" },
    ]);
    const uncaught: unknown[] = [];
    const root = renderer.createRoot(container, {
      dataStore: store,
      onUncaughtError: (error) => void uncaught.push(error),
    });
    let setTab: StateSetter<number> = () => undefined;
    let setBoom: StateSetter<boolean> = () => undefined;
    function Reader({ tab }: { tab: number }) {
      const val = readData(key, tab);
      return createElement("b", null, `${val}:${tab}`);
    }
    function Crasher() {
      const [boom, set] = useState(false);
      setBoom = set;
      if (boom) throw new Error("boom");
      return createElement("i", null, "ok");
    }
    function App() {
      const [tab, set] = useState(0);
      setTab = set;
      return [
        createElement(Crasher, { key: "c" }),
        createElement(Reader, { key: "r", tab }),
        createElement(point.Slow, { key: "s", tab }),
      ];
    }
    renderer.flushSync(() => root.render(createElement(App, null)));
    await waitForHostTurns(1);
    expect(watchesOpen).toBe(1);
    point.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(point.paused()).toBe(true);
    expect(watchesOpen).toBe(2);
    // Interrupt with an uncaught render error; the paused render's data reads
    // must be released along with the crashed tree.
    expect(() => renderer.flushSync(() => setBoom(true))).toThrow("boom");
    expect(uncaught).toHaveLength(1);
    await waitForHostTurns(10);
    expect(watchesOpen).toBe(0);
    root.unmount();
  });

  it("preserves changedContextMask across a second pause during resume", async () => {
    const Ctx = createContext("a");
    const first = pausePoint();
    const second = pausePoint();
    let setTheme: StateSetter<string> = () => undefined;
    let setTab: StateSetter<number> = () => undefined;
    function DeepConsumer() {
      return createElement("em", null, readContext(Ctx));
    }
    function Wrapper() {
      return createElement(DeepConsumer, null);
    }
    function App() {
      const [theme, setT] = useState("a");
      const [tab, setB] = useState(0);
      setTheme = setT;
      setTab = setB;
      return createElement(
        Ctx,
        { value: theme },
        createElement(second.Slow, { key: "s2", tab }),
        createElement(Wrapper, { key: "w" }),
        createElement(first.Slow, { key: "s1", tab }),
      );
    }
    const { container, root, interrupt, renderer } = mountApp(
      createElement(App, { key: "app" }),
    );
    expect(container.textContent).toBe("0-a-");

    // Pause 1: Wrapper finished with theme="a", paused at first.Slow.
    first.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(first.paused()).toBe(true);

    // Sync update changes Ctx from "a" to "b" and pauses the transition.
    renderer.flushSync(() => setTheme("b"));
    expect(container.textContent).toBe("0-b-");

    // Resume 1: Provider sees value changed ("a" -> "b"), sets changedContextMask,
    // then pauses AGAIN at second.Slow before reaching Wrapper.
    second.arm();
    await waitForHostTurns(1);
    expect(second.paused()).toBe(true);
    interrupt();

    // Resume 2: Wrapper MUST NOT adopt its stale theme="a" subtree.
    await waitForHostTurns(10);
    expect(container.textContent).toBe("1-b-");
    root.unmount();
  });

  it("releases abandoned paused readers on re-pause instead of invalidating their replacement", async () => {
    const first = pausePoint();
    const second = pausePoint();
    let setTab: StateSetter<number> = () => undefined;
    let setVer: StateSetter<number> = () => undefined;
    let snapshot = "s0";
    let readerRenders = 0;

    function Reader({ ver, tab }: { ver: number; tab: number }) {
      readerRenders += 1;
      const value = useSyncExternalStore(
        () => () => undefined,
        () => snapshot,
      );
      return createElement("b", null, `${ver}:${tab}:${value}`);
    }
    function App() {
      const [ver, setV] = useState(0);
      const [tab, setT] = useState(0);
      setVer = setV;
      setTab = setT;
      return [
        createElement(Reader, { key: "r", ver, tab }),
        createElement(second.Slow, { key: "s2", tab }),
        createElement(first.Slow, { key: "s1", tab }),
      ];
    }
    const { container, root, interrupt, renderer } = mountApp(
      createElement(App, { key: "app" }),
    );
    const perRender = readerRenders;
    readerRenders = 0;

    // Pause 1: Reader renders C1 with snapshot="s0", paused at first.Slow.
    first.arm();
    transition(() => setTab(1));
    await waitForHostTurns(1);
    expect(first.paused()).toBe(true);
    expect(normalizedRenderUnits(readerRenders, perRender)).toBe(1);

    // Store changes to "s1" and urgent update changes ver (forcing C2 on resume).
    snapshot = "s1";
    renderer.flushSync(() => setVer(1));
    readerRenders = 0;

    // Resume 1: Reader builds fresh C2 with snapshot="s1", then pauses again at second.Slow.
    second.arm();
    await waitForHostTurns(1);
    expect(second.paused()).toBe(true);
    expect(normalizedRenderUnits(readerRenders, perRender)).toBe(1);
    interrupt();

    // Resume 2: dead C1 must have been released on re-pause, so C2 is adopted
    // without re-rendering Reader again.
    readerRenders = 0;
    await waitForHostTurns(10);
    expect(normalizedRenderUnits(readerRenders, perRender)).toBe(0);
    expect(container.textContent).toBe("11:1:s1--");
    root.unmount();
  });

  it.each(["Activity", "Suspense"])(
    "revives stable content that hid and reappeared while its render was paused (%s)",
    async (kind) => {
      const point = pausePoint();
      const never = new Promise<void>(() => undefined);
      let setTab: StateSetter<number> = () => undefined;
      let setHidden: StateSetter<boolean> = () => undefined;
      let setLeaf: StateSetter<number> = () => undefined;
      let live = 0;
      function Leaf() {
        const [value, set] = useState(0);
        setLeaf = set;
        useBeforePaint((signal) => {
          live += 1;
          signal.addEventListener("abort", () => void (live -= 1));
        }, []);
        return createElement("b", null, value);
      }
      function Gate({ closed }: { closed: boolean }) {
        if (closed) readPromise(never);
        return null;
      }
      // The same element every time, so its parent can reuse paused work.
      const leaf = createElement(Leaf, { key: "leaf" });
      function App() {
        const [tab, setT] = useState(0);
        const [hidden, setH] = useState(false);
        setTab = setT;
        setHidden = setH;
        return [
          kind === "Activity"
            ? createElement(
                Activity,
                { key: "a", mode: hidden ? "hidden" : "visible" },
                leaf,
              )
            : createElement(Suspense, { key: "a", fallback: null }, [
                leaf,
                createElement(Gate, { key: "gate", closed: hidden }),
              ]),
          createElement(point.Slow, { key: "slow", tab }),
        ];
      }
      const { renderer, container, root } = mountApp(
        createElement(App, { key: "app" }),
      );
      expect(live).toBe(1);
      point.arm();
      transition(() => {
        setLeaf(1);
        setTab(1);
      });
      await waitForHostTurns(1);
      expect(point.paused()).toBe(true);
      renderer.flushSync(() => setHidden(true));
      expect(live).toBe(0);
      // Joins the paused transition, which rendered Leaf while it was visible.
      transition(() => {
        setTab(2);
        setHidden(false);
      });
      await waitForHostTurns(10);
      expect(container.textContent).toBe("01-");
      expect(live).toBe(1);
      root.unmount();
    },
  );

  it.each(["a repeated element", "an error fallback", "a restarted list"])(
    "releases the data of abandoned work when a resumed render pauses again (%s)",
    async (kind) => {
      const point = pausePoint();
      const never = new Promise<void>(() => undefined);
      let held = 0;
      const resource = dataResource<[], string>({
        key: () => ["held"],
        inactiveRetentionMs: 0,
        load: ({ signal }) => {
          held += 1;
          signal.addEventListener("abort", () => void (held -= 1));
          return "data";
        },
      });
      let reading = false;
      let setTab: StateSetter<number> = () => undefined;
      let setVer: StateSetter<number> = () => undefined;
      function Reader(_props: { tab?: number }) {
        return createElement("b", null, reading ? readData(resource) : "");
      }
      function Broken(): FigNode {
        throw new Error("broken");
      }
      function Hold({ closed }: { closed: boolean }) {
        if (closed) readPromise(never);
        return null;
      }
      const reader = createElement(Reader, null);
      const stable = createElement("p", { key: "stable" });
      const rows = [0, 1].map((tab) =>
        createElement(Reader, { key: "r", tab }),
      );
      function content(tab: number, ver: number): FigNode {
        if (kind === "a restarted list") {
          const list = [stable, rows[tab]];
          if (tab === 1 && ver === 1)
            list.push(createElement("s", { key: "new" }));
          return createElement("div", { key: "content" }, list);
        }
        const read = tab === 1 && ver === 0;
        return kind === "a repeated element"
          ? read && [reader, reader]
          : createElement(
              ErrorBoundary,
              { key: "content", fallback: reader },
              read && createElement(Broken, null),
            );
      }
      function App() {
        const [tab, setT] = useState(0);
        const [ver, setV] = useState(0);
        setTab = setT;
        setVer = setV;
        return [
          content(tab, ver),
          createElement(point.Slow, { key: "slow", tab }),
          createElement(Hold, { key: "hold", closed: tab === 1 && ver === 1 }),
        ];
      }
      const { renderer, root } = mountApp(createElement(App, { key: "app" }));
      reading = true;
      point.arm();
      transition(() => setTab(1));
      await waitForHostTurns(1);
      expect(point.paused()).toBe(true);
      expect(held).toBe(1);
      reading = false;
      renderer.flushSync(() => setVer(1));
      // Resumes, abandons the readers, and suspends.
      await waitForHostTurns(10);
      // Unretained data is dropped on a timer.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(held).toBe(0);
      root.unmount();
    },
  );
});
