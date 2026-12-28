// Fig's cooperative task scheduler: a macrotask-hopping work loop with five
// priority tiers (mapped from lanes in lanes.ts) and starvation timeouts.
// Internal to fig-reconciler — the reconciler is its only consumer, so it is
// deliberately not a published package.

import { isThenable } from "@bgub/fig/internal";

export type PriorityLevel = 1 | 2 | 3 | 4 | 5;
export type SchedulerCallback = () => SchedulerCallback | undefined;

export interface ScheduledTask {
  discarded?: boolean;
  cancel(): void;
}

export const ImmediatePriority = 1;
export const UserBlockingPriority = 2;
export const NormalPriority = 3;
export const LowPriority = 4;
export const IdlePriority = 5;

// Starvation timeouts: once a task has waited this long it runs even past
// frame-budget yields (see flushWork's expiration check).
const priorityTimeouts: Record<PriorityLevel, number> = {
  [ImmediatePriority]: -1,
  [UserBlockingPriority]: 250,
  [NormalPriority]: 5_000,
  [LowPriority]: 10_000,
  [IdlePriority]: 1_073_741_823,
};

const frameInterval = 5;

interface Task {
  actDepth?: number;
  handle?: ScheduledTask;
  callback: SchedulerCallback | null;
  expirationTime: number;
}

const taskQueue: Task[] = [];

// Each root schedules at most one render and one reactive flush. Keep the
// common empty / already ordered enqueue an append. Equal deadlines stay
// FIFO, including continuations which retain their place in the queue.
function pushTask(queue: Task[], task: Task): void {
  let index = queue.length;
  while (index > 0 && queue[index - 1].expirationTime > task.expirationTime) {
    queue[index] = queue[index - 1];
    index--;
  }
  queue[index] = task;
}

let messageLoopRunning = false;
let needsPaint = false;
let startTime = -1;
let actQueue: Task[] | null = null;
let actScopeDepth = 0;
let actDepth = 0;

const actFlushLimit = 1_000;
const actFollowUpLimit = 10_000;

export function now(): number {
  return globalThis.performance?.now?.() ?? Date.now();
}

export function shouldYieldToHost(): boolean {
  return needsPaint || now() - startTime >= frameInterval;
}

export function isPaintRequested(): boolean {
  return needsPaint;
}

// Renderers call this after committing host mutations: the next
// shouldYieldToHost() returns true, so the work loop hands the thread back
// and the host can paint before further scheduled work runs.
export function requestPaint(): void {
  needsPaint = true;
}

export function scheduleCallback(
  priority: PriorityLevel,
  callback: SchedulerCallback,
): ScheduledTask {
  const task: Task = {
    callback,
    expirationTime: now() + priorityTimeouts[priority],
  };

  const queue = actQueue ?? taskQueue;
  pushTask(queue, task);

  const handle: ScheduledTask = {
    cancel() {
      // Synchronous flushes often cancel the task they just scheduled.
      if (task.callback !== null && queue[queue.length - 1] === task)
        queue.pop();
      task.callback = null;
    },
  };
  if (actQueue === null) {
    requestHostCallback();
  } else {
    task.actDepth = actDepth;
    task.handle = handle;
  }
  return handle;
}

/** Act. */
export async function act<T>(
  callback: () => T | PromiseLike<T>,
): Promise<Awaited<T>> {
  const previousActQueue = actQueue;
  const previousActScopeDepth = actScopeDepth;
  const queue = previousActQueue ?? [];

  actQueue = queue;
  actScopeDepth = previousActScopeDepth + 1;

  try {
    const result = await settleActCallback(callback(), queue);

    actScopeDepth = previousActScopeDepth;
    if (previousActScopeDepth === 0) {
      await flushActQueueUntilSettled(queue);
    }

    return result;
  } finally {
    actScopeDepth = previousActScopeDepth;
    actQueue = previousActQueue;
    // Only the outer scope owns the queue. After a rejection, roots must
    // be able to replace callbacks that will never run.
    if (previousActQueue === null) {
      for (const task of queue) {
        task.callback = null;
        task.handle!.discarded = true;
      }
      queue.length = 0;
    }
  }
}

async function settleActCallback<T>(
  result: T | PromiseLike<T>,
  queue: Task[],
): Promise<Awaited<T>> {
  if (!isThenable(result)) return result as Awaited<T>;

  let settled = false;
  let failed = false;
  let value: unknown;
  const settlement = Promise.resolve(result).then(
    (next) => {
      settled = true;
      value = next;
    },
    (error: unknown) => {
      settled = true;
      failed = true;
      value = error;
    },
  );

  // Let an async callback reach its next suspension point before work it
  // scheduled is flushed. This preserves callback-local assertions while
  // allowing promises that depend on a render to settle.
  await Promise.resolve();
  while (!settled) {
    flushActQueue(queue);
    if (!settled) {
      await Promise.race([settlement, waitForActMacrotask()]);
    }
  }
  await settlement;
  if (failed) throw value;
  return value as Awaited<T>;
}

async function flushActQueueUntilSettled(queue: Task[]): Promise<void> {
  for (let flushes = 0; flushes < actFlushLimit; flushes += 1) {
    flushActQueue(queue);
    await Promise.resolve();

    if (hasActWork(queue)) continue;

    await waitForActMacrotask();
    if (!hasActWork(queue)) return;
  }

  throw new Error("act() exceeded the scheduled work flush limit.");
}

function flushActQueue(queue: Task[]): void {
  if (actDepth !== 0) return;

  // Branching callbacks can exhaust memory long before reaching the depth
  // limit. Exclude work queued directly by the caller from this budget.
  let followUps = 0;

  try {
    while (queue.length > 0) {
      const task = queue[0];
      if (task.callback !== null) {
        // Siblings inherit the same depth. A continuation reuses its task,
        // so advance that task as well as any work scheduled by the callback.
        actDepth = task.actDepth! + 1;
        if (
          actDepth > actFlushLimit ||
          (actDepth > 1 && ++followUps > actFollowUpLimit)
        ) {
          throw new Error(
            "act() exceeded the synchronous work flush limit. Check for updates that keep scheduling more work.",
          );
        }
        task.actDepth = actDepth;
        needsPaint = false;
        startTime = now();
      }
      runNextTask(queue);
    }
  } finally {
    actDepth = 0;
  }
}

function hasActWork(queue: Task[]): boolean {
  return queue.some((task) => task.callback !== null);
}

function waitForActMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setImmediate === "function") {
      void setImmediate(resolve);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function requestHostCallback(): void {
  if (messageLoopRunning) return;
  messageLoopRunning = true;
  scheduleHostCallback();
}

function performWorkUntilDeadline(): void {
  needsPaint = false;
  startTime = now();

  let hasMoreWork = false;
  try {
    hasMoreWork = flushWork(startTime);
  } finally {
    if (hasMoreWork || taskQueue.length > 0) scheduleHostCallback();
    else messageLoopRunning = false;
  }
}

declare const setImmediate: ((callback: () => void) => unknown) | undefined;

let channel: MessageChannel | null = null;

// Host-callback preference, matching React's scheduler (facebook/react#20756):
// - setImmediate first (Node, old IE): unlike a MessagePort with a message
//   handler it never refs an idle event loop — importing the scheduler cannot
//   keep a Node process alive — and it fires earlier in the loop's turn.
//   Caveat shared with React: a page-level setImmediate polyfill would win
//   this check in a browser; real browsers never reach it natively.
// - MessageChannel in browsers, where setImmediate does not exist: preferred
//   over setTimeout because nested setTimeout(0) is clamped to 4ms+, wasting
//   most of a frame per work-loop hop. Created on the first post so module
//   evaluation allocates nothing.
// - setTimeout as the last resort for hosts with neither.
const scheduleHostCallback: () => void =
  typeof setImmediate === "function"
    ? () => void setImmediate(performWorkUntilDeadline)
    : typeof MessageChannel === "function"
      ? () => {
          if (channel === null) {
            channel = new MessageChannel();
            channel.port1.onmessage = performWorkUntilDeadline;
          }
          channel.port2.postMessage(null);
        }
      : () => void setTimeout(performWorkUntilDeadline, 0);

function flushWork(currentTime: number): boolean {
  while (taskQueue.length > 0) {
    if (taskQueue[0].expirationTime > currentTime && shouldYieldToHost())
      return true;
    runNextTask(taskQueue);
  }
  return false;
}

function runNextTask(queue: Task[]): void {
  const task = queue[0];
  const callback = task.callback;
  task.callback = null;
  let continuation: SchedulerCallback | undefined;
  try {
    continuation = callback?.();
  } catch (error) {
    if (queue[0] === task) queue.shift();
    throw error;
  }
  if (typeof continuation === "function") task.callback = continuation;
  // A callback may have inserted more urgent work ahead of itself.
  else if (queue[0] === task) queue.shift();
}
