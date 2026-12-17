import type {
  RefreshAdapter,
  RefreshFamily,
  RefreshUpdate,
} from "@bgub/fig-reconciler/refresh";
import { describe, expect, it, vi } from "vitest";
import {
  injectRenderer,
  isRefreshBoundary,
  performRefresh,
  register,
  setSignature,
} from "./index.ts";

// Families are module-global, so each test uses unique ids and fresh functions.
let lastUpdate: RefreshUpdate | null = null;
let resolveFamily = (_type: unknown): RefreshFamily | undefined => undefined;
injectRenderer({
  setRefreshHandler(handler) {
    resolveFamily = handler;
  },
  scheduleRefresh(update) {
    lastUpdate = update;
  },
});

function component(label: string): () => string {
  // Named "Component" so tests exercise component-like function identities.
  return { Component: () => label }.Component;
}

describe("@bgub/fig-refresh runtime", () => {
  it("groups versions of the same id into one family", () => {
    const v1 = component("v1");
    const v2 = component("v2");
    register(v1, "mod#A");
    register(v2, "mod#A");

    const update = performRefresh();
    expect(update?.updatedFamilies.size).toBe(1);
    expect([...update!.updatedFamilies][0]?.current).toBe(v2);
    expect(resolveFamily(v1)?.current).toBe(v2);
  });

  it("returns null and calls no renderer when nothing is pending", () => {
    performRefresh(); // drain anything queued by earlier tests
    lastUpdate = null;
    expect(performRefresh()).toBeNull();
    expect(lastUpdate).toBeNull();
  });

  it("buckets a same-signature edit as updated (re-render in place)", () => {
    const v1 = component("b1");
    const v2 = component("b2");
    register(v1, "mod#B");
    setSignature(v1, "useState");
    register(v2, "mod#B");
    setSignature(v2, "useState");

    const update = performRefresh();
    const family = [...update!.updatedFamilies][0];
    expect(family?.current).toBe(v2);
    expect(update?.updatedFamilies.has(family!)).toBe(true);
    expect(update?.staleFamilies.size).toBe(0);
  });

  it("buckets a changed-signature edit as stale (remount)", () => {
    const v1 = component("c1");
    const v2 = component("c2");
    register(v1, "mod#C");
    setSignature(v1, "useState");
    register(v2, "mod#C");
    setSignature(v2, "useState\nuseRef");

    const update = performRefresh();
    const family = [...update!.staleFamilies][0];
    expect(family?.current).toBe(v2);
    expect(update?.staleFamilies.has(family!)).toBe(true);
    expect(update?.updatedFamilies.size).toBe(0);
  });

  it("treats forceReset as stale", () => {
    const v1 = component("d1");
    const v2 = component("d2");
    register(v1, "mod#D");
    setSignature(v1, "useState");
    register(v2, "mod#D");
    setSignature(v2, "useState", true);

    const update = performRefresh();
    const family = [...update!.staleFamilies][0];
    expect(family?.current).toBe(v2);
    expect(update?.staleFamilies.has(family!)).toBe(true);
  });

  it("replays refreshes performed before a renderer is injected", async () => {
    vi.resetModules();
    const runtime = await import("./index.ts");
    let delivered: RefreshUpdate | null = null;
    const setRefreshHandler = vi.fn();
    const v1 = component("e1");
    const v2 = component("e2");

    runtime.register(v1, "mod#E");
    runtime.setSignature(v1, "useState");
    runtime.register(v2, "mod#E");
    runtime.setSignature(v2, "useState");

    const update = runtime.performRefresh();
    expect(update?.updatedFamilies.size).toBe(1);
    expect(delivered).toBeNull();

    const renderer: RefreshAdapter = {
      setRefreshHandler,
      scheduleRefresh(nextUpdate) {
        delivered = nextUpdate;
      },
    };
    runtime.injectRenderer(renderer);
    runtime.injectRenderer(renderer);

    expect(delivered).toBe(update);
    expect(setRefreshHandler).toHaveBeenCalledOnce();
  });

  it("validates module namespaces as Fast Refresh boundaries", () => {
    const Card = component("card");
    const Badge = component("badge");
    const Unregistered = component("other");
    register(Card, "mod#Card");
    register(Badge, "mod#Badge");

    expect(isRefreshBoundary({ Card }, ["Card"])).toBe(true);
    // Adding a new component export preserves existing bindings.
    expect(isRefreshBoundary({ Card, Badge }, ["Card"])).toBe(true);
    // Missing or renamed previous exports must invalidate.
    expect(isRefreshBoundary({ Badge }, ["Card"])).toBe(false);
    // Any non-component or unregistered export must invalidate.
    expect(isRefreshBoundary({ Card, answer: 42 }, ["Card"])).toBe(false);
    expect(isRefreshBoundary({ Card, Unregistered }, ["Card"])).toBe(false);
    // Empty or non-object namespaces are not boundaries.
    expect(isRefreshBoundary({}, [])).toBe(false);
    expect(isRefreshBoundary(null, ["Card"])).toBe(false);
    expect(isRefreshBoundary(undefined, ["Card"])).toBe(false);
  });

  it("preserves state across edits when imported library or custom hooks stay compatible", () => {
    // Untransformed library hook (no setSignature call, same function reference)
    const useLibraryHook = () => "route-param";
    const c1 = component("lib1");
    const c2 = component("lib2");
    register(c1, "mod#LibRoute");
    setSignature(c1, "useLibraryHook", false, () => [useLibraryHook]);
    register(c2, "mod#LibRoute");
    setSignature(c2, "useLibraryHook", false, () => [useLibraryHook]);

    const libUpdate = performRefresh();
    expect(libUpdate?.updatedFamilies.size).toBe(1);
    expect(libUpdate?.staleFamilies.size).toBe(0);

    // Cross-file custom hook edited with the same internal hook signature
    const useCounterV1 = () => 1;
    const useCounterV2 = () => 2;
    setSignature(useCounterV1, "useState{[n,setN]}");
    setSignature(useCounterV2, "useState{[n,setN]}");
    const h1 = component("hook1");
    const h2 = component("hook2");
    register(h1, "mod#CustomHookComp");
    setSignature(h1, "useCounter", false, () => [useCounterV1]);
    register(h2, "mod#CustomHookComp");
    setSignature(h2, "useCounter", false, () => [useCounterV2]);

    const sameHookUpdate = performRefresh();
    expect(sameHookUpdate?.updatedFamilies.size).toBe(1);
    expect(sameHookUpdate?.staleFamilies.size).toBe(0);

    // Cross-file custom hook edited with a different internal hook signature
    const useCounterV3 = () => 3;
    setSignature(useCounterV3, "useState{[n,setN]}\nuseState{[step,setStep]}");
    const h3 = component("hook3");
    register(h3, "mod#CustomHookComp");
    setSignature(h3, "useCounter", false, () => [useCounterV3]);

    const changedHookUpdate = performRefresh();
    expect(changedHookUpdate?.staleFamilies.size).toBe(1);
    expect(changedHookUpdate?.updatedFamilies.size).toBe(0);
  });

  it("remounts when an unregistered external hook reloads or custom hook resolution fails", () => {
    const useUnregisteredV1 = () => 1;
    const useUnregisteredV2 = () => 2;
    const u1 = component("unreg1");
    const u2 = component("unreg2");
    register(u1, "mod#Unreg");
    setSignature(u1, "useUnregistered", false, () => [useUnregisteredV1]);
    register(u2, "mod#Unreg");
    setSignature(u2, "useUnregistered", false, () => [useUnregisteredV2]);

    const reloadedUpdate = performRefresh();
    expect(reloadedUpdate?.staleFamilies.size).toBe(1);
    expect(reloadedUpdate?.updatedFamilies.size).toBe(0);

    // Cyclic custom hook graph forces reset safely without stack overflow.
    const useCycleA = () => 1;
    const useCycleB = () => 2;
    setSignature(useCycleA, "useCycleB", false, () => [useCycleB]);
    setSignature(useCycleB, "useCycleA", false, () => [useCycleA]);
    const cyc1 = component("cyc1");
    const cyc2 = component("cyc2");
    register(cyc1, "mod#Cycle");
    setSignature(cyc1, "useCycleA", false, () => [useCycleA]);
    register(cyc2, "mod#Cycle");
    setSignature(cyc2, "useCycleA", false, () => [useCycleA]);

    const cycleUpdate = performRefresh();
    expect(cycleUpdate?.staleFamilies.size).toBe(1);

    // Throwing getCustomHooks forces reset safely.
    const thr1 = component("thr1");
    const thr2 = component("thr2");
    register(thr1, "mod#Throw");
    setSignature(thr1, "useBad", false, () => {
      throw new Error("not initialized");
    });
    register(thr2, "mod#Throw");
    setSignature(thr2, "useBad", false, () => [useUnregisteredV1]);

    const throwUpdate = performRefresh();
    expect(throwUpdate?.staleFamilies.size).toBe(1);
  });
});
