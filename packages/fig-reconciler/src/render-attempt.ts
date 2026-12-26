import type { FigDataReads } from "@bgub/fig/internal";
import { type Lanes, NoLanes } from "./lanes.ts";
import { CommitIndexedFlag, type Flag, NoFlags } from "./fiber-work.ts";

interface WorkOwner {
  flags: Flag;
}

interface QueueRead<Hook> {
  owner: WorkOwner;
  candidate: Hook;
  committed: Hook;
  retryLanes: Lanes;
}

interface StoreRead {
  getSnapshot: () => unknown;
  value: unknown;
}

interface OwnerReads<Owner> {
  owner: Owner;
  data?: FigDataReads;
  stores?: StoreRead[];
}

export interface RenderCheckpoint {
  readonly work: number;
  readonly readers: number;
  readonly retries: number;
  readonly queuedHooks: number;
}

const zeroCheckpoint: RenderCheckpoint = {
  work: 0,
  readers: 0,
  retries: 0,
  queuedHooks: 0,
};

// The index accelerates commit traversal; the read journal owns observations.
// Their lifetimes meet here, so discarding work cannot strand data in a store
// or mistake a reused fiber's previous attempt for the current one.
export interface RenderAttempt<
  Owner extends WorkOwner,
  Retry = unknown,
  Queued = unknown,
> {
  commitIndex: Owner[];
  retries: Retry[];
  queuedHooks: QueueRead<Queued>[];
  // Only data resources need random access during commit. Client store
  // observations are validated in render order and never enter this map.
  reads: Map<Owner, FigDataReads>;
  readers: OwnerReads<Owner>[];
  release?: (reads: FigDataReads) => void;
}

export function createRenderAttempt<
  Owner extends WorkOwner,
  Retry = unknown,
  Queued = unknown,
>(
  release?: (reads: FigDataReads) => void,
): RenderAttempt<Owner, Retry, Queued> {
  return {
    commitIndex: [],
    retries: [],
    queuedHooks: [],
    reads: new Map(),
    readers: [],
    release,
  };
}

export function record<Owner extends WorkOwner>(
  attempt: RenderAttempt<Owner>,
  owner: Owner,
  flags: Flag = NoFlags,
): void {
  owner.flags |= flags;
  if ((owner.flags & CommitIndexedFlag) === 0) {
    owner.flags |= CommitIndexedFlag;
    attempt.commitIndex.push(owner);
  }
}

export function recordQueuedHook<Queued>(
  attempt: RenderAttempt<WorkOwner, unknown, Queued>,
  owner: WorkOwner,
  candidate: Queued,
  committed: Queued,
): void {
  record(attempt, owner);
  attempt.queuedHooks.push({
    owner,
    candidate,
    committed,
    retryLanes: NoLanes,
  });
}

// What one fiber contributed to a paused attempt.
interface WorkRecord<Owner, Queued> {
  order: number;
  reader?: OwnerReads<Owner>;
  queuedHooks?: QueueRead<Queued>[];
}

export type WorkRecords<Owner, Queued> = Map<
  WorkOwner,
  WorkRecord<Owner, Queued>
>;

let nextRecordOrder = 0;

// Takes the journal out of a paused attempt without releasing its reads.
// Suspense retries stay behind: a boundary that captured renders again.
export function detachRecords<Owner extends WorkOwner, Queued>(
  attempt: RenderAttempt<Owner, unknown, Queued>,
  records: WorkRecords<Owner, Queued>,
): void {
  for (const owner of attempt.commitIndex)
    records.set(owner, { order: ++nextRecordOrder });
  for (const reader of attempt.readers) {
    const entry = records.get(reader.owner);
    if (entry === undefined)
      records.set(reader.owner, { order: ++nextRecordOrder, reader });
    else entry.reader = reader;
  }
  for (const read of attempt.queuedHooks) {
    const entry = records.get(read.owner);
    if (entry !== undefined) (entry.queuedHooks ??= []).push(read);
  }
  attempt.commitIndex = [];
  attempt.readers = [];
  attempt.retries = [];
  attempt.queuedHooks = [];
  attempt.reads = new Map();
}

// Puts the work of reused fibers back in the order in which it was recorded.
export function adoptRecords<Owner extends WorkOwner, Queued>(
  attempt: RenderAttempt<Owner, unknown, Queued>,
  records: WorkRecords<Owner, Queued>,
  owners: Owner[],
): void {
  owners.sort(
    (a, b) => (records.get(a)?.order ?? 0) - (records.get(b)?.order ?? 0),
  );
  for (const owner of owners) {
    const entry = records.get(owner);
    if (entry === undefined) continue;
    records.delete(owner);
    owner.flags &= ~CommitIndexedFlag;
    record(attempt, owner);
    if (entry.reader !== undefined) {
      attempt.readers.push(entry.reader);
      if (entry.reader.data !== undefined)
        attempt.reads.set(owner, entry.reader.data);
    }
    if (entry.queuedHooks !== undefined)
      attempt.queuedHooks.push(...entry.queuedHooks);
  }
}

export function releaseRecords<Owner extends WorkOwner, Queued>(
  attempt: RenderAttempt<Owner, unknown, Queued>,
  records: WorkRecords<Owner, Queued>,
  owners: Iterable<WorkOwner> = records.keys(),
): void {
  for (const owner of owners) {
    const data = records.get(owner)?.reader?.data;
    records.delete(owner);
    if (data !== undefined && data.size !== 0) {
      attempt.release?.(data);
      data.clear();
    }
  }
}

export function checkpoint(
  attempt: RenderAttempt<WorkOwner>,
): RenderCheckpoint {
  return {
    work: attempt.commitIndex.length,
    readers: attempt.readers.length,
    retries: attempt.retries.length,
    queuedHooks: attempt.queuedHooks.length,
  };
}

function ownerReads<Owner extends WorkOwner>(
  attempt: RenderAttempt<Owner>,
  owner: Owner,
): OwnerReads<Owner> {
  // A component runs all its hooks before rendering any descendants.
  const readers = attempt.readers;
  const last = readers[readers.length - 1];
  if (last?.owner === owner) return last;
  const reads = { owner };
  readers.push(reads);
  return reads;
}

export function dataReads<Owner extends WorkOwner>(
  attempt: RenderAttempt<Owner>,
  owner: Owner,
): FigDataReads {
  let data = attempt.reads.get(owner);
  if (data === undefined) {
    data = new Map();
    attempt.reads.set(owner, data);
    ownerReads(attempt, owner).data = data;
  }
  return data;
}

export function observeStore<Owner extends WorkOwner>(
  attempt: RenderAttempt<Owner>,
  owner: Owner,
  read: StoreRead,
): void {
  (ownerReads(attempt, owner).stores ??= []).push(read);
}

export function readKeys(
  attempt: RenderAttempt<WorkOwner>,
  start = 0,
  end = attempt.readers.length,
): string[] {
  const keys: string[] = [];
  for (let i = start; i < end; i += 1) {
    const data = attempt.readers[i].data;
    if (data !== undefined) keys.push(...data.keys());
  }
  return keys;
}

export function rollback(
  attempt: RenderAttempt<WorkOwner>,
  checkpoint: RenderCheckpoint = zeroCheckpoint,
  retryLanes = NoLanes,
  retainRetries = false,
): void {
  for (let i = checkpoint.readers; i < attempt.readers.length; i += 1) {
    const { owner, data } = attempt.readers[i];
    if (data === undefined) continue;
    if (data.size !== 0) {
      attempt.release?.(data);
      data.clear();
    }
    attempt.reads.delete(owner);
  }
  attempt.readers.length = checkpoint.readers;
  if (!retainRetries) attempt.retries.length = checkpoint.retries;
  if (retryLanes === NoLanes) {
    attempt.queuedHooks.length = checkpoint.queuedHooks;
  } else {
    // A retained Suspense primary retries its reads instead of consuming
    // them. Nested fallbacks already captured their own render lanes.
    for (
      let i = checkpoint.queuedHooks;
      i < attempt.queuedHooks.length;
      i += 1
    ) {
      const read = attempt.queuedHooks[i];
      if (read.retryLanes === NoLanes) read.retryLanes = retryLanes;
    }
  }
  for (let i = checkpoint.work; i < attempt.commitIndex.length; i += 1) {
    const owner = attempt.commitIndex[i];
    owner.flags &= ~CommitIndexedFlag;
  }
  attempt.commitIndex.length = checkpoint.work;
}
