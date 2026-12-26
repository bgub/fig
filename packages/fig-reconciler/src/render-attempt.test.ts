import { expect, it, vi } from "vitest";
import {
  CommitIndexedFlag,
  EffectFlag,
  NoFlags,
  PlacementFlag,
} from "./fiber-work.ts";
import { DefaultLane, NoLanes, SyncLane } from "./lanes.ts";
import {
  adoptRecords,
  createRenderAttempt,
  detachRecords,
  record,
  recordQueuedHook,
  checkpoint as renderCheckpoint,
  dataReads,
  observeStore,
  releaseRecords,
  rollback,
  readKeys,
} from "./render-attempt.ts";

const owner = () => ({ flags: NoFlags });

it("accumulates work while indexing each owner once", () => {
  const attempt = createRenderAttempt();
  const fiber = owner();
  record(attempt, fiber, PlacementFlag);
  record(attempt, fiber, EffectFlag);
  expect(attempt.commitIndex).toEqual([fiber]);
  expect(fiber.flags).toBe(PlacementFlag | EffectFlag | CommitIndexedFlag);
});

it("releases discarded work for re-indexing without removing its other flags", () => {
  const attempt = createRenderAttempt();
  const kept = owner();
  const discarded = owner();
  record(attempt, kept);
  const checkpoint = renderCheckpoint(attempt);
  record(attempt, discarded, EffectFlag);
  rollback(attempt, checkpoint);
  expect(attempt.commitIndex).toEqual([kept]);
  expect(kept.flags & CommitIndexedFlag).toBe(CommitIndexedFlag);
  expect(discarded.flags).toBe(EffectFlag);
  record(attempt, discarded);
  expect(attempt.commitIndex).toEqual([kept, discarded]);
});

it("preserves nested retry lanes only while the fallback is retained", () => {
  const attempt = createRenderAttempt();
  recordQueuedHook(attempt, owner(), "sibling", "before");
  const outer = renderCheckpoint(attempt);
  recordQueuedHook(attempt, owner(), "outer", "before");
  const inner = renderCheckpoint(attempt);
  recordQueuedHook(attempt, owner(), "inner", "before");
  rollback(attempt, inner, SyncLane);
  rollback(attempt, outer, DefaultLane);
  expect(attempt.queuedHooks.map((read) => read.retryLanes)).toEqual([
    NoLanes,
    DefaultLane,
    SyncLane,
  ]);
  rollback(attempt, outer);
  expect(attempt.queuedHooks.map((read) => read.candidate)).toEqual([
    "sibling",
  ]);
  rollback(attempt);
  expect(attempt.queuedHooks).toEqual([]);
});

it("clears membership from every owner when disposing the attempt", () => {
  const attempt = createRenderAttempt();
  const first = owner();
  const second = owner();
  record(attempt, first);
  record(attempt, second);
  rollback(attempt);
  expect(attempt.commitIndex).toEqual([]);
  expect(first.flags & CommitIndexedFlag).toBe(NoFlags);
  expect(second.flags & CommitIndexedFlag).toBe(NoFlags);
});

it("rolls back reads and retries independently of commit-index membership", () => {
  const attempt = createRenderAttempt<ReturnType<typeof owner>, string>();
  const kept = owner();
  record(attempt, kept);
  const keptReads = dataReads(attempt, kept);
  keptReads.set("kept", { value: "committed later" });
  attempt.retries.push("outer");
  const checkpoint = renderCheckpoint(attempt);
  // Read ownership must not rely on inclusion in the mutation index.
  const discarded = owner();
  const discardedReads = dataReads(attempt, discarded);
  discardedReads.set("discarded", { value: {} });
  observeStore(attempt, discarded, { getSnapshot: () => 1, value: 0 });
  attempt.retries.push("inner");
  rollback(attempt, checkpoint);
  expect(discardedReads.size).toBe(0);
  expect(attempt.reads.has(discarded)).toBe(false);
  expect(keptReads.size).toBe(1);
  expect(attempt.retries).toEqual(["outer"]);
  expect(attempt.commitIndex).toEqual([kept]);
  rollback(attempt);
  expect(keptReads.size).toBe(0);
  expect(attempt.reads.size).toBe(0);
  expect(attempt.retries).toEqual([]);
  expect(attempt.commitIndex).toEqual([]);
});

it("isolates observations when attempts reuse the same fiber", () => {
  const reader = owner();
  const first = createRenderAttempt();
  const second = createRenderAttempt();
  const oldReads = dataReads(first, reader);
  const newReads = dataReads(second, reader);
  oldReads.set("key", { value: "old" });
  newReads.set("key", { value: "new" });
  rollback(first);
  expect(oldReads.size).toBe(0);
  expect(newReads.get("key")).toEqual({ value: "new" });
});

it("discards shadow observations before the real invocation", () => {
  const attempt = createRenderAttempt();
  const reader = owner();
  const checkpoint = renderCheckpoint(attempt);
  const reads = dataReads(attempt, reader);
  reads.set("key", { value: "shadow" });
  observeStore(attempt, reader, {
    getSnapshot: () => "shadow",
    value: "shadow",
  });
  recordQueuedHook(attempt, reader, "shadow", "previous");
  rollback(attempt, checkpoint);
  expect(reads.size).toBe(0);
  expect(attempt.reads.has(reader)).toBe(false);
  expect(attempt.queuedHooks).toEqual([]);
  observeStore(attempt, reader, { getSnapshot: () => "real", value: "real" });
  expect(attempt.readers[0].stores).toHaveLength(1);
  expect(attempt.reads.size).toBe(0);
});

it("reuses a cleared journal without carrying reads or index membership forward", () => {
  const release = vi.fn();
  const attempt = createRenderAttempt(release);
  const reader = owner();
  for (const key of ["first", "second"]) {
    record(attempt, reader);
    dataReads(attempt, reader).set(key, { value: key });
    expect(readKeys(attempt)).toEqual([key]);
    expect(attempt.commitIndex).toEqual([reader]);
    rollback(attempt);
    rollback(attempt);
  }
  expect(release).toHaveBeenCalledTimes(2);
});

it("validates interleaved store and data reads in owner order across rollback", () => {
  const attempt = createRenderAttempt();
  const kept = owner();
  const discarded = owner();
  const read = { getSnapshot: () => 1, value: 1 };
  observeStore(attempt, kept, read);
  const data = dataReads(attempt, kept);
  data.set("kept", { value: 1 });
  observeStore(attempt, kept, read);
  const checkpoint = renderCheckpoint(attempt);
  dataReads(attempt, discarded).set("discarded", { value: 2 });
  observeStore(attempt, discarded, read);
  expect(readKeys(attempt, checkpoint.readers)).toEqual(["discarded"]);
  rollback(attempt, checkpoint);
  expect(attempt.readers).toEqual([
    { owner: kept, stores: [read, read], data },
  ]);
  expect(readKeys(attempt)).toEqual(["kept"]);
});

it("moves the records of a paused attempt to the one that resumes it", () => {
  const released: string[] = [];
  const attempt = createRenderAttempt<ReturnType<typeof owner>>((reads) =>
    released.push(...reads.keys()),
  );
  const first = owner();
  const second = owner();
  const dropped = owner();
  const read = (key: string, node: ReturnType<typeof owner>) => {
    record(attempt, node);
    dataReads(attempt, node).set(key, { value: key } as never);
  };
  read("a", first);
  read("b", second);
  recordQueuedHook(attempt, second, "next", "previous");
  read("c", dropped);

  const records = new Map();
  detachRecords(attempt, records);
  rollback(attempt);
  expect(attempt.commitIndex).toEqual([]);
  expect(released).toEqual([]);

  adoptRecords(attempt, records, [second, first]);
  expect(attempt.commitIndex).toEqual([first, second]);
  expect(attempt.reads.get(second)?.has("b")).toBe(true);
  expect(attempt.queuedHooks).toHaveLength(1);

  releaseRecords(attempt, records);
  expect(released).toEqual(["c"]);
  expect(records.size).toBe(0);
});
