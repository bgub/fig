/** Describes thenable. */
export type Thenable<T = unknown> = PromiseLike<T> & object;

type ThenableRecord<T> =
  | { status: "pending" }
  | { status: "fulfilled"; value: T }
  | { status: "rejected"; reason: unknown };

// One process-wide registry keyed by thenable identity: the reconciler's
// readPromise, the server renderers' dispatchers, and preloaders all share
// it, so suspend/settle semantics cannot drift between client and server.
const thenableRecords = new WeakMap<object, ThenableRecord<unknown>>();

function recordFor<T>(thenable: PromiseLike<T>): ThenableRecord<T> {
  const key = thenable as Thenable<T>;
  const existing = thenableRecords.get(key) as ThenableRecord<T> | undefined;
  if (existing !== undefined) return existing;

  let record: ThenableRecord<T> = { status: "pending" };
  thenableRecords.set(key, record);
  const settle = (next: ThenableRecord<T>) => {
    // Custom thenables can call both callbacks or throw after fulfilling.
    // Preserve the first settlement, just as native promise resolution does.
    if (record.status !== "pending") return;
    record = next;
    thenableRecords.set(key, next);
  };
  try {
    thenable.then(
      (value) => settle({ status: "fulfilled", value }),
      (reason: unknown) => settle({ reason, status: "rejected" }),
    );
  } catch (reason) {
    // A failed subscription is a cached rejection, not a forever-pending read.
    settle({ reason, status: "rejected" });
  }

  return record;
}

// Starts tracking without reading. Preloaders call this when they begin a
// load so that a thenable settled before its first render read resolves
// synchronously instead of suspending for one retry beat.
/** Tracks thenable. */
export function trackThenable<T>(thenable: PromiseLike<T>): void {
  recordFor(thenable);
}

/** Reads thenable. */
export function readThenable<T>(thenable: PromiseLike<T>): T {
  const record = recordFor(thenable);
  if (record.status === "fulfilled") return record.value;
  if (record.status === "rejected") throw record.reason;
  throw thenable;
}

/** Checks whether thenable. */
export function isThenable(value: unknown): value is Thenable {
  if (
    (typeof value !== "object" && typeof value !== "function") ||
    value === null
  ) {
    return false;
  }

  return "then" in value && typeof value.then === "function";
}

/** Schedules one retry in the async context where the listener is attached. */
export function attachThenableRetry(
  thenable: Thenable,
  retry: () => void,
): void {
  // Native promises already capture the subscriber's async context in .then().
  if (
    thenable instanceof Promise &&
    Object.getPrototypeOf(thenable) === Promise.prototype &&
    thenable.constructor === Promise &&
    thenable.then === Promise.prototype.then
  ) {
    try {
      void thenable.then(retry, retry);
      return;
    } catch {
      // Fall through for non-Promise receivers inheriting Promise.prototype.
    }
  }
  // Custom thenables invoke listeners in the resolver's context. Native
  // promise reactions capture the subscriber's context instead, preserving
  // request-local values on servers and interaction attribution in browsers.
  let resolve!: () => void;
  const settled = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  void settled.then(retry);
  // Ignore the value: adopting a nested thenable could delay the retry forever.
  const settle = () => resolve();
  try {
    thenable.then(settle, settle);
  } catch {
    settle();
  }
}
