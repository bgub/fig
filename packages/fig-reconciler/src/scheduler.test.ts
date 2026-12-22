import { describe, expect, it, vi } from "vitest";
import {
  act,
  ImmediatePriority,
  LowPriority,
  NormalPriority,
  requestPaint,
  scheduleCallback,
  shouldYieldToHost,
} from "./scheduler.ts";
import { waitForHostTurns } from "./test-utils.ts";

describe("scheduler", () => {
  it("runs higher priority tasks first", async () => {
    const calls: string[] = [];

    scheduleCallback(NormalPriority, () => {
      calls.push("normal");
    });
    scheduleCallback(ImmediatePriority, () => {
      calls.push("immediate");
    });

    await waitForHostTurns();
    expect(calls).toEqual(["immediate", "normal"]);
  });

  it("does not run cancelled tasks", async () => {
    const calls: string[] = [];
    const task = scheduleCallback(NormalPriority, () => {
      calls.push("cancelled");
    });

    task.cancel();

    await waitForHostTurns();
    expect(calls).toEqual([]);
  });

  it("keeps tasks scheduled by a lower priority callback", async () => {
    const calls: string[] = [];

    scheduleCallback(LowPriority, () => {
      calls.push("low");
      scheduleCallback(NormalPriority, () => {
        calls.push("normal");
      });
    });

    await waitForHostTurns();
    expect(calls).toEqual(["low", "normal"]);
  });

  it("resumes continuation callbacks after yielding for paint", async () => {
    // Freeze performance.now so a >=5ms host pause between starting the turn
    // and checking shouldYieldToHost cannot trip the frameInterval budget
    // before requestPaint is called.
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    const calls: string[] = [];

    try {
      scheduleCallback(NormalPriority, () => {
        calls.push(`first:${shouldYieldToHost()}`);
        requestPaint();
        calls.push(`yield:${shouldYieldToHost()}`);
        return () => {
          calls.push("second");
        };
      });

      await waitForHostTurns();
      expect(calls).toEqual(["first:false", "yield:true", "second"]);
    } finally {
      clock.mockRestore();
    }
  });

  it("captures scheduled work during an act scope", async () => {
    const calls: string[] = [];

    await act(async () => {
      scheduleCallback(NormalPriority, () => {
        calls.push("normal");
      });
      const cancelled = scheduleCallback(ImmediatePriority, () => {
        calls.push("cancelled");
      });

      cancelled.cancel();
      await Promise.resolve();

      scheduleCallback(ImmediatePriority, () => {
        calls.push("immediate");
      });

      expect(calls).toEqual([]);
    });

    expect(calls).toEqual(["immediate", "normal"]);
  });

  it("drains act continuations and microtask-scheduled work", async () => {
    const calls: string[] = [];

    await act(() => {
      scheduleCallback(NormalPriority, () => {
        calls.push("first");
        void Promise.resolve().then(() => {
          scheduleCallback(NormalPriority, () => {
            calls.push("third");
          });
        });

        return () => {
          calls.push("second");
        };
      });
    });

    expect(calls).toEqual(["first", "second", "third"]);
  });

  it("rejects act when synchronous tasks keep scheduling themselves", async () => {
    let calls = 0;
    function repeat(): undefined {
      // Bound the repro so a missing guard fails instead of hanging the suite.
      if (++calls < 2_000) scheduleCallback(NormalPriority, repeat);
    }

    await expect(
      act(() => scheduleCallback(NormalPriority, repeat)),
    ).rejects.toThrow("act() exceeded the synchronous work flush limit");

    expect(calls).toBe(1_000);
  });

  it("bounds a task that keeps returning a continuation", async () => {
    let runs = 0;
    function repeat(): typeof repeat | undefined {
      return ++runs < 2_000 ? repeat : undefined;
    }
    await expect(
      act(() => scheduleCallback(NormalPriority, repeat)),
    ).rejects.toThrow("synchronous work flush limit");
    expect(runs).toBe(1_000);
  });

  it("bounds branching work even when every chain is shallow", async () => {
    let calls = 0;
    function branch(): undefined {
      // Cap the repro so a missing guard still terminates.
      if (++calls > 6_000) return;
      scheduleCallback(NormalPriority, branch);
      scheduleCallback(NormalPriority, branch);
    }
    await expect(
      act(() => scheduleCallback(NormalPriority, branch)),
    ).rejects.toThrow("synchronous work flush limit");
    expect(calls).toBe(10_001); // One initial task and 10,000 follow-ups.
  });

  it("rejects synchronous loops while awaiting the act callback", async () => {
    let calls = 0;
    const pending = act(
      () =>
        new Promise<void>((resolve) => {
          function repeat(): undefined {
            if (++calls < 2_000) scheduleCallback(NormalPriority, repeat);
            else resolve();
          }
          scheduleCallback(NormalPriority, repeat);
        }),
    );
    await expect(pending).rejects.toThrow("synchronous work flush limit");
    expect(calls).toBe(1_000);
  });

  it("allows the last callback in a chain to cancel deeper work", async () => {
    let calls = 0;
    function repeat(): undefined {
      const next = scheduleCallback(NormalPriority, repeat);
      if (++calls === 1_000) next.cancel();
    }
    await act(() => scheduleCallback(NormalPriority, repeat));
    expect(calls).toBe(1_000);
  });

  it("keeps the outer queue when a nested act rejects", async () => {
    const callback = vi.fn(() => undefined);
    await act(async () => {
      await expect(
        act(() => {
          scheduleCallback(NormalPriority, callback);
          throw new Error("nested");
        }),
      ).rejects.toThrow("nested");
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("drains large batches of independent act tasks", async () => {
    let calls = 0;
    await act(() => {
      for (let i = 0; i < 10_001; i++) {
        scheduleCallback(NormalPriority, () => {
          calls++;
        });
      }
    });
    expect(calls).toBe(10_001);
  });

  it("flushes scheduled work awaited by an async act callback", async () => {
    const calls: string[] = [];

    await act(
      () =>
        new Promise<void>((resolve) => {
          scheduleCallback(NormalPriority, () => {
            calls.push("render");
            resolve();
          });
        }),
    );

    expect(calls).toEqual(["render"]);
  });

  it("does not construct a MessageChannel at import time", async () => {
    // A MessagePort with a message handler refs the Node event loop forever,
    // so an import-time channel keeps any process that transitively imports
    // the scheduler alive. The channel must be lazy (and unused under Node,
    // where setImmediate is preferred).
    const RealMessageChannel = globalThis.MessageChannel;
    let constructed = 0;
    vi.stubGlobal(
      "MessageChannel",
      class extends RealMessageChannel {
        constructor() {
          super();
          constructed += 1;
        }
      },
    );
    vi.resetModules();

    try {
      await import("./scheduler.ts");
      expect(constructed).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps draining remaining queued tasks after a task callback throws", async () => {
    const ticks: Array<() => void> = [];
    vi.stubGlobal("setImmediate", (callback: () => void) => {
      ticks.push(callback);
      return 0;
    });
    vi.resetModules();

    try {
      const mod = await import("./scheduler.ts");
      const calls: string[] = [];

      mod.scheduleCallback(mod.ImmediatePriority, () => {
        calls.push("throws");
        throw new Error("boom");
      });
      mod.scheduleCallback(mod.ImmediatePriority, () => {
        calls.push("after");
      });

      expect(ticks).toHaveLength(1);
      expect(() => ticks.shift()!()).toThrow("boom");
      expect(ticks).toHaveLength(1);
      ticks.shift()!();
      expect(calls).toEqual(["throws", "after"]);
      expect(ticks).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

it("preserves FIFO ties across continuations and callback preemption", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  const calls: string[] = [];
  try {
    scheduleCallback(NormalPriority, () => {
      calls.push("first");
      scheduleCallback(ImmediatePriority, () => {
        calls.push("urgent");
      });
      return () => {
        calls.push("resume");
      };
    });
    scheduleCallback(NormalPriority, () => {
      calls.push("second");
    });
    const last = scheduleCallback(LowPriority, () => {
      calls.push("cancelled");
    });
    last.cancel();
    await waitForHostTurns();
    expect(calls).toEqual(["first", "urgent", "resume", "second"]);
  } finally {
    clock.mockRestore();
  }
});
