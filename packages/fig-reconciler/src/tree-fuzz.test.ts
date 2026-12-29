import {
  Activity,
  createContext,
  createDataStore,
  createElement as h,
  dataResource,
  ErrorBoundary,
  type FigNode,
  type Props,
  readContext,
  readData,
  readPromise,
  type StateSetter,
  Suspense,
  transition,
  useBeforePaint,
  useDeferredValue,
  useMemo,
  useReactive,
  useState,
  useSyncExternalStore,
} from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { createRenderer, type HostConfig } from "./index.ts";
import { IdleLane, runWithPriority } from "./lanes.ts";
import { requestPaint } from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";

// Random component trees under random updates and interruptions. Once every
// update has settled, the tree must match a fresh render of the same state.
class Text {
  parentNode: Element | null = null;
  hidden = false;
  constructor(public nodeValue: string) {}
  serialize(): string {
    return this.hidden ? "" : `"${this.nodeValue}"`;
  }
}

class Element {
  childNodes: (Element | Text)[] = [];
  parentNode: Element | null = null;
  hidden = false;
  constructor(
    public type: string,
    public props: Props,
  ) {}
  insertBefore(node: Element | Text, before: Element | Text | null): void {
    node.parentNode?.removeChild(node);
    const index =
      before === null
        ? this.childNodes.length
        : this.childNodes.indexOf(before);
    if (index === -1) throw new Error("insertBefore: not a child");
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
  }
  removeChild(node: Element | Text): void {
    const index = this.childNodes.indexOf(node);
    if (index === -1) throw new Error("removeChild: not a child");
    this.childNodes.splice(index, 1);
    node.parentNode = null;
  }
  serialize(): string {
    if (this.hidden) return "";
    const { children: _, ...rest } = this.props;
    return `<${this.type} ${JSON.stringify(rest)}>${this.childNodes
      .map((child) => child.serialize())
      .join("")}</>`;
  }
}

const host: HostConfig<Element, Element, Text> = {
  createInstance: (type, props) => new Element(type, props),
  createTextInstance: (text) => new Text(text),
  appendInitialChild: (parent, child) => parent.insertBefore(child, null),
  finalizeInitialInstance: () => undefined,
  insertBefore: (parent, child, before) => parent.insertBefore(child, before),
  removeChild: (parent, child) => parent.removeChild(child),
  commitUpdate: (instance, previous, next) => {
    if (instance.props !== previous) {
      const { children: _a, ...a } = instance.props;
      const { children: _b, ...b } = previous;
      expect(a).toEqual(b);
    }
    instance.props = next;
  },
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

function random(seed: number): (max: number) => number {
  let a = seed >>> 0;
  return (max) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
}

type Kind =
  | "div"
  | "group"
  | "provider"
  | "slot"
  | "suspense"
  | "activity"
  | "boundary"
  | "wide";

interface NodeState {
  kind: Kind;
  n: number;
  // Suspense gate, Activity visibility, or an error, by kind.
  on: boolean;
  kids: number[];
}

const Theme = createContext(0);
const Other = createContext("o");

class World {
  states = new Map<number, NodeState>();
  gates = new Map<string, { promise: Promise<void>; open: () => void }>();
  store = 0;
  data = 0;
  nextId = 1;

  gate(key: string) {
    let gate = this.gates.get(key);
    if (gate === undefined) {
      let open!: () => void;
      const promise = new Promise<void>((resolve) => (open = resolve));
      gate = { promise, open };
      this.gates.set(key, gate);
    }
    return gate;
  }
}

function build(world: World, rand: (max: number) => number, depth: number) {
  const id = world.nextId++;
  const kinds: Kind[] = [
    "div",
    "div",
    "group",
    "provider",
    "slot",
    "suspense",
    "activity",
    "boundary",
    "wide",
  ];
  const kind = depth === 0 ? "div" : kinds[rand(kinds.length)];
  const kids: number[] = [];
  const count = depth === 0 ? 0 : kind === "wide" ? 34 + rand(6) : 1 + rand(4);
  for (let i = 0; i < count; i += 1)
    kids.push(build(world, rand, kind === "wide" ? 0 : depth - 1));
  world.states.set(id, { kind, n: 0, on: false, kids });
  return id;
}

const resource = dataResource<[World], number>({
  key: () => ["tree-fuzz"],
  load: (_args) => 0,
});

function createApp(
  world: World,
  onRender: () => void,
  settled: boolean,
  log: { active: Map<string, number>; renders: number },
) {
  // Every instance of a node: only the committed one keeps an update, and a
  // render that never commits must not hide it.
  const setters = new Map<number, Set<StateSetter<NodeState>>>();
  const bindSetter = (id: number, set: StateSetter<NodeState>) => {
    const instances = setters.get(id);
    if (instances === undefined) setters.set(id, new Set([set]));
    else instances.add(set);
  };
  const listeners = new Set<() => void>();

  function Leaf({ id, n }: { id: number; n: number }) {
    onRender();
    const theme = id % 3 === 0 ? readContext(Theme) : -1;
    const other = id % 5 === 0 ? readContext(Other) : "";
    return h("i", { n, theme, other }, `${id}`);
  }

  function Gate({ id, n, on }: { id: number; n: number; on: boolean }) {
    onRender();
    if (on && !settled) readPromise(world.gate(`${id}:${n}`).promise);
    return h("em", null, `${n}`);
  }

  function Bomb({ on }: { on: boolean }) {
    onRender();
    if (on) throw new Error("bomb");
    return null;
  }

  function Slot({ id, children }: { id: number; children?: FigNode }) {
    onRender();
    const [n, set] = useState(() => world.states.get(-id)?.n ?? 0);
    const setNode = useMemo(
      () => ((state: NodeState) => set(state.n)) as StateSetter<NodeState>,
      [],
    );
    bindSetter(-id, setNode);
    return h(Theme, { value: n }, h("s", { n }, children));
  }

  function Node({ id }: { id: number }): FigNode {
    onRender();
    log.renders += 1;
    const [state, set] = useState(() => world.states.get(id)!);
    bindSetter(id, set);
    const deferred = useDeferredValue(state.n);
    const store =
      id % 4 === 0
        ? useSyncExternalStore(
            (notify) => {
              listeners.add(notify);
              return () => listeners.delete(notify);
            },
            () => world.store,
          )
        : -1;
    const data = id % 7 === 0 ? readData(resource, world) : -1;
    const track = (key: string, signal: AbortSignal) => {
      log.active.set(key, (log.active.get(key) ?? 0) + 1);
      signal.addEventListener("abort", () => {
        log.active.set(key, log.active.get(key)! - 1);
      });
    };
    useBeforePaint(
      (signal) => {
        track(`p${id}:${state.n}`, signal);
      },
      [state.n],
    );
    useReactive(
      (signal) => {
        track(`r${id}:${state.n}`, signal);
      },
      [state.n],
    );

    const { kind, n, on, kids } = state;
    const list: FigNode[] = kids.map((kid) => h(Node, { key: kid, id: kid }));
    const own = h(Leaf, { id, n });
    const props = { id, n, deferred, store, data };
    switch (kind) {
      case "div":
        return h("div", props, own, list);
      case "group":
        return [own, ...list];
      case "wide":
        return h("ul", props, list);
      case "provider":
        return h(Other, { value: `v${n}` }, h("div", props, list, own));
      case "slot":
        return h(Slot, { id }, own, list);
      case "suspense":
        return h(
          Suspense,
          { fallback: h("b", null, "wait") },
          own,
          h(Gate, { id, n, on }),
          list,
        );
      case "activity":
        return h(Activity, { mode: on ? "hidden" : "visible" }, own, list);
      case "boundary":
        return h(
          ErrorBoundary,
          { key: on ? "bad" : "good", fallback: h("b", null, `e${n}`) },
          own,
          list,
          h(Bomb, { on }),
        );
    }
  }

  return { Node, setters, listeners };
}

async function run(seed: number): Promise<number> {
  const rand = random(seed);
  const world = new World();
  const rootId = build(world, rand, 3);
  const log = { active: new Map<string, number>(), renders: 0 };
  let countdown = -1;
  const app = createApp(
    world,
    () => {
      if (countdown-- === 0) requestPaint();
    },
    false,
    log,
  );
  const renderer = createRenderer(host);
  const container = new Element("root", {});
  const dataStore = createDataStore();
  dataStore.hydrate([{ key: ["tree-fuzz"], value: 0 }]);
  const errors: unknown[] = [];
  const root = renderer.createRoot(container, {
    dataStore,
    onUncaughtError: (error) => errors.push(error),
  });
  renderer.flushSync(() => root.render(h(app.Node, { id: rootId })));

  const steps = 10 + rand(14);
  for (let step = 0; step < steps; step += 1) {
    const update = () => {
      const count = 1 + rand(3);
      for (let i = 0; i < count; i += 1) {
        const ids = [...world.states.keys()];
        const id = ids[rand(ids.length)];
        const old = world.states.get(id)!;
        const next = { ...old, kids: old.kids.slice() };
        const op = rand(id < 0 ? 1 : 9);
        if (op <= 3) next.n += 1;
        else if (op === 4 || op === 5) {
          next.on = !next.on;
          next.n += rand(2);
        } else if (op === 6 && next.kids.length > 1) {
          const from = rand(next.kids.length);
          const [kid] = next.kids.splice(from, 1);
          next.kids.splice(rand(next.kids.length + 1), 0, kid);
        } else if (op === 7 && next.kids.length > 0) {
          next.kids.splice(rand(next.kids.length), 1);
        } else {
          next.kids.splice(
            rand(next.kids.length + 1),
            0,
            build(world, rand, rand(2)),
          );
        }
        world.states.set(id, next);
        if (id > 0 && next.kind === "slot" && !world.states.has(-id))
          world.states.set(-id, { kind: "div", n: 0, on: false, kids: [] });
        for (const set of app.setters.get(id) ?? []) set(next);
      }
    };
    countdown = rand(3) === 0 ? -1 : rand(40);
    const how = rand(10);
    if (how < 3) renderer.flushSync(update);
    else if (how < 8) transition(update);
    else if (how === 8) update();
    else runWithPriority(IdleLane, update);
    if (rand(6) === 0) {
      world.store += 1;
      for (const notify of Array.from(app.listeners)) notify();
    }
    if (rand(6) === 0) {
      world.data += 1;
      dataStore.hydrate([{ key: ["tree-fuzz"], value: world.data }]);
    }
    if (rand(3) === 0) {
      for (const gate of world.gates.values()) if (rand(2) === 0) gate.open();
    }
    await waitForHostTurns(rand(3));
  }

  countdown = -1;
  for (let i = 0; i < 40; i += 1) {
    for (const gate of world.gates.values()) gate.open();
    await waitForHostTurns(1);
  }
  expect(errors, `seed ${seed}`).toEqual([]);

  const expected = new Element("root", {});
  const oracleLog = { active: new Map<string, number>(), renders: 0 };
  const oracle = createApp(world, () => undefined, true, oracleLog);
  const oracleStore = createDataStore();
  oracleStore.hydrate([{ key: ["tree-fuzz"], value: world.data }]);
  const oracleRenderer = createRenderer(host);
  const oracleRoot = oracleRenderer.createRoot(expected, {
    dataStore: oracleStore,
  });
  renderer.flushSync(() => undefined);
  oracleRenderer.flushSync(() =>
    oracleRoot.render(h(oracle.Node, { id: rootId })),
  );
  await waitForHostTurns(12);
  expect(container.serialize(), `seed ${seed}`).toBe(expected.serialize());
  const live = (map: Map<string, number>) =>
    Object.fromEntries(
      [...map]
        .filter(([, n]) => n !== 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  expect(live(log.active), `seed ${seed}`).toEqual(live(oracleLog.active));

  root.unmount();
  oracleRoot.unmount();
  await waitForHostTurns(6);
  expect(live(log.active), `seed ${seed}`).toEqual({});
  return log.renders;
}

afterEach(() => waitForHostTurns());

const first = Number(process.env.FIG_TREE_FUZZ_SEED ?? 1);
const count = Number(process.env.FIG_TREE_FUZZ_SEEDS ?? 60);

it(`settles ${count} random trees like a fresh render`, async () => {
  let renders = 0;
  const failed: string[] = [];
  for (let seed = first; seed < first + count; seed += 1) {
    try {
      renders += await run(seed);
    } catch (error) {
      if (count === 1) throw error;
      failed.push(`${seed}: ${String((error as Error).message).slice(0, 160)}`);
    }
  }
  if (process.env.FIG_TREE_FUZZ_VERBOSE)
    process.stderr.write(`renders ${renders}\n`);
  expect(failed).toEqual([]);
}, 3_600_000);
