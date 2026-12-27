import { describe, expect, it } from "vitest";
import {
  claimNextRetryLane,
  createLaneMap,
  currentTransitionScope,
  DefaultLane,
  DeferredLane,
  entangleDeferredLane,
  getEntangledLanes,
  getHighestPriorityLane,
  getHighestPriorityLanes,
  getLanePriority,
  getLaneSchedulerPriority,
  getNextLanes,
  IdleHydrationLane,
  IdleLane,
  InputContinuousLane,
  includesSomeLane,
  type LaneRoot,
  markRootEntangled,
  markRootFinished,
  markRootSuspended,
  markRootPinged,
  markRootUpdated,
  mergeLanes,
  NoLanes,
  NonIdleLanes,
  NoTimestamp,
  OffscreenLane,
  RetryLane1,
  RetryLane2,
  RetryLanes,
  requestUpdateLane,
  runWithPriority,
  runWithTransition,
  runWithTransitionLane,
  SelectiveHydrationLane,
  SyncLane,
  TotalLanes,
  transitionOptionsHooks,
  TransitionLane1,
  TransitionLane2,
  TransitionLane3,
  TransitionLanes,
} from "./lanes.ts";
import {
  getCurrentTransitionTypes,
  getRootTransitionOptions,
  interruptsCurrentViewTransition,
} from "./transition-options.ts";
import { NormalPriority } from "./scheduler.ts";

function root(): LaneRoot {
  return {
    pendingLanes: NoLanes,
    suspendedLanes: NoLanes,
    pingedLanes: NoLanes,
    expiredLanes: NoLanes,
    entangledLanes: NoLanes,
    entanglements: createLaneMap(NoLanes),
    expirationTimes: createLaneMap(NoTimestamp),
  };
}

describe("lanes", () => {
  it("uses a React-shaped 31 lane bitmask", () => {
    expect(TotalLanes).toBe(31);
    expect(IdleLane).toBe(1 << 28);
    expect(getHighestPriorityLane(DefaultLane | InputContinuousLane)).toBe(
      InputContinuousLane,
    );
    expect(getLanePriority(DefaultLane)).toBe("default");
    expect(NonIdleLanes & DefaultLane).toBe(DefaultLane);
    expect(NonIdleLanes & (IdleHydrationLane | IdleLane | OffscreenLane)).toBe(
      NoLanes,
    );
  });

  it("schedules selective hydration as non-idle default-priority work", () => {
    expect(NonIdleLanes & SelectiveHydrationLane).toBe(SelectiveHydrationLane);
    expect(getLanePriority(SelectiveHydrationLane)).toBe("default");
    expect(getLaneSchedulerPriority(SelectiveHydrationLane)).toBe(
      NormalPriority,
    );
  });

  it("tracks scoped update priority", () => {
    expect(requestUpdateLane()).toBe(DefaultLane);

    runWithPriority(SyncLane, () => {
      expect(requestUpdateLane()).toBe(SyncLane);
    });

    expect(requestUpdateLane()).toBe(DefaultLane);
  });

  it("claims retry lanes round-robin", () => {
    const first = claimNextRetryLane();
    const claimed = [
      first,
      claimNextRetryLane(),
      claimNextRetryLane(),
      claimNextRetryLane(),
    ];

    for (const lane of claimed) {
      expect(includesSomeLane(RetryLanes, lane)).toBe(true);
    }

    expect(new Set(claimed).size).toBe(4);
    expect(claimNextRetryLane()).toBe(first);
  });

  it("shares the enclosing transition scope but gives each callback its own signal", () => {
    runWithTransition((signal) => {
      const lane = requestUpdateLane();
      const outer = currentTransitionScope;
      expect(includesSomeLane(TransitionLanes, lane)).toBe(true);
      expect(outer?.signal).toBe(signal);

      const innerSignal = runWithTransition((inner) => {
        expect(requestUpdateLane()).toBe(lane);
        expect(currentTransitionScope).toBe(outer);
        return inner;
      });
      expect(innerSignal.aborted).toBe(true);
      expect(signal.aborted).toBe(false);
      expect(currentTransitionScope).toBe(outer);
      runWithPriority(SyncLane, () => {
        expect(currentTransitionScope).toBeNull();
      });
      expect(currentTransitionScope).toBe(outer);
    });

    expect(requestUpdateLane()).toBe(DefaultLane);
    expect(currentTransitionScope).toBeNull();
  });

  it("does not inherit an already aborted transition scope", () => {
    const controller = new AbortController();
    runWithTransitionLane(
      TransitionLane1,
      () => {
        controller.abort();
        runWithTransition((signal) => {
          expect(currentTransitionScope?.signal).toBe(signal);
          expect(signal.aborted).toBe(false);
        });
      },
      undefined,
      controller,
    );
  });

  it("batches retry lanes together while keeping deferred lane distinct", () => {
    expect(getHighestPriorityLanes(RetryLane1 | RetryLane2 | IdleLane)).toBe(
      RetryLane1 | RetryLane2,
    );
    expect(getLanePriority(DeferredLane)).toBe("deferred");
    expect(DeferredLane).toBe(1 << 30);
  });

  it("unions transition types within a lane and releases them with the scope", () => {
    let transitionLane = NoLanes;
    runWithTransition(
      () => {
        const lane = requestUpdateLane();
        transitionLane = lane;
        expect(getCurrentTransitionTypes(lane)).toEqual(
          new Set(["navigation"]),
        );

        runWithTransition(
          () => {
            expect(getCurrentTransitionTypes(lane)).toEqual(
              new Set(["navigation", "forward"]),
            );
          },
          { types: ["forward", "navigation"] },
        );

        expect(getCurrentTransitionTypes(lane)).toEqual(
          new Set(["navigation", "forward"]),
        );
      },
      { types: ["navigation"] },
    );

    expect(getCurrentTransitionTypes(transitionLane)).toBe(null);
  });

  it("keeps transition types active across an async scope", async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let transitionLane = NoLanes;

    const pending = runWithTransition(
      async (_signal, update) => {
        transitionLane = requestUpdateLane();
        await gate;
        expect(requestUpdateLane()).toBe(DefaultLane);
        update(() => expect(requestUpdateLane()).toBe(transitionLane));
        expect(getCurrentTransitionTypes(transitionLane)).toEqual(
          new Set(["navigation"]),
        );
      },
      { types: ["navigation"] },
    );

    release();
    await pending;
    expect(getCurrentTransitionTypes(transitionLane)).toBe(null);
  });

  it("retains an interrupting view-transition policy for the lane scope", () => {
    let transitionLane = NoLanes;
    runWithTransition(
      () => {
        transitionLane = requestUpdateLane();
        expect(interruptsCurrentViewTransition(transitionLane)).toBe(true);

        runWithTransition(() => {
          expect(interruptsCurrentViewTransition(transitionLane)).toBe(true);
        });
      },
      { viewTransition: "interrupt" },
    );

    expect(interruptsCurrentViewTransition(transitionLane)).toBe(false);
  });

  it("lets interruption win when rendered lanes merge transition options", () => {
    const laneRoot = {};
    let typedLane = NoLanes;
    let interruptingLane = NoLanes;

    runWithTransition(
      () => {
        typedLane = requestUpdateLane();
        transitionOptionsHooks.record?.(laneRoot, typedLane);
      },
      { types: ["navigation"] },
    );
    runWithTransition(
      () => {
        interruptingLane = requestUpdateLane();
        transitionOptionsHooks.record?.(laneRoot, interruptingLane);
      },
      { types: ["forward"], viewTransition: "interrupt" },
    );

    expect(interruptingLane).not.toBe(typedLane);
    expect(
      getRootTransitionOptions(
        laneRoot,
        mergeLanes(typedLane, interruptingLane),
      ),
    ).toEqual({
      interrupt: true,
      types: ["navigation", "forward"],
    });

    transitionOptionsHooks.complete?.(laneRoot, NoLanes);
  });

  it("selects pending non-suspended lanes and includes entanglements", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, TransitionLane1);
    markRootUpdated(laneRoot, TransitionLane2);
    laneRoot.suspendedLanes = TransitionLane1;

    expect(getNextLanes(laneRoot)).toBe(TransitionLane2);

    markRootEntangled(laneRoot, mergeLanes(TransitionLane1, TransitionLane2));
    laneRoot.suspendedLanes = NoLanes;

    expect(getNextLanes(laneRoot)).toBe(TransitionLane1 | TransitionLane2);
  });

  it("does not let expired lanes bypass suspended lanes", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, SyncLane);
    markRootUpdated(laneRoot, TransitionLane1);
    laneRoot.suspendedLanes = TransitionLane1;
    laneRoot.expiredLanes = TransitionLane1;

    expect(getNextLanes(laneRoot)).toBe(SyncLane);
  });

  it("includes transitive entangled lanes", () => {
    const laneRoot = root();

    markRootEntangled(laneRoot, mergeLanes(TransitionLane1, TransitionLane2));
    markRootEntangled(laneRoot, mergeLanes(TransitionLane2, TransitionLane3));

    expect(getEntangledLanes(laneRoot, TransitionLane1)).toBe(
      TransitionLane1 | TransitionLane2 | TransitionLane3,
    );
  });
  it("selects unrelated transitions separately, including expired and pinged work", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, TransitionLane1 | TransitionLane2);
    expect(getNextLanes(laneRoot)).toBe(TransitionLane1);
    laneRoot.expiredLanes = TransitionLane1 | TransitionLane2;
    expect(getNextLanes(laneRoot)).toBe(TransitionLane1);
    markRootSuspended(laneRoot, TransitionLane1 | TransitionLane2);
    expect(getNextLanes(laneRoot)).toBe(NoLanes);
    markRootPinged(laneRoot, TransitionLane1 | TransitionLane2);
    expect(getNextLanes(laneRoot)).toBe(TransitionLane1);
    markRootFinished(laneRoot, TransitionLane2);
    expect(getNextLanes(laneRoot)).toBe(TransitionLane2);
  });

  it("includes newly entangled work when continuing an in-progress transition", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, TransitionLane1 | TransitionLane2);
    markRootEntangled(laneRoot, TransitionLane1 | TransitionLane2);
    expect(getNextLanes(laneRoot, TransitionLane1)).toBe(
      TransitionLane1 | TransitionLane2,
    );
  });

  it("does not resume suspended in-progress work ahead of a ready transition", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, TransitionLane1 | TransitionLane2);
    markRootSuspended(laneRoot, TransitionLane1);
    expect(getNextLanes(laneRoot, TransitionLane1)).toBe(TransitionLane2);
  });

  it("drops completed dependency edges before a lane is reused", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, TransitionLane1 | TransitionLane2);
    markRootEntangled(laneRoot, TransitionLane1 | TransitionLane2);
    markRootFinished(laneRoot, TransitionLane2);
    markRootUpdated(laneRoot, TransitionLane1);
    expect(getEntangledLanes(laneRoot, TransitionLane2)).toBe(TransitionLane2);
  });

  it("entangles DeferredLane one-way and clears completed originating edges", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, DefaultLane);
    markRootUpdated(laneRoot, DeferredLane);
    entangleDeferredLane(laneRoot, DefaultLane);

    expect(getEntangledLanes(laneRoot, DeferredLane)).toBe(
      DefaultLane | DeferredLane,
    );
    expect(getEntangledLanes(laneRoot, DefaultLane)).toBe(DefaultLane);

    markRootSuspended(laneRoot, DefaultLane);
    expect(getNextLanes(laneRoot)).toBe(DefaultLane | DeferredLane);

    markRootFinished(laneRoot, DeferredLane);
    expect(getEntangledLanes(laneRoot, DeferredLane)).toBe(DeferredLane);
  });

  it("keeps other lanes suspended when a render schedules deferred work", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, SyncLane);
    markRootUpdated(laneRoot, DefaultLane);
    markRootUpdated(laneRoot, DeferredLane);
    markRootSuspended(laneRoot, SyncLane | DefaultLane | DeferredLane);
    markRootPinged(laneRoot, DefaultLane);

    markRootUpdated(laneRoot, DeferredLane);
    expect(laneRoot.suspendedLanes).toBe(SyncLane | DefaultLane);
    expect(laneRoot.pingedLanes).toBe(DefaultLane);

    // Any other update may be what they wait for.
    markRootUpdated(laneRoot, TransitionLane1);
    expect(laneRoot.suspendedLanes).toBe(NoLanes);
    expect(laneRoot.pingedLanes).toBe(NoLanes);
  });

  it("preserves originating pings when an entangled deferred render suspends", () => {
    const laneRoot = root();
    markRootUpdated(laneRoot, DefaultLane);
    markRootUpdated(laneRoot, DeferredLane);
    entangleDeferredLane(laneRoot, DefaultLane);

    markRootSuspended(laneRoot, DefaultLane);
    markRootPinged(laneRoot, DefaultLane);
    markRootSuspended(laneRoot, DefaultLane | DeferredLane);

    expect(laneRoot.suspendedLanes).toBe(DefaultLane | DeferredLane);
    expect(laneRoot.pingedLanes).toBe(DefaultLane);
    expect(getNextLanes(laneRoot)).toBe(DefaultLane);

    // Suspending the originating lane directly still clears its own ping.
    markRootSuspended(laneRoot, DefaultLane);
    expect(laneRoot.pingedLanes).toBe(NoLanes);
    expect(getNextLanes(laneRoot)).toBe(NoLanes);
  });
});

it("attributes overlapping async updates to their own scope and leaves unrelated work alone", async () => {
  let resolveA!: () => void;
  let resolveB!: () => void;
  const gateA = new Promise<void>((resolve) => {
    resolveA = resolve;
  });
  const gateB = new Promise<void>((resolve) => {
    resolveB = resolve;
  });
  const lanes: number[] = [];
  const afterAwait: number[] = [];
  let laneA = NoLanes;
  let laneB = NoLanes;
  const a = runWithTransition(async (_signal, update) => {
    laneA = requestUpdateLane();
    await gateA;
    afterAwait.push(requestUpdateLane());
    update(() => {
      lanes.push(requestUpdateLane());
    });
  });
  const b = runWithTransition(async (_signal, update) => {
    laneB = requestUpdateLane();
    await gateB;
    afterAwait.push(requestUpdateLane());
    update(() => {
      lanes.push(requestUpdateLane());
    });
  });
  expect(laneA).not.toBe(laneB);
  expect(requestUpdateLane()).toBe(DefaultLane);
  resolveB();
  await b;
  expect(lanes).toEqual([laneB]);
  expect(requestUpdateLane()).toBe(DefaultLane);
  resolveA();
  await a;
  expect(lanes).toEqual([laneB, laneA]);
  expect(afterAwait).toEqual([DefaultLane, DefaultLane]);
});

it("retires an explicit scope on settlement and restores priority after a thrown update", async () => {
  let late!: import("@bgub/fig").TransitionUpdate;
  let scopeSignal!: AbortSignal;
  const calls: string[] = [];
  await runWithTransition(async (signal, update) => {
    scopeSignal = signal;
    late = update;
    await Promise.resolve();
    expect(() =>
      update(() => {
        throw new Error("update failed");
      }),
    ).toThrow("update failed");
    expect(requestUpdateLane()).toBe(DefaultLane);
    update(() => {
      calls.push("live");
    });
  });
  expect(scopeSignal.aborted).toBe(true);
  late(() => {
    calls.push("late");
  });
  expect(calls).toEqual(["live"]);
});

it("releases transition options immediately on cancellation before promise settlement", async () => {
  const controller = new AbortController();
  let resolve!: () => void;
  const gate = new Promise<void>((done) => {
    resolve = done;
  });
  let late!: import("@bgub/fig").TransitionUpdate;
  const pending = runWithTransitionLane(
    TransitionLane1,
    (_signal, update) => {
      late = update;
      return gate;
    },
    { types: ["cancelled"] },
    controller,
  );
  expect(getCurrentTransitionTypes(TransitionLane1)).toEqual(
    new Set(["cancelled"]),
  );
  controller.abort();
  expect(getCurrentTransitionTypes(TransitionLane1)).toBe(null);
  late(() => {
    throw new Error("retired callback ran");
  });
  resolve();
  await pending;
  expect(getCurrentTransitionTypes(TransitionLane1)).toBe(null);
});
