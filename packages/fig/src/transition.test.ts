import { expect, it } from "vitest";
import {
  runTransitionScope,
  transition,
  type TransitionUpdate,
} from "./transition.ts";

it("returns the original result and retires synchronous renderer-free scopes", () => {
  let late!: TransitionUpdate;
  let captured!: AbortSignal;
  let calls = 0;
  const result = transition((signal, update) => {
    captured = signal;
    late = update;
    expect(signal.aborted).toBe(false);
    update(() => {
      calls++;
    });
    return 42;
  });
  expect(result).toBe(42);
  expect(captured.aborted).toBe(true);
  late(() => {
    calls++;
  });
  expect(calls).toBe(1);
});

it("returns the original promise and retires rejected scopes", async () => {
  const failure = new Error("failed");
  let reject!: (error: Error) => void;
  const pending = new Promise<void>((_resolve, rejectPromise) => {
    reject = rejectPromise;
  });
  let late!: TransitionUpdate;
  let captured!: AbortSignal;
  const result = transition((signal, update) => {
    captured = signal;
    late = update;
    return pending;
  });
  expect(result).toBe(pending);
  expect(captured.aborted).toBe(false);
  reject(failure);
  await expect(result).rejects.toBe(failure);
  expect(captured.aborted).toBe(true);
  late(() => {
    throw new Error("must not run");
  });
});

it("retires a throwing scope and rejects asynchronous update callbacks", () => {
  let captured!: AbortSignal;
  expect(() =>
    runTransitionScope(
      (signal, update) => {
        captured = signal;
        // @ts-expect-error Transition updates must not return promises.
        update(async () => {
          await Promise.resolve();
        });
      },
      (run) => run(),
    ),
  ).toThrow("Transition update callbacks must be synchronous.");
  expect(captured.aborted).toBe(true);
});

it("accepts synchronous return values and rejects PromiseLike update results", () => {
  transition((_signal, update) => {
    let calls = 0;
    update(() => {
      calls++;
    });
    update(() => calls++);
    expect(calls).toBe(2);

    const thenable: PromiseLike<void> = Promise.resolve();
    expect(() => {
      // @ts-expect-error Transition updates must not return thenables.
      update(() => thenable);
    }).toThrow("Transition update callbacks must be synchronous.");
  });
});

it("subscribes once to a single-consumption thenable and invokes onSettle once", () => {
  let subscriptions = 0;
  let resolve!: (value: string) => void;
  const singleUseThenable: PromiseLike<string> = {
    // oxlint-disable-next-line unicorn/no-thenable -- exercises single-subscription custom thenable
    then(onFulfilled) {
      subscriptions += 1;
      if (subscriptions > 1) {
        throw new Error("Thenable subscribed more than once.");
      }
      resolve = (value) => {
        onFulfilled?.(value);
      };
      return new Promise(() => undefined);
    },
  };
  let capturedSignal!: AbortSignal;
  const settlements: Array<{
    value: unknown;
    failed: boolean;
    asynchronous: boolean;
    abortedBeforeSettle: boolean;
  }> = [];

  const returned = runTransitionScope(
    (signal) => {
      capturedSignal = signal;
      return singleUseThenable;
    },
    (run) => run(),
    new AbortController(),
    (value, failed, asynchronous) => {
      settlements.push({
        value,
        failed,
        asynchronous,
        abortedBeforeSettle: capturedSignal.aborted,
      });
    },
  );

  expect(returned).toBe(singleUseThenable);
  expect(subscriptions).toBe(1);
  expect(capturedSignal.aborted).toBe(false);

  resolve("done");
  expect(capturedSignal.aborted).toBe(true);
  expect(settlements).toEqual([
    {
      value: "done",
      failed: false,
      asynchronous: true,
      abortedBeforeSettle: true,
    },
  ]);
});
