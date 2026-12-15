import type { FigDataReads } from "@bgub/fig/internal";
import type { ReconcilerMutationResult } from "./commit-coordinator.ts";
import { CommitIndexedFlag, type Flag, NoFlags } from "./fiber-work.ts";

interface WorkOwner {
  flags: Flag;
  retryQueueReads?: unknown;
}

interface StoreRead {
  getSnapshot: () => unknown;
  value: unknown;
}

interface OwnerReads {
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
export class RenderAttempt<Owner extends WorkOwner, Retry, Queued = unknown> {
  readonly #work: Owner[] = [];
  readonly #retries: Retry[] = [];
  readonly #queuedHooks: Queued[] = [];
  readonly #reads = new Map<Owner, OwnerReads>();
  readonly #readers: Owner[] = [];
  readonly #release?: (reads: FigDataReads) => void;
  #phase: "rendering" | "prepared" | "disposed" = "rendering";

  // Told about every data read set this attempt discards uncommitted, so the
  // store can release what those reads were holding open.
  constructor(releaseDataReads?: (reads: FigDataReads) => void) {
    this.#release = releaseDataReads;
  }

  get disposed(): boolean {
    return this.#phase === "disposed";
  }
  get commitIndex(): readonly Owner[] {
    return this.#work;
  }
  get retries(): readonly Retry[] {
    return this.#retries;
  }
  get queuedHooks(): readonly Queued[] {
    return this.#queuedHooks;
  }
  get reads(): ReadonlyMap<Owner, OwnerReads> {
    return this.#reads;
  }

  record(owner: Owner, flags: Flag = NoFlags): void {
    if (this.#phase === "disposed")
      throw new Error("Cannot record work in a disposed render attempt.");
    owner.flags |= flags;
    if ((owner.flags & CommitIndexedFlag) !== 0) return;
    owner.flags |= CommitIndexedFlag;
    this.#work.push(owner);
  }

  recordRetry(retry: Retry): void {
    this.#retries.push(retry);
  }

  recordQueuedHook(hook: Queued): void {
    this.#queuedHooks.push(hook);
  }

  checkpoint(): RenderCheckpoint {
    return {
      work: this.#work.length,
      readers: this.#readers.length,
      retries: this.#retries.length,
      queuedHooks: this.#queuedHooks.length,
    };
  }

  dataReads(owner: Owner): FigDataReads {
    return (this.#ownerReads(owner).data ??= new Map());
  }

  observeStore(owner: Owner, getSnapshot: () => unknown, value: unknown): void {
    (this.#ownerReads(owner).stores ??= []).push({ getSnapshot, value });
  }

  // A strict shadow pass shares a fiber identity, but none of its observations.
  resetReads(owner: Owner): void {
    if (this.#readers.length === 0) return;
    const reads = this.#reads.get(owner);
    if (reads === undefined) return;
    releaseReads(reads.data, this.#release);
    if (reads.stores !== undefined) reads.stores.length = 0;
  }

  // Keys read by owners recorded after the checkpoint. Without a checkpoint,
  // collect the whole suspended root.
  readKeys(checkpoint?: RenderCheckpoint): string[] {
    return this.#readKeys(checkpoint?.readers ?? 0, this.#readers.length);
  }

  // Keys read by owners recorded before the checkpoint, so a preserved
  // transition can hold earlier sibling reads at root scope while keeping its
  // own reads boundary-owned.
  readKeysBefore(checkpoint: RenderCheckpoint): string[] {
    return this.#readKeys(0, checkpoint.readers);
  }

  #readKeys(start: number, end: number): string[] {
    const keys: string[] = [];
    for (let i = start; i < end; i += 1) {
      const data = this.#reads.get(this.#readers[i])!.data;
      if (data !== undefined) keys.push(...data.keys());
    }
    return keys;
  }

  rollback(checkpoint: RenderCheckpoint): void {
    for (let i = checkpoint.readers; i < this.#readers.length; i += 1) {
      const owner = this.#readers[i];
      releaseReads(this.#reads.get(owner)!.data, this.#release);
      this.#reads.delete(owner);
    }
    this.#readers.length = checkpoint.readers;
    this.#retries.length = checkpoint.retries;
    this.#queuedHooks.length = checkpoint.queuedHooks;
    for (let i = checkpoint.work; i < this.#work.length; i += 1) {
      const owner = this.#work[i];
      owner.retryQueueReads = undefined;
      owner.flags &= ~CommitIndexedFlag;
    }
    this.#work.length = checkpoint.work;
  }

  finish(validate: () => boolean, publish: () => void): CommitCandidate {
    if (this.#phase !== "rendering")
      throw new Error(
        "A render attempt can prepare only one commit candidate.",
      );
    this.#phase = "prepared";
    return new CommitCandidate(this, validate, publish);
  }

  dispose(): void {
    if (this.#phase === "disposed") return;
    this.rollback(zeroCheckpoint);
    this.#phase = "disposed";
  }

  #ownerReads(owner: Owner): OwnerReads {
    if (this.#phase !== "rendering")
      throw new Error(
        "Cannot observe reads after preparing a commit candidate.",
      );
    let reads = this.#reads.get(owner);
    if (reads === undefined) {
      reads = {};
      this.#reads.set(owner, reads);
      this.#readers.push(owner);
    }
    return reads;
  }
}

type MutationState = "pending" | "running" | "committed" | "stale" | "failed";

// A candidate keeps the identity of its attempt across host callbacks. Mutation
// is one-shot; capture release is a separate, idempotent transition, including
// when validation skips the mutation entirely.
export class CommitCandidate {
  readonly #attempt: { readonly disposed: boolean; dispose(): void };
  readonly #validate: () => boolean;
  readonly #publish: () => void;
  #mutation: MutationState = "pending";
  #released = false;
  #deferred = false;
  #interrupt: (() => void) | null = null;

  constructor(
    attempt: { readonly disposed: boolean; dispose(): void },
    validate: () => boolean,
    publish: () => void,
  ) {
    this.#attempt = attempt;
    this.#validate = validate;
    this.#publish = publish;
  }

  get outcome(): MutationState {
    return this.#mutation;
  }
  get captureReleased(): boolean {
    return this.#released;
  }
  get deferred(): boolean {
    return this.#deferred;
  }

  defer(interrupt: () => void): void {
    this.#deferred = true;
    if (!this.#released) this.#interrupt = interrupt;
  }

  interruptCapture(): void {
    this.#interrupt?.();
    if (!this.#released)
      throw new Error(
        "A commit coordinator must release capture synchronously when interrupted.",
      );
  }

  runMutation<Result>(
    afterMutation: () => Result,
  ): ReconcilerMutationResult<Result> {
    if (this.#mutation !== "pending")
      throw new Error(
        "A commit coordinator may run its mutation transaction only once.",
      );
    this.#mutation = "running";
    try {
      if (this.#attempt.disposed || (this.#deferred && !this.#validate())) {
        this.#mutation = "stale";
        this.#attempt.dispose();
        return { kind: "stale" };
      }
      this.#publish();
      this.#attempt.dispose();
      this.#mutation = "committed";
      return { kind: "committed", value: afterMutation() };
    } catch (error) {
      this.#mutation = "failed";
      this.#attempt.dispose();
      throw error;
    }
  }

  releaseCapture(): void {
    if (this.#mutation === "pending" || this.#mutation === "running")
      throw new Error(
        "A commit coordinator cannot finish capture before running the mutation transaction.",
      );
    this.#released = true;
    this.#interrupt = null;
  }
}

function releaseReads(
  data: FigDataReads | undefined,
  release: ((reads: FigDataReads) => void) | undefined,
): void {
  if (data === undefined || data.size === 0) return;
  release?.(data);
  data.clear();
}
