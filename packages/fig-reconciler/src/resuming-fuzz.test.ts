import {
  Activity,
  createContext,
  createDataStore,
  createElement,
  dataResource,
  type EffectCallback,
  ErrorBoundary,
  type FigNode,
  readContext,
  readData,
  readPromise,
  Suspense,
  type StateSetter,
  transition,
  useActionState,
  useBeforeLayout,
  useBeforePaint,
  useDeferredValue,
  useMemo,
  useOptimistic,
  useReactive,
  useStableEvent,
  useState,
  useSyncExternalStore,
  useTransition,
} from "@bgub/fig";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createRenderer, type HostConfig } from "./index.ts";
import {
  claimNextRetryLane,
  claimNextTransitionLane,
  RetryLane4,
  TransitionLane10,
} from "./lanes.ts";
import { requestPaint } from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";

// Runs random apps twice, with and without keeping the results of components
// that finished in an interrupted render. Every step must look the same and run
// the same effects in the same order.

const seeds = Number(process.env.FIG_RESUMING_FUZZ_SEEDS ?? 150);
const firstSeed = Number(process.env.FIG_RESUMING_FUZZ_SEED ?? 1);

type Random = (below: number) => number;

function mulberry32(seed: number): Random {
  let a = seed >>> 0;
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

class TestNode {
  children: TestNode[] = [];
  parent: TestNode | null = null;
  hidden = false;
  constructor(
    readonly type: string | null,
    public value: unknown = "",
  ) {}

  insert(child: TestNode, before: TestNode | null): void {
    child.parent?.remove(child);
    const index = before === null ? -1 : this.children.indexOf(before);
    if (index < 0) this.children.push(child);
    else this.children.splice(index, 0, child);
    child.parent = this;
  }

  remove(child: TestNode): void {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parent = null;
  }

  serialize(): string {
    if (this.hidden) return "";
    if (this.type === null) return String(this.value);
    const children = this.children.map((child) => child.serialize()).join("");
    return `<${this.type} ${String(this.value)}>${children}</${this.type}>`;
  }
}

// Calls `visit` for each host fiber that a render begins. Keeping results does
// not change those, so both runs can pause at the same fiber.
function createHost(
  visit: () => void,
): HostConfig<TestNode, TestNode, TestNode> {
  return {
    createInstance(type, props) {
      visit();
      return new TestNode(type, props.title);
    },
    createTextInstance: (text) => new TestNode(null, text),
    appendInitialChild: (parent, child) => parent.insert(child, null),
    finalizeInitialInstance() {},
    shouldCommitUpdate() {
      visit();
      return false;
    },
    setTextContent(instance, text) {
      instance.children = text === "" ? [] : [new TestNode(null, text)];
    },
    insertBefore: (parent, child, before) => parent.insert(child, before),
    removeChild: (parent, child) => parent.remove(child),
    commitUpdate(instance, _previous, next) {
      instance.value = next.title;
    },
    commitTextUpdate(text, value) {
      text.value = value;
    },
    hideInstance: (instance) => void (instance.hidden = true),
    unhideInstance: (instance) => void (instance.hidden = false),
    hideTextInstance: (text) => void (text.hidden = true),
    unhideTextInstance: (text) => void (text.hidden = false),
  };
}

const kinds = [
  "div",
  "div",
  "div",
  "activity",
  "suspense",
  "error",
  "context0",
  "context1",
  "list",
] as const;

const hooks = [
  "state",
  "optimistic",
  "action",
  "transition",
  "memo",
  "deferred",
  "stable",
  "reactive",
  "reactive-deps",
  "paint",
  "layout",
  "store",
  "data",
  "async-data",
  "context0",
  "context1",
] as const;

interface Plan {
  kind: (typeof kinds)[number];
  hooks: (typeof hooks)[number][];
  children: number[];
  // The same elements every time, the same props, or new props.
  elements: number;
  repeated: boolean;
  dataKey: number;
  parent: number;
}

interface NodeState {
  value: number;
  hidden: boolean;
  // Wins over `hidden`.
  shown: boolean;
  suspended: number;
  broken: boolean;
  rotation: number;
  short: boolean;
}

interface Handles {
  set?: StateSetter<NodeState>;
  setState?: StateSetter<number>;
  setOptimistic?: StateSetter<number>;
  start?: ReturnType<typeof useTransition>[1];
  act?: (gate: string) => void;
  event?: () => string;
}

function createPlans(random: Random): Plan[] {
  const plans = Array.from({ length: 8 + random(14) }, (_, id): Plan => ({
    kind: id === 0 ? "div" : kinds[random(kinds.length)],
    hooks: Array.from({ length: random(5) }, () => hooks[random(hooks.length)]),
    children: [],
    elements: random(3),
    repeated: random(8) === 0,
    dataKey: random(3),
    parent: id === 0 ? -1 : random(id),
  }));
  plans.forEach((plan, id) => plans[plan.parent]?.children.push(id));
  return plans;
}

async function run(
  seed: number,
  keepResults: boolean,
): Promise<{ steps: string[]; log: string[] }> {
  // Lanes come from global pools. Both runs start at the same place.
  while (claimNextTransitionLane() !== TransitionLane10);
  while (claimNextRetryLane() !== RetryLane4);

  const random = mulberry32(seed);
  const plans = createPlans(random);
  const log: string[] = [];
  const live = new Map<string, number>();
  const contexts = [createContext(0), createContext(0)];
  const handles = plans.map((): Handles => ({}));

  let pauseAfter = -1;
  let whilePaused: (() => void) | null = null;
  const visit = () => {
    if (pauseAfter-- !== 0) return;
    whilePaused?.();
    whilePaused = null;
    requestPaint();
  };

  let snapshot = 0;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const notify = () => [...listeners].forEach((listener) => listener());

  let version = 0;
  const store = createDataStore();
  const asyncData = dataResource<[number], string>({
    key: (id) => ["async", id],
    load: async () => {
      const loaded = version;
      await Promise.resolve();
      return `v${loaded}`;
    },
  });
  const syncData = dataResource<[number], string>({
    key: (id) => ["sync", id],
    load: () => `s${version}`,
  });

  const gates = new Map<
    string,
    { promise: Promise<string>; open: () => void }
  >();
  const gate = (key: string) => {
    let entry = gates.get(key);
    if (entry === undefined) {
      let open = () => {};
      const promise = new Promise<string>((resolve) => {
        open = () => resolve(key);
      });
      gates.set(key, (entry = { promise, open }));
    }
    return entry;
  };

  const track =
    (name: string, value: number): EffectCallback =>
    (signal) => {
      log.push(`+${name}:${value}`);
      live.set(name, (live.get(name) ?? 0) + 1);
      signal.addEventListener("abort", () => {
        log.push(`-${name}:${value}`);
        live.set(name, live.get(name)! - 1);
      });
    };

  let setTwins: StateSetter<number>[] = [];
  function Twin() {
    const [count, set] = useState(0);
    useBeforePaint((signal) => {
      setTwins = [...setTwins.slice(-3), set];
      return track("twin", 0)(signal);
    }, []);
    return createElement("u", null, count);
  }
  const twin = createElement(Twin, null);
  const twins = createElement("p", { key: "twins" }, twin, twin);

  function useHook(
    hook: Plan["hooks"][number],
    name: string,
    id: number,
    value: number,
  ): string | number {
    const handle = handles[id];
    const { dataKey } = plans[id];
    switch (hook) {
      case "state": {
        const [state, set] = useState(0);
        handle.setState = set;
        return state;
      }
      case "optimistic": {
        const [optimistic, set] = useOptimistic(value);
        handle.setOptimistic = set;
        return optimistic;
      }
      case "action": {
        const [count, act, pending] = useActionState(
          async (previous: number, key: string, _signal: AbortSignal) => {
            await gate(key).promise;
            return previous + 1;
          },
          0,
        );
        handle.act = act;
        return `${count}${pending}`;
      }
      case "transition": {
        const [pending, start] = useTransition();
        handle.start = start;
        return String(pending);
      }
      case "memo":
        return useMemo(() => value * 2, [value]);
      case "deferred":
        return useDeferredValue(value);
      case "stable":
        handle.event = useStableEvent(() => String(value));
        return "";
      case "reactive":
        useReactive(track(name, value), []);
        return "";
      case "reactive-deps":
        useReactive(track(name, value), [value]);
        return "";
      case "paint":
        useBeforePaint(track(name, value), [value]);
        return "";
      case "layout":
        useBeforeLayout(track(name, value), []);
        return "";
      case "store":
        return useSyncExternalStore(subscribe, () => snapshot);
      case "data":
        return readData(syncData, dataKey);
      case "async-data":
        return readData(asyncData, dataKey);
      case "context0":
        return readContext(contexts[0]);
      case "context1":
        return readContext(contexts[1]);
    }
  }

  const elements: FigNode[] = [];
  function Node({ id, value }: { id: number; value?: number }): FigNode {
    const plan = plans[id];
    const [state, set] = useState<NodeState>({
      value: 0,
      hidden: false,
      shown: false,
      suspended: 0,
      broken: false,
      rotation: 0,
      short: false,
    });
    handles[id].set = set;
    const read = plan.hooks.map((hook, index) =>
      useHook(hook, `${hook}${id}.${index}`, id, state.value),
    );
    if (state.broken) throw new Error(`Node ${id} is broken.`);
    if (state.suspended > 0)
      read.push(readPromise(gate(`${id}.${state.suspended}`).promise));

    const children = plan.children.map((child) => {
      const element = () =>
        createElement(Node, {
          key: child,
          id: child,
          value: plan.elements === 2 ? state.value : undefined,
        });
      return plan.elements === 0 ? (elements[child] ??= element()) : element();
    });
    if (children.length > 0)
      children.push(...children.splice(0, state.rotation % children.length));
    if (state.short) children.pop();

    const title = String(state.value);
    return [
      createElement(
        "b",
        { key: "line", title },
        `${id}:${state.value}:${value ?? ""}:${read.join()}`,
      ),
      wrap(plan.kind, state, children),
      plan.repeated ? twins : null,
    ];
  }

  function wrap(
    kind: Plan["kind"],
    state: NodeState,
    children: FigNode[],
  ): FigNode {
    const key = "content";
    switch (kind) {
      case "div":
        return createElement(
          "div",
          { key, title: String(state.value) },
          children,
        );
      case "activity": {
        const mode = state.hidden && !state.shown ? "hidden" : "visible";
        return createElement(Activity, { key, mode }, children);
      }
      case "suspense":
        return createElement(Suspense, { key, fallback: "wait" }, children);
      case "error":
        return createElement(ErrorBoundary, { key, fallback: "!" }, children);
      case "context0":
      case "context1":
        return createElement(
          contexts[kind === "context0" ? 0 : 1],
          { key, value: state.value },
          children,
        );
      case "list":
        return children;
    }
  }

  const hasErrorBoundary = (id: number): boolean => {
    for (let at = plans[id].parent; at >= 0; at = plans[at].parent)
      if (plans[at].kind === "error") return true;
    return false;
  };

  function update(id: number, operation: number): void {
    const { set, setState } = handles[id];
    const change = (next: (state: NodeState) => Partial<NodeState>) =>
      set?.((state) => ({ ...state, ...next(state) }));
    switch (operation) {
      case 0:
        return change((state) => ({
          hidden: !state.hidden,
          shown: false,
          value: state.value + 1,
        }));
      case 1:
      case 2:
        return change((state) => ({ hidden: !state.hidden, shown: false }));
      case 3:
        return change((state) => ({ suspended: state.suspended + 1 }));
      case 4:
        return change(() => ({ suspended: 0 }));
      case 5:
        if (!hasErrorBoundary(id)) return;
        return change((state) => ({ broken: !state.broken }));
      case 6:
        return change((state) => ({ rotation: state.rotation + 1 }));
      case 7:
        return change((state) => ({ short: !state.short }));
      case 8:
        return setState?.((count) => count + 1);
      case 17:
        return change(() => ({ shown: true }));
      case 18:
        return change(() => ({ hidden: true }));
      default:
        return change((state) => ({ value: state.value + 1 }));
    }
  }

  const renderer = createRenderer(createHost(visit));
  const container = new TestNode("root");
  const root = renderer.createRoot(container, {
    dataStore: store,
    onUncaughtError: (error) => void log.push(`uncaught ${String(error)}`),
    onRecoverableError: (error) =>
      void log.push(`recoverable ${String(error)}`),
  });
  renderer.flushSync(() => root.render(createElement(Node, { id: 0 })));
  await waitForHostTurns(2);

  // From here on, only saved results are kept in new weak maps.
  if (!keepResults) vi.stubGlobal("WeakMap", ForgetfulWeakMap);
  const steps = [container.serialize()];
  for (let step = 0; step < 22; step += 1) {
    const id = random(plans.length);
    const other = random(plans.length);
    const operation = random(17);
    const otherOperation = random(17);
    const key = `k${random(4)}`;
    if (random(8) > 0) pauseAfter = random(28);
    whilePaused =
      [
        () => void (snapshot += 1),
        () => {
          snapshot += 1;
          notify();
        },
        () => {
          version += 1;
          store.invalidateData(asyncData, plans[id].dataKey);
        },
        () => queueMicrotask(() => update(other, 16)),
      ][random(6)] ?? null;

    switch (random(12)) {
      case 0:
        handles[id].act?.(key);
        break;
      case 1:
        handles.find(({ start }) => start)?.start!(async (_signal, resume) => {
          update(other, otherOperation);
          for (const { setOptimistic } of handles)
            setOptimistic?.((value) => value + 10);
          await gate(key).promise;
          resume(() => update(id, 16));
        });
        break;
      case 2:
        for (const { open } of gates.values()) if (random(2) === 0) open();
        break;
      case 3:
      case 4:
        renderer.flushSync(() => update(id, operation));
        break;
      case 5:
        update(id, operation);
        update(other, otherOperation);
        break;
      case 6:
        transition(() => {
          update(other, otherOperation);
          handles[id].setOptimistic?.((value) => value + 10);
        });
        break;
      case 7:
      case 8:
        transition(() => {
          update(id, operation);
          update(other, otherOperation);
        });
        break;
      case 9: {
        // Hides content that a paused render shows and updates.
        const activity = plans.findIndex(
          ({ kind }, at) => kind === "activity" && at >= other,
        );
        if (activity < 0) break;
        transition(() => {
          update(activity, 17);
          for (const child of plans[activity].children) update(child, 16);
        });
        await waitForHostTurns(1);
        renderer.flushSync(() => update(activity, 18));
        break;
      }
      default:
        transition(() => update(id, operation));
    }
    if (setTwins.length > 0 && random(5) === 0)
      setTwins[random(setTwins.length)]((count) => count + 1);
    switch (random(12)) {
      case 0:
        snapshot += 1;
        notify();
        break;
      case 1:
        version += 1;
        store.invalidateData(asyncData, random(3));
        break;
      case 2:
        store.hydrate([{ key: ["sync", 0], value: `h${step}` }]);
    }
    await waitForHostTurns(random(3));
    steps.push(
      container.serialize(),
      handles
        .map(({ event }) => {
          try {
            return event?.() ?? "";
          } catch {
            return "not committed";
          }
        })
        .join(),
    );
  }

  pauseAfter = -1;
  for (let turn = 0; turn < 4; turn += 1) {
    for (const { open } of gates.values()) open();
    await waitForHostTurns(12);
  }
  steps.push(container.serialize());
  renderer.flushSync(() => root.unmount());
  await waitForHostTurns(2);
  vi.unstubAllGlobals();
  steps.push(
    `leaked ${[...live].filter(([, count]) => count !== 0).join()} ${listeners.size}`,
  );
  return { steps, log };
}

let forgotten = 0;
class ForgetfulWeakMap extends WeakMap<object, unknown> {
  override get(key: object): undefined {
    if (super.has(key)) forgotten += 1;
  }
}

beforeAll(() => {
  vi.spyOn(performance, "now").mockReturnValue(100);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  vi.restoreAllMocks();
});

it(
  `keeping results changes nothing in ${seeds} random apps`,
  async () => {
    for (let seed = firstSeed; seed < firstSeed + seeds; seed += 1) {
      const expected = await run(seed, false);
      const actual = await run(seed, true);
      expect(actual, `FIG_RESUMING_FUZZ_SEED=${seed}`).toEqual(expected);
      expect(expected.steps.at(-1)).toBe("leaked  0");
      expect(expected.log.filter((entry) => entry.startsWith("un"))).toEqual(
        [],
      );
    }
    // The apps do interrupt renders that then have something to reuse.
    if (seeds >= 100) expect(forgotten).toBeGreaterThan(seeds);
  },
  10_000 + seeds * 200,
);
