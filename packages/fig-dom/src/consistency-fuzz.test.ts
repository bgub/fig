// Randomized consistency fuzzer: every batch updates every counter, so any
// commit where two visible counters disagree is a torn commit.
import {
  Activity,
  createElement as h,
  readPromise,
  Suspense,
  transition,
  useBeforePaint,
  useState,
} from "@bgub/fig";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import {
  deferred,
  FakeElement,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";
import { IdleLane, runWithPriority } from "../../fig-reconciler/src/lanes.ts";
import * as scheduler from "../../fig-reconciler/src/scheduler.ts";

installFakeDocument();

afterEach(() => {
  vi.restoreAllMocks();
});

function visibleCounters(node: FakeElement, out: string[] = []): string[] {
  for (const child of node.childNodes as unknown as FakeElement[]) {
    if (child.nodeType !== 1 || child.style?.display === "none") continue;
    const id = child.attributes?.["data-c"];
    if (id !== undefined) out.push(child.textContent);
    else visibleCounters(child, out);
  }
  return out;
}

function rng(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const env =
  (
    globalThis as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process?.env ?? {};

// Run deeper sweeps with:
// FUZZ_SEEDS=5000 FUZZ_YIELD_SEEDS=5000 pnpm --filter @bgub/fig-dom exec vitest run src/consistency-fuzz.test.ts
const SEEDS = Number(env.FUZZ_SEEDS ?? 40);
const YIELD_SEEDS = Number(env.FUZZ_YIELD_SEEDS ?? 300);
const STEPS = 14;
const COUNTER_COUNT = 7;

async function runFuzzSeed(seed: number, injectYields: boolean) {
  const rand = rng(seed);
  const gates = new Map<number, ReturnType<typeof deferred<void>>>();
  const suspendAt = new Set<number>();
  const gate = (n: number) => {
    let g = gates.get(n);
    if (!g) gates.set(n, (g = deferred<void>()));
    return g;
  };
  const setters: ((u: (n: number) => number) => void)[] = [];
  function Counter({ id, suspends }: { id: number; suspends: boolean }) {
    const [n, set] = useState(0);
    setters[id] = set;
    if (suspends && suspendAt.has(n)) readPromise(gate(n).promise);
    useBeforePaint(() => {
      check();
      return undefined;
    });
    return h("span", { "data-c": String(id) }, String(n));
  }
  let setHiddenA!: (b: boolean) => void;
  let setHiddenB!: (b: boolean) => void;
  const torn: string[] = [];
  const trace: string[] = [];
  let container!: FakeElement;
  let lastChecked = "";
  const check = () => {
    const values = visibleCounters(container);
    const snapshot = `${values.join(",")} | ${container.textContent}`;
    if (snapshot === lastChecked) return;
    lastChecked = snapshot;
    trace.push(`  commit ${snapshot}`);
    if (new Set(values).size > 1) torn.push(values.join(","));
  };
  function Checker() {
    useBeforePaint(() => {
      check();
    });
    return null;
  }
  let renderTick = 0;
  function App() {
    const [hiddenA, sha] = useState(false);
    const [hiddenB, shb] = useState(false);
    setHiddenA = sha;
    setHiddenB = shb;
    return h(
      "div",
      null,
      h(Counter, { id: 0, suspends: false }),
      h(
        Suspense,
        { fallback: h("i", null, "L1") },
        h(Counter, { id: 1, suspends: true }),
      ),
      h(
        Activity,
        { mode: hiddenA ? "hidden" : "visible" },
        h("b", null, h(Counter, { id: 2, suspends: false })),
      ),
      h(
        Activity,
        { mode: hiddenA ? "hidden" : "visible" },
        h(
          Suspense,
          { fallback: h("i", null, "L3") },
          h(Counter, { id: 3, suspends: true }),
        ),
      ),
      h(
        Suspense,
        { fallback: h("i", null, "L4") },
        h(
          Activity,
          { mode: hiddenA ? "hidden" : "visible" },
          h(Counter, { id: 4, suspends: true }),
        ),
      ),
      h(
        Suspense,
        { fallback: h("i", null, "L5") },
        h(Counter, { id: 5, suspends: true }),
        h(
          Activity,
          { mode: hiddenB ? "hidden" : "visible" },
          h(Counter, { id: 6, suspends: false }),
        ),
      ),
      h(Checker, { n: renderTick++ }),
    );
  }

  container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  flushSync(() => root.render(h(App, null)));

  let total = 0;
  const ops: string[] = [];
  const scheduleBatch = (kind: "default" | "transition" | "sync" | "idle") => {
    total++;
    if (rand() < 0.4) suspendAt.add(total);
    const bump = () => setters.forEach((s) => s((n) => n + 1));
    trace.push(
      `op ${kind} +${total}${suspendAt.has(total) ? " (suspends)" : ""}`,
    );
    ops.push(`${kind}+${total}`);
    if (kind === "default") bump();
    else if (kind === "transition") transition(bump);
    else if (kind === "sync") flushSync(bump);
    else runWithPriority(IdleLane, bump);
  };

  let yieldBudget = injectYields ? 3 : 0;
  let yieldTicks = 0;
  if (injectYields) {
    const origShouldYield = scheduler.shouldYieldToHost;
    vi.spyOn(scheduler, "shouldYieldToHost").mockImplementation(() => {
      if (yieldBudget > 0 && ++yieldTicks % 3 === 0) {
        yieldBudget--;
        const p = rand();
        const kind = p < 0.35 ? "default" : p < 0.7 ? "transition" : "idle";
        scheduleBatch(kind);
        return true;
      }
      return origShouldYield();
    });
  }

  for (let step = 0; step < STEPS; step++) {
    const r = rand();
    if (r < 0.52) {
      const p = rand();
      const kind =
        p < 0.25
          ? "default"
          : p < 0.55
            ? "transition"
            : p < 0.75
              ? "sync"
              : "idle";
      scheduleBatch(kind);
    } else if (r < 0.72) {
      const target = rand() < 0.6 ? "A" : "B";
      const hide = rand() < 0.5;
      const setTarget = target === "A" ? setHiddenA : setHiddenB;
      ops.push(`${hide ? "hide" : "show"}${target}`);
      trace.push(`op ${hide ? "hide" : "show"}${target}`);
      const toggleKind = rand();
      if (toggleKind < 0.34) flushSync(() => setTarget(hide));
      else if (toggleKind < 0.67) transition(() => setTarget(hide));
      else setTarget(hide);
    } else if (r < 0.88) {
      const pending = [...gates.entries()];
      if (pending.length) {
        const [n, g] = pending[Math.floor(rand() * pending.length)]!;
        ops.push(`resolve${n}`);
        trace.push(`op resolve ${n}`);
        g.resolve();
        gates.delete(n);
        suspendAt.delete(n);
      }
    }
    await waitForHostTurns(1 + Math.floor(rand() * 3));
  }

  vi.restoreAllMocks();
  suspendAt.clear();
  for (const g of gates.values()) g.resolve();
  flushSync(() => {
    setHiddenA(false);
    setHiddenB(false);
  });
  await waitForHostTurns(40);

  const final = visibleCounters(container);
  if (env.FUZZ_TRACE) console.log(trace.join("\n"));
  expect({ ops, torn: torn.slice(0, 3), final }).toEqual({
    ops,
    torn: [],
    final: Array.from({ length: COUNTER_COUNT }, () => String(total)),
  });
  flushSync(() => root.unmount());
}

describe.skipIf(SEEDS === 0)("fuzz: no torn commits", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`seed ${seed}`, () => runFuzzSeed(seed, false));
  }
});

describe.skipIf(YIELD_SEEDS === 0)(
  "fuzz: no torn commits under interleaved concurrent yields",
  () => {
    for (let seed = 1; seed <= YIELD_SEEDS; seed++) {
      it(`yield seed ${seed}`, () => runFuzzSeed(seed + 10_000, true));
    }
  },
);
