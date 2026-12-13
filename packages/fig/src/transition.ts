import { getCurrentDataStore, setCurrentDataStore } from "./data.ts";
import { isThenable } from "./thenables.ts";

/** Describes transition options. */
export interface TransitionOptions {
  types?: readonly string[];
  /**
   * Interrupts an active native View Transition before committing this
   * transition. The new commit still waits for the interrupted transition to
   * settle so host restoration cannot race its old-state snapshot.
   */
  viewTransition?: "interrupt";
}

/**
 * Runs synchronous work owned by a live transition. Promise and thenable results
 * are rejected; other return values are ignored. Calls after retirement are inert.
 */
export type TransitionUpdate = <Result>(
  callback: (() => Result) &
    (Extract<Result, PromiseLike<unknown>> extends never ? unknown : never),
) => void;

/** The signal and explicit update scope belong to this callback invocation. */
export type TransitionCallback<T = void | PromiseLike<void>> = (
  signal: AbortSignal,
  update: TransitionUpdate,
) => T;

/** Describes transition handler. */
export type TransitionHandler = <T>(
  callback: TransitionCallback<T>,
  options?: TransitionOptions,
) => T;

let transitionHandler: TransitionHandler = (callback) =>
  runTransitionScope(callback, (run) => run());

/**
 * Synchronous updates inherit transition priority. After awaiting, use the
 * callback's update function to schedule work in this same transition.
 */
export function transition<T>(
  callback: TransitionCallback<T>,
  options?: TransitionOptions,
): T {
  return transitionHandler(callback, options);
}

/** Settlement callback for renderer-owned transition/action hooks. */
export type TransitionSettlement = (
  value: unknown,
  failed: boolean,
  asynchronous: boolean,
) => void;

/** Internal lifetime protocol shared by renderer and renderer-free scopes. */
export function runTransitionScope<T>(
  callback: TransitionCallback<T>,
  enter: <Result>(run: () => Result) => Result,
  controller: AbortController = new AbortController(),
  onSettle?: TransitionSettlement,
): T {
  const signal = controller.signal;
  const store = getCurrentDataStore();
  const runInScope = <Result>(run: () => Result): Result => {
    const previousStore = setCurrentDataStore(store);
    try {
      return enter(run);
    } finally {
      setCurrentDataStore(previousStore);
    }
  };
  const update: TransitionUpdate = (run) => {
    if (signal.aborted) return;
    const result: unknown = runInScope(run);
    if (isThenable(result)) {
      // Consume rejection from an invalid async callback before reporting the
      // contract violation. The asynchronous continuation is outside the scope.
      result.then(
        () => undefined,
        () => undefined,
      );
      throw new Error("Transition update callbacks must be synchronous.");
    }
  };
  let settled = false;
  const finish = (
    value: unknown,
    failed: boolean,
    asynchronous: boolean,
  ): void => {
    if (settled) return;
    settled = true;
    controller.abort();
    onSettle?.(value, failed, asynchronous);
  };
  let result: T;
  try {
    result = runInScope(() => callback(signal, update));
    if (isThenable(result)) {
      result.then(
        (value) => finish(value, false, true),
        (error: unknown) => finish(error, true, true),
      );
      return result;
    }
  } catch (error) {
    if (settled) throw error;
    finish(error, true, false);
    if (onSettle === undefined) throw error;
    return undefined as T;
  }
  finish(result, false, false);
  return result;
}

/** Sets transition handler. */
export function setTransitionHandler(
  handler: TransitionHandler,
): TransitionHandler {
  const previous = transitionHandler;
  transitionHandler = handler;
  return previous;
}
