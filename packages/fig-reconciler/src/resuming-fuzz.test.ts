import {
  Activity,
  createContext,
  createDataStore,
  createElement,
  dataResource,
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
  useReactive,
  useState,
  useSyncExternalStore,
} from "@bgub/fig";
import { describe, expect, it } from "vitest";
import { createRenderer, type HostConfig } from "./index.ts";
import { act, requestPaint } from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";

class FuzzText {
  parentNode: FuzzElement | null = null;
  hidden = false;
  constructor(public nodeValue: string) {}
  serialize(): string {
    return this.hidden ? "" : this.nodeValue;
  }
}

class FuzzElement {
  childNodes: Array<FuzzElement | FuzzText> = [];
  parentNode: FuzzElement | null = null;
  props: Record<string, unknown> = {};
  hidden = false;

  constructor(public type: string) {}

  insertBefore(
    node: FuzzElement | FuzzText,
    before: FuzzElement | FuzzText | null,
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

  removeChild(node: FuzzElement | FuzzText): void {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) this.childNodes.splice(index, 1);
    node.parentNode = null;
  }

  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (value !== "") {
      const text = new FuzzText(value);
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

function applyProps(instance: FuzzElement, props: Props): void {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (key !== "children") next[key] = value;
  }
  instance.props = next;
}

function createFuzzHost(): HostConfig<FuzzElement, FuzzElement, FuzzText> {
  return {
    createInstance(type, props) {
      const el = new FuzzElement(type);
      applyProps(el, props);
      return el;
    },
    createTextInstance: (text) => new FuzzText(text),
    appendInitialChild: (parent, child) => parent.insertBefore(child, null),
    finalizeInitialInstance: (instance, props) => applyProps(instance, props),
    setTextContent: (instance, text) => {
      instance.textContent = text;
    },
    insertBefore: (parent, child, before) => parent.insertBefore(child, before),
    removeChild: (parent, child) => parent.removeChild(child),
    commitUpdate: (instance, _prev, next) => applyProps(instance, next),
    commitTextUpdate: (text, value) => {
      text.nodeValue = value;
    },
    hideInstance: (instance) => {
      instance.hidden = true;
    },
    unhideInstance: (instance) => {
      instance.hidden = false;
    },
    hideTextInstance: (text) => {
      text.hidden = true;
    },
    unhideTextInstance: (text) => {
      text.hidden = false;
    },
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, maxExclusive: number): number {
  return Math.floor(rng() * maxExclusive);
}

interface LogicalState {
  theme: number;
  order: number[];
  itemValues: number[];
  hidden: boolean;
  externalVal: number;
  dataVal: number;
  deferredInput: number;
  asyncStep: number;
  resolvedAsyncStep: number;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  resolved: boolean;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const deferred: Deferred<T> = {
    promise: new Promise<T>((res) => {
      resolve = (value) => {
        if (deferred.resolved) return;
        deferred.resolved = true;
        res(value);
      };
    }),
    resolve: (v) => resolve(v),
    resolved: false,
  };
  return deferred;
}

async function runFuzzSeed(seed: number): Promise<void> {
  const rng = mulberry32(seed);
  const itemCount = 4 + randInt(rng, 4); // 4..7 keyed items
  const ThemeCtx = createContext(0);

  const state: LogicalState = {
    theme: 0,
    order: Array.from({ length: itemCount }, (_, i) => i),
    itemValues: Array.from({ length: itemCount }, () => 0),
    hidden: false,
    externalVal: 0,
    dataVal: 0,
    deferredInput: 0,
    asyncStep: 0,
    resolvedAsyncStep: 0,
  };

  let externalSnapshot = 0;
  const storeListeners = new Set<() => void>();
  const subscribeStore = (listener: () => void) => {
    storeListeners.add(listener);
    return () => storeListeners.delete(listener);
  };
  const setExternalStore = (next: number, notify: boolean) => {
    externalSnapshot = next;
    state.externalVal = next;
    if (notify) {
      for (const listener of storeListeners) listener();
    }
  };

  let activeWatches = 0;
  const dataStore = createDataStore();
  const dataRes = dataResource<[string], number>({
    key: (id) => ["fuzz", seed, id],
    inactiveRetentionMs: 0,
    watch: (_args, ctx) => {
      activeWatches += 1;
      ctx.signal.addEventListener("abort", () => {
        activeWatches -= 1;
      });
    },
  });
  dataStore.hydrate([{ key: ["fuzz", seed, "k"], value: 0 }]);

  const promises = new Map<number, Deferred<string>>();
  const getStepPromise = (step: number): Deferred<string> => {
    let d = promises.get(step);
    if (d === undefined) {
      d = createDeferred<string>();
      promises.set(step, d);
    }
    return d;
  };

  // Track active effects by key: every visible mounted item must have count === 1.
  const activeBeforePaint = new Map<string, number>();
  const activeReactive = new Map<string, number>();
  const trackEffect = (
    map: Map<string, number>,
    key: string,
    signal: AbortSignal,
  ) => {
    map.set(key, (map.get(key) ?? 0) + 1);
    signal.addEventListener("abort", () => {
      const next = (map.get(key) ?? 0) - 1;
      if (next <= 0) map.delete(key);
      else map.set(key, next);
    });
  };

  // Yield budget & mid-render mutation injection for concurrent renders.
  let yieldCountdown = -1;
  let midRenderExternalBump = -1;
  let midRenderDataBump = -1;
  const maybeYieldOrMutate = () => {
    if (yieldCountdown === 0) {
      yieldCountdown = -1;
      requestPaint();
    } else if (yieldCountdown > 0) {
      yieldCountdown -= 1;
    }
    if (midRenderExternalBump === 0) {
      midRenderExternalBump = -1;
      setExternalStore(state.externalVal + 1, false);
    } else if (midRenderExternalBump > 0) {
      midRenderExternalBump -= 1;
    }
    if (midRenderDataBump === 0) {
      midRenderDataBump = -1;
      state.dataVal += 1;
      dataStore.hydrate([{ key: ["fuzz", seed, "k"], value: state.dataVal }]);
    } else if (midRenderDataBump > 0) {
      midRenderDataBump -= 1;
    }
  };

  let setTheme: StateSetter<number> = () => undefined;
  let setOrder: StateSetter<number[]> = () => undefined;
  let setHidden: StateSetter<boolean> = () => undefined;
  let setDeferredInput: StateSetter<number> = () => undefined;
  let setAsyncStep: StateSetter<number> = () => undefined;
  const setItem = Array.from<unknown, StateSetter<number>>(
    { length: itemCount },
    () => () => undefined,
  );

  function Item({ id, extra }: { id: number; extra: number }) {
    maybeYieldOrMutate();
    const [val, set] = useState(0);
    setItem[id] = set;
    const theme = id % 2 === 0 ? readContext(ThemeCtx) : -1;
    const ext =
      id === 1
        ? useSyncExternalStore(subscribeStore, () => externalSnapshot)
        : -1;
    const dat = id === 2 ? readData(dataRes, "k") : -1;

    useBeforePaint(
      (signal) => {
        trackEffect(activeBeforePaint, `bp-${id}`, signal);
      },
      [id, val, theme],
    );

    useReactive(
      (signal) => {
        trackEffect(activeReactive, `re-${id}`, signal);
      },
      [id, val],
    );

    return createElement(
      "li",
      { "data-id": id, "data-theme": theme },
      `i${id}:v${val}:x${extra}:t${theme}:e${ext}:d${dat}`,
    );
  }

  function AsyncLeaf({ step }: { step: number }) {
    maybeYieldOrMutate();
    const label = step === 0 ? "s0" : readPromise(getStepPromise(step).promise);
    return createElement("em", null, label);
  }

  function DeferredPanel() {
    maybeYieldOrMutate();
    const [input, set] = useState(0);
    setDeferredInput = set;
    const deferred = useDeferredValue(input);
    return createElement("p", null, `def:${input}/${deferred}`);
  }

  function App() {
    maybeYieldOrMutate();
    const [theme, updateTheme] = useState(0);
    const [order, updateOrder] = useState(() =>
      Array.from({ length: itemCount }, (_, i) => i),
    );
    const [hidden, updateHidden] = useState(false);
    const [asyncStep, updateAsyncStep] = useState(0);
    setTheme = updateTheme;
    setOrder = updateOrder;
    setHidden = updateHidden;
    setAsyncStep = updateAsyncStep;

    const list: FigNode[] = [];
    for (const id of order) {
      list.push(createElement(Item, { key: id, id, extra: theme % 2 }));
    }

    return createElement(
      ThemeCtx,
      { value: theme },
      createElement(
        "div",
        { className: `t-${theme}` },
        createElement(DeferredPanel, null),
        createElement(
          Activity,
          { mode: hidden ? "hidden" : "visible" },
          createElement("ul", null, list),
        ),
        createElement(
          Suspense,
          { fallback: "fb" },
          createElement(AsyncLeaf, { step: asyncStep }),
        ),
      ),
    );
  }

  // Oracle renderer: renders the exact expected logical state cleanly via flushSync.
  function renderOracle(): string {
    const oracleRenderer = createRenderer(createFuzzHost());
    const oracleContainer = new FuzzElement("root");
    const oracleStore = createDataStore({
      initialData: [{ key: ["fuzz", seed, "k"], value: state.dataVal }],
    });
    const oracleRoot = oracleRenderer.createRoot(oracleContainer, {
      dataStore: oracleStore,
    });
    const OracleCtx = createContext(0);

    function OracleItem({ id, extra }: { id: number; extra: number }) {
      const val = state.itemValues[id];
      const theme = id % 2 === 0 ? readContext(OracleCtx) : -1;
      const ext = id === 1 ? state.externalVal : -1;
      const dat = id === 2 ? readData(dataRes, "k") : -1;
      return createElement(
        "li",
        { "data-id": id, "data-theme": theme },
        `i${id}:v${val}:x${extra}:t${theme}:e${ext}:d${dat}`,
      );
    }

    const list = state.order.map((id) =>
      createElement(OracleItem, { key: id, id, extra: state.theme % 2 }),
    );
    const oracleTree = createElement(
      OracleCtx,
      { value: state.theme },
      createElement(
        "div",
        { className: `t-${state.theme}` },
        createElement(
          "p",
          null,
          `def:${state.deferredInput}/${state.deferredInput}`,
        ),
        createElement(
          Activity,
          { mode: state.hidden ? "hidden" : "visible" },
          createElement("ul", null, list),
        ),
        createElement("em", null, `s${state.asyncStep}`),
      ),
    );

    oracleRenderer.flushSync(() => oracleRoot.render(oracleTree));
    const result = oracleContainer.serialize();
    oracleRoot.unmount();
    return result;
  }

  const renderer = createRenderer(createFuzzHost());
  const container = new FuzzElement("root");
  const root = renderer.createRoot(container, { dataStore });

  renderer.flushSync(() => root.render(createElement(App, null)));
  await waitForHostTurns(2);

  const steps = 14 + randInt(rng, 10);
  for (let step = 0; step < steps; step += 1) {
    const op = randInt(rng, 10);
    const isSync = op < 3; // ~30% sync interrupts, ~70% concurrent transitions/mutations
    const applyUpdate = (fn: () => void) => {
      if (isSync) {
        renderer.flushSync(fn);
      } else {
        yieldCountdown = randInt(rng, 8);
        if (rng() < 0.25) midRenderExternalBump = randInt(rng, 6);
        if (rng() < 0.25) midRenderDataBump = randInt(rng, 6);
        transition(fn);
      }
    };

    switch (op) {
      case 0:
      case 3: {
        // Update one or two items' local state.
        const id = state.order[randInt(rng, state.order.length)];
        const delta = 1 + randInt(rng, 3);
        state.itemValues[id] += delta;
        applyUpdate(() => setItem[id]((prev) => prev + delta));
        break;
      }
      case 1:
      case 4: {
        // Change context theme value.
        state.theme += 1;
        const nextTheme = state.theme;
        applyUpdate(() => setTheme(nextTheme));
        break;
      }
      case 2:
      case 5: {
        // Reorder keyed items (swap or reverse).
        const nextOrder = [...state.order];
        if (rng() < 0.5) {
          nextOrder.reverse();
        } else {
          const a = randInt(rng, nextOrder.length);
          const b = randInt(rng, nextOrder.length);
          [nextOrder[a], nextOrder[b]] = [nextOrder[b], nextOrder[a]];
        }
        state.order = nextOrder;
        applyUpdate(() => setOrder(nextOrder));
        break;
      }
      case 6: {
        // Toggle Activity hidden/visible.
        state.hidden = !state.hidden;
        const nextHidden = state.hidden;
        applyUpdate(() => setHidden(nextHidden));
        break;
      }
      case 7: {
        // Update deferred input (schedules sync + DeferredLane).
        state.deferredInput += 1;
        const nextDef = state.deferredInput;
        if (rng() < 0.5) {
          renderer.flushSync(() => setDeferredInput(nextDef));
        } else {
          yieldCountdown = randInt(rng, 5);
          transition(() => setDeferredInput(nextDef));
        }
        break;
      }
      case 8: {
        // Update external store and/or data store directly.
        if (rng() < 0.5) {
          setExternalStore(state.externalVal + 1, true);
        } else {
          state.dataVal += 1;
          dataStore.hydrate([
            { key: ["fuzz", seed, "k"], value: state.dataVal },
          ]);
        }
        break;
      }
      case 9: {
        // Trigger PreservedSuspense transition and optionally resolve later.
        state.asyncStep += 1;
        const nextStep = state.asyncStep;
        getStepPromise(nextStep);
        yieldCountdown = randInt(rng, 6);
        transition(() => setAsyncStep(nextStep));
        break;
      }
    }

    // Interleave partial host turns so renders pause mid-flight and get interrupted.
    if (rng() < 0.7) {
      await waitForHostTurns(1);
    }

    // Periodically resolve any pending async steps.
    if (rng() < 0.45 && state.resolvedAsyncStep < state.asyncStep) {
      for (let s = state.resolvedAsyncStep + 1; s <= state.asyncStep; s += 1) {
        getStepPromise(s).resolve(`s${s}`);
      }
      state.resolvedAsyncStep = state.asyncStep;
    }
  }

  // Resolve all remaining pending promises and settle completely.
  yieldCountdown = -1;
  midRenderExternalBump = -1;
  midRenderDataBump = -1;
  for (let s = 1; s <= state.asyncStep; s += 1) {
    getStepPromise(s).resolve(`s${s}`);
  }
  state.resolvedAsyncStep = state.asyncStep;

  await act(async () => {
    await waitForHostTurns(15);
  });
  await waitForHostTurns(5);

  // 1. DOM must match a fresh non-interrupted oracle render byte-for-byte.
  const actual = container.serialize();
  const expected = renderOracle();
  expect(actual, `seed=${seed} DOM mismatch`).toBe(expected);

  // 2. Effects must be mounted exactly once for every visible item (and 0 when hidden).
  for (const id of state.order) {
    const expectedCount = state.hidden ? 0 : 1;
    expect(
      activeBeforePaint.get(`bp-${id}`) ?? 0,
      `seed=${seed} beforePaint effect count for item ${id}`,
    ).toBe(expectedCount);
    expect(
      activeReactive.get(`re-${id}`) ?? 0,
      `seed=${seed} reactive effect count for item ${id}`,
    ).toBe(expectedCount);
  }
  expect(activeBeforePaint.size, `seed=${seed} extra beforePaint effects`).toBe(
    state.hidden ? 0 : state.order.length,
  );
  expect(activeReactive.size, `seed=${seed} extra reactive effects`).toBe(
    state.hidden ? 0 : state.order.length,
  );

  // 3. Unmount must abort every effect and release every dataStore watch cleanly.
  root.unmount();
  expect(activeBeforePaint.size, `seed=${seed} leaked beforePaint`).toBe(0);
  expect(activeReactive.size, `seed=${seed} leaked reactive`).toBe(0);
  expect(activeWatches, `seed=${seed} leaked dataStore watches`).toBe(0);
}

// Differential fuzzer: runs the exact same randomized app & update script under
// (a) interrupted/yielded concurrent scheduling (exercising pausing, resuming,
// mixed direct + fiber host updates, nested wrappers, and Suspense fallbacks)
// and (b) uninterrupted synchronous execution, asserting identical DOM and
// effect/cleanup ordering at every settled checkpoint.
async function runDifferentialSeed(seed: number): Promise<void> {
  interface Op {
    kind: "text" | "toggle" | "swap" | "fallback" | "childState";
    payload: number;
    concurrent: boolean;
    yieldAt: number;
  }

  const rng = mulberry32(seed ^ 0x9e3779b9);
  const ops: Op[] = Array.from({ length: 18 }, () => {
    const r = randInt(rng, 5);
    const kind: Op["kind"] =
      r === 0
        ? "text"
        : r === 1
          ? "toggle"
          : r === 2
            ? "swap"
            : r === 3
              ? "fallback"
              : "childState";
    return {
      kind,
      payload: randInt(rng, 4),
      concurrent: rng() < 0.65,
      yieldAt: randInt(rng, 5),
    };
  });

  async function runScenario(interrupted: boolean) {
    const renderer = createRenderer(createFuzzHost());
    const container = new FuzzElement("root");
    const root = renderer.createRoot(container);
    const effectLog: string[] = [];
    const activeEffects = new Map<string, number>();

    let yieldCountdown = -1;
    const maybeYield = () => {
      if (!interrupted) return;
      if (yieldCountdown === 0) {
        yieldCountdown = -1;
        requestPaint();
      } else if (yieldCountdown > 0) {
        yieldCountdown -= 1;
      }
    };

    const gates = new Map<number, Deferred<void>>();
    const getGate = (id: number) => {
      let d = gates.get(id);
      if (d === undefined) {
        d = createDeferred<void>();
        gates.set(id, d);
      }
      return d;
    };

    let setText: StateSetter<number> = () => undefined;
    let setToggle: StateSetter<boolean> = () => undefined;
    let setSwapped: StateSetter<boolean> = () => undefined;
    let setGateId: StateSetter<number> = () => undefined;
    let setChildVal: StateSetter<number> = () => undefined;

    function MiddleComp({ label, gateId }: { label: number; gateId: number }) {
      maybeYield();
      const [childVal, set] = useState(0);
      setChildVal = set;
      if (gateId > 0) readPromise(getGate(gateId).promise);
      useBeforePaint(
        (signal) => {
          effectLog.push(`bp+${label}:${childVal}`);
          activeEffects.set("mid", (activeEffects.get("mid") ?? 0) + 1);
          signal.addEventListener("abort", () => {
            effectLog.push(`bp-${label}:${childVal}`);
            activeEffects.set("mid", (activeEffects.get("mid") ?? 1) - 1);
          });
        },
        [label, childVal],
      );
      return createElement(
        "div",
        { class: `m-${label}` },
        createElement("span", null, `c:${childVal}`),
      );
    }

    function Fallback() {
      maybeYield();
      return createElement("em", null, "wait");
    }

    function App() {
      maybeYield();
      const [text, sText] = useState(0);
      const [toggle, sToggle] = useState(false);
      const [swapped, sSwapped] = useState(false);
      const [gateId, sGate] = useState(0);
      setText = sText;
      setToggle = sToggle;
      setSwapped = sSwapped;
      setGateId = sGate;

      const pair = swapped
        ? [
            createElement("i", { key: "b", title: `t${text}` }, `B${text}`),
            createElement("i", { key: "a", title: `t${text}` }, `A${text}`),
          ]
        : [
            createElement("i", { key: "a", title: `t${text}` }, `A${text}`),
            createElement("i", { key: "b", title: `t${text}` }, `B${text}`),
          ];

      return createElement(
        "section",
        null,
        createElement("p", { title: `lead-${text}` }, `L${text}`),
        createElement(
          Suspense,
          { fallback: createElement(Fallback, null) },
          createElement(
            "div",
            null,
            createElement("b", null, `head-${text}`),
            createElement(MiddleComp, { label: text, gateId }),
            toggle ? createElement("u", null, "on") : null,
          ),
        ),
        createElement("div", null, pair),
      );
    }

    renderer.flushSync(() => root.render(createElement(App, null)));
    let nextGate = 0;

    for (const op of ops) {
      const dispatch = (fn: () => void) => {
        if (!interrupted || !op.concurrent) {
          renderer.flushSync(fn);
        } else {
          yieldCountdown = op.yieldAt;
          if (op.kind === "fallback") fn();
          else transition(fn);
        }
      };

      switch (op.kind) {
        case "text":
          dispatch(() => setText((v) => v + 1));
          break;
        case "toggle":
          dispatch(() => setToggle((v) => !v));
          break;
        case "swap":
          dispatch(() => setSwapped((v) => !v));
          break;
        case "childState":
          dispatch(() => setChildVal((v) => v + 1 + op.payload));
          break;
        case "fallback": {
          nextGate += 1;
          const id = nextGate;
          getGate(id);
          dispatch(() => setGateId(id));
          break;
        }
      }

      if (interrupted && op.concurrent) {
        await waitForHostTurns(1);
      }
      if (!interrupted && nextGate > 0) {
        for (const g of gates.values()) g.resolve();
        await waitForHostTurns(4);
      }
    }

    yieldCountdown = -1;
    for (const g of gates.values()) g.resolve();
    await act(async () => {
      await waitForHostTurns(10);
    });
    await waitForHostTurns(4);

    const dom = container.serialize();
    const midCount = activeEffects.get("mid") ?? 0;
    root.unmount();
    expect(activeEffects.get("mid") ?? 0, `seed=${seed} leaked effect`).toBe(0);
    return { dom, midCount };
  }

  const syncResult = await runScenario(false);
  const interruptedResult = await runScenario(true);
  expect(interruptedResult.dom, `diff seed=${seed} DOM mismatch`).toBe(
    syncResult.dom,
  );
  expect(interruptedResult.midCount, `diff seed=${seed} effect count`).toBe(1);
}

describe("paused-render resuming fuzzer", () => {
  const singleSeed = process.env.FIG_RESUMING_FUZZ_SEED;
  const seedCount = Number(process.env.FIG_RESUMING_FUZZ_SEEDS ?? 150);

  it(
    singleSeed !== undefined
      ? `matches non-interrupted oracle for seed ${singleSeed}`
      : `matches non-interrupted oracle across ${seedCount} randomized seeds`,
    async () => {
      if (singleSeed !== undefined) {
        const s = Number(singleSeed);
        for (let offset = 0; offset < 16; offset += 1) {
          transition(() => {});
          await runFuzzSeed(s);
        }
        return;
      }
      for (let seed = 1; seed <= seedCount; seed += 1) {
        await runFuzzSeed(seed);
      }
    },
    60_000,
  );

  it(`matches uninterrupted sync execution across ${seedCount} differential seeds`, async () => {
    for (let seed = 1; seed <= seedCount; seed += 1) {
      await runDifferentialSeed(seed);
    }
  }, 60_000);
});
