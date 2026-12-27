import { wrappedClientComponent } from "@bgub/fig/internal";
import type { RefreshFamily, RefreshUpdate } from "./refresh.ts";

type RefreshFamilyResolver = (type: unknown) => RefreshFamily | undefined;

let resolveFamily: RefreshFamilyResolver | null = null;
// Monotonic per-family epoch incremented on stale edits, paired with each
// registered type's epoch. Unlike a transient render-time set, this stays
// accurate across post-commit sync flushes and deferred Suspense/Activity
// retries so fresh mounts never double-remount and delayed renders still reset.
const familyEpochs = new WeakMap<RefreshFamily, number>();
const typeEpochs = new WeakMap<object, number>();

function asObject(value: unknown): object | null {
  if (typeof value === "function") return value;
  return typeof value === "object" && value !== null ? value : null;
}

export function setRefreshHandlerState(
  handler: RefreshFamilyResolver | null,
): void {
  resolveFamily = handler;
}

export function hasRefreshHandler(): boolean {
  return resolveFamily !== null;
}

export function refreshFamilyFor(type: unknown): RefreshFamily | undefined {
  return resolveFamily?.(type);
}

export function resolveLatestType(type: unknown): unknown {
  const family = resolveFamily?.(type);
  return family === undefined ? type : family.current;
}

function stampCurrentType(family: RefreshFamily, epoch: number): void {
  const current = asObject(family.current);
  if (current !== null) typeEpochs.set(current, epoch);
}

export function recordRefreshUpdate(update: RefreshUpdate): void {
  for (const family of update.staleFamilies) {
    const nextEpoch = (familyEpochs.get(family) ?? 0) + 1;
    familyEpochs.set(family, nextEpoch);
    stampCurrentType(family, nextEpoch);
  }
  for (const family of update.updatedFamilies) {
    if (update.staleFamilies.has(family)) continue;
    const epoch = familyEpochs.get(family) ?? 0;
    if (epoch !== 0) stampCurrentType(family, epoch);
  }
}

export function matchesComponentFamily(
  fiberType: unknown,
  childType: unknown,
): boolean {
  const resolve = resolveFamily;
  if (resolve === null) return fiberType === childType;
  const wrapped = wrappedClientComponent(fiberType);
  if (wrapped !== undefined && fiberType !== childType) {
    // Only the family matters: the component inside remounts itself if stale.
    const family = resolve(wrapped);
    return (
      family !== undefined &&
      family === resolve(wrappedClientComponent(childType))
    );
  }
  const family = resolve(fiberType);
  if (family === undefined) return fiberType === childType;
  if (family !== resolve(childType)) return false;
  const currentEpoch = familyEpochs.get(family) ?? 0;
  if (currentEpoch === 0) return true;
  const fiberKey = asObject(fiberType);
  return fiberKey !== null && (typeEpochs.get(fiberKey) ?? 0) === currentEpoch;
}
