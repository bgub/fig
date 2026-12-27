// Payload wire-format round-trip fuzzer: random cyclic/shared graphs,
// hostile keys, special numbers, Dates, Maps/Sets, array holes, async outlined
// Promises, and arbitrary byte-chunked stream boundaries must decode
// isomorphically.
import { clientReference, createElement, type FigElement } from "@bgub/fig";
import { decodePayloadStream } from "@bgub/fig/payload";
import { describe, expect, it } from "vitest";
import { renderToPayloadStream } from "./payload.ts";
import { payloadContent } from "./test-utils.ts";

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

const strings = [
  "",
  "$",
  "$u",
  "$r1",
  "$$",
  "a\u2028b",
  "</script>",
  "é😀",
  "__proto__",
  "\u0000",
];
const numbers = [
  0,
  -0,
  1.5,
  -7,
  NaN,
  Infinity,
  -Infinity,
  Number.MAX_SAFE_INTEGER,
  1e-300,
];
const keys = [
  "a",
  "b",
  "$o",
  "$",
  "__proto__",
  "constructor",
  "0",
  "10",
  "toString",
  "",
];

function rechunkStream(
  source: ReadableStream<Uint8Array>,
  rand: () => number,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      let offset = 0;
      while (offset < value.byteLength) {
        const size = 1 + Math.floor(rand() * 17);
        controller.enqueue(value.subarray(offset, offset + size));
        offset += size;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

function generate(
  rand: () => number,
  depth: number,
  pool: object[],
  pending?: { resolve: () => void }[],
): unknown {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const r = rand();
  if (pool.length > 0 && r < 0.08) return pick(pool);
  if (pending !== undefined && depth > 0 && r >= 0.08 && r < 0.2) {
    const inner = generate(rand, depth - 1, pool, pending);
    let resolve!: () => void;
    const promise = new Promise<unknown>((res) => {
      resolve = () => res(inner);
    });
    pending.push({ resolve });
    return promise;
  }
  if (depth <= 0 || r < 0.4) {
    const k = rand();
    if (k < 0.25) return pick(strings);
    if (k < 0.45) return pick(numbers);
    if (k < 0.5) return BigInt(Math.floor(rand() * 1e6)) * 10n ** 20n;
    if (k < 0.55) return undefined;
    if (k < 0.6) return null;
    if (k < 0.7) return rand() < 0.5;
    if (k < 0.75) return Symbol.for(pick(strings));
    return new Date(Math.floor(rand() * 2e12));
  }
  const kind = rand();
  if (kind < 0.3) {
    const arr: unknown[] = [];
    pool.push(arr);
    const n = Math.floor(rand() * 5);
    for (let i = 0; i < n; i++) {
      if (rand() < 0.15)
        arr.length = i + 1; // hole
      else arr[i] = generate(rand, depth - 1, pool, pending);
    }
    return arr;
  }
  if (kind < 0.6) {
    const obj: Record<string, unknown> = {};
    pool.push(obj);
    const n = Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      Object.defineProperty(obj, pick(keys), {
        value: generate(rand, depth - 1, pool, pending),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return obj;
  }
  if (kind < 0.8) {
    const map = new Map<unknown, unknown>();
    pool.push(map);
    const n = Math.floor(rand() * 3);
    for (let i = 0; i < n; i++)
      map.set(
        generate(rand, depth - 1, pool, pending),
        generate(rand, depth - 1, pool, pending),
      );
    return map;
  }
  const set = new Set<unknown>();
  pool.push(set);
  const n = Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) set.add(generate(rand, depth - 1, pool, pending));
  return set;
}

// Structural isomorphism with a bijection between object identities.
async function isomorphic(
  a: unknown,
  b: unknown,
  path: string,
  map = new Map<object, object>(),
  back = new Map<object, object>(),
): Promise<string | null> {
  if (typeof a !== typeof b) return `${path}: type ${typeof a} vs ${typeof b}`;
  if (a === null || typeof a !== "object") {
    return Object.is(a, b) ? null : `${path}: ${String(a)} vs ${String(b)}`;
  }
  const x = a as object;
  const y = b as object;
  if (map.has(x) || back.has(y)) {
    return map.get(x) === y && back.get(y) === x
      ? null
      : `${path}: identity mismatch`;
  }
  map.set(x, y);
  back.set(y, x);
  if (x instanceof Promise || y instanceof Promise) {
    if (!(x instanceof Promise) || !(y instanceof Promise)) {
      return `${path}: promise mismatch`;
    }
    return isomorphic(await x, await y, `${path}<awaited>`, map, back);
  }
  if (Object.getPrototypeOf(x) !== Object.getPrototypeOf(y))
    return `${path}: prototype`;
  if (x instanceof Date)
    return Object.is(x.getTime(), (y as Date).getTime())
      ? null
      : `${path}: date`;
  if (x instanceof Map) {
    const xe = [...x];
    const ye = [...(y as Map<unknown, unknown>)];
    if (xe.length !== ye.length)
      return `${path}: map size ${xe.length} vs ${ye.length}`;
    for (let i = 0; i < xe.length; i++) {
      const e =
        (await isomorphic(xe[i]![0], ye[i]![0], `${path}<k${i}>`, map, back)) ??
        (await isomorphic(xe[i]![1], ye[i]![1], `${path}<v${i}>`, map, back));
      if (e) return e;
    }
    return null;
  }
  if (x instanceof Set) {
    const xe = [...x];
    const ye = [...(y as Set<unknown>)];
    if (xe.length !== ye.length)
      return `${path}: set size ${xe.length} vs ${ye.length}`;
    for (let i = 0; i < xe.length; i++) {
      const e = await isomorphic(xe[i], ye[i], `${path}{${i}}`, map, back);
      if (e) return e;
    }
    return null;
  }
  if (Array.isArray(x)) {
    const ya = y as unknown[];
    if (x.length !== ya.length)
      return `${path}: length ${x.length} vs ${ya.length}`;
    for (let i = 0; i < x.length; i++) {
      if (i in x !== i in ya) return `${path}[${i}]: hole mismatch`;
      const e = await isomorphic(x[i], ya[i], `${path}[${i}]`, map, back);
      if (e) return e;
    }
    return null;
  }
  const xk = Object.keys(x);
  const yk = Object.keys(y);
  if (xk.join("|") !== yk.join("|"))
    return `${path}: keys ${xk.join(",")} vs ${yk.join(",")}`;
  for (const k of xk) {
    const e = await isomorphic(
      (x as Record<string, unknown>)[k],
      (y as Record<string, unknown>)[k],
      `${path}.${k}`,
      map,
      back,
    );
    if (e) return e;
  }
  return null;
}

const SEEDS = Number(process.env.FUZZ_SEEDS ?? 300);
const ASYNC_SEEDS = Number(process.env.FUZZ_ASYNC_SEEDS ?? 100);

describe("payload value round-trip fuzz", () => {
  it(`${SEEDS} random graphs decode isomorphically across arbitrary byte chunks`, async () => {
    const Viewer = clientReference({ id: "Viewer" });
    const failures: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rand = rng(seed);
      const value = generate(rand, 4, []);
      let rendered: unknown;
      try {
        const { stream } = renderToPayloadStream(
          createElement(Viewer, { value }),
        );
        const { props } = payloadContent(
          await decodePayloadStream(rechunkStream(stream, rand), {
            resolveClientReference: () => "fig-viewer",
          }),
        ) as FigElement;
        rendered = props.value;
      } catch (error) {
        failures.push(`seed ${seed}: threw ${(error as Error).message}`);
        continue;
      }
      const diff = await isomorphic(value, rendered, "value");
      if (diff) failures.push(`seed ${seed}: ${diff}`);
    }
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it(`${ASYNC_SEEDS} random async promise graphs resolve out-of-order and decode isomorphically`, async () => {
    const Viewer = clientReference({ id: "Viewer" });
    const failures: string[] = [];
    for (let seed = 1; seed <= ASYNC_SEEDS; seed++) {
      const rand = rng(seed + 50_000);
      const pending: { resolve: () => void }[] = [];
      const value = generate(rand, 3, [], pending);
      let rendered: unknown;
      try {
        const { stream } = renderToPayloadStream(
          createElement(Viewer, { value }),
        );
        const decodePromise = decodePayloadStream(rechunkStream(stream, rand), {
          resolveClientReference: () => "fig-viewer",
        });
        // Resolve outlined promises in shuffled order across microtask turns.
        while (pending.length > 0) {
          const index = Math.floor(rand() * pending.length);
          const [entry] = pending.splice(index, 1);
          await Promise.resolve();
          entry!.resolve();
        }
        const { props } = payloadContent(await decodePromise) as FigElement;
        rendered = props.value;
      } catch (error) {
        failures.push(`seed ${seed}: threw ${(error as Error).message}`);
        continue;
      }
      const diff = await isomorphic(value, rendered, "value");
      if (diff) failures.push(`seed ${seed}: ${diff}`);
    }
    expect(failures.slice(0, 10)).toEqual([]);
  });
});
