/**
 * Runtime registration and update APIs for Fig Fast Refresh.
 *
 * @module
 */
import type {
  RefreshAdapter,
  RefreshFamily,
  RefreshUpdate,
} from "@bgub/fig-reconciler/refresh";

// The Fig Fast Refresh runtime. A bundler transform (dev only) registers each
// component version under a stable id and records its hook signature, then calls
// performRefresh() from an import.meta.hot.accept handler. The runtime groups
// versions into families, decides which can re-render in place vs must remount,
// and drives the reconciler.

interface Signature {
  forceReset: boolean;
  fullKey?: string;
  getCustomHooks?: () => readonly unknown[];
  key: string;
}

const familiesByType = new WeakMap<object, RefreshFamily>();
const familiesById = new Map<string, RefreshFamily>();
const signatures = new WeakMap<object, Signature>();
const opaqueHookIds = new WeakMap<object, number>();
let nextOpaqueHookId = 1;
const renderers = new Set<RefreshAdapter>();
const unscheduledRefreshes: RefreshUpdate[] = [];
let pendingUpdates: Array<[RefreshFamily, object]> = [];

function asKey(type: unknown): object | null {
  if (typeof type === "function") return type;
  return typeof type === "object" && type !== null ? type : null;
}

function resolveFamilyByType(type: unknown): RefreshFamily | undefined {
  const key = asKey(type);
  return key === null ? undefined : familiesByType.get(key);
}

// Register a component version under a stable id (e.g. "src/App.tsx#App"). The
// first version creates a family; later versions of the same id queue an update.
/** Register. */
export function register(type: unknown, id: string): void {
  const key = asKey(type);
  if (key === null || familiesByType.has(key)) return;

  let family = familiesById.get(id);
  if (family === undefined) {
    family = { current: key };
    familiesById.set(id, family);
  } else {
    pendingUpdates.push([family, key]);
  }
  familiesByType.set(key, family);
}

// Record a component or custom hook's signature. Differing resolved signatures
// between versions (or forceReset) mean a remount; identical signatures
// re-render in place. `getCustomHooks` lazily resolves imported/external hook
// functions so cross-file custom hooks can preserve state when their own
// signatures stay compatible.
/** Sets signature. */
export function setSignature(
  type: unknown,
  key: string,
  forceReset = false,
  getCustomHooks?: () => readonly unknown[],
): void {
  const target = asKey(type);
  if (target !== null) {
    signatures.set(target, { forceReset, getCustomHooks, key });
  }
}

// Check whether an updated module namespace still qualifies as a Fast Refresh
// boundary: it must export at least one value, keep every previously exported
// binding, and export only registered components.
/** Checks whether a module namespace is a valid Fast Refresh boundary. */
export function isRefreshBoundary(
  moduleExports: unknown,
  previousExports?: readonly string[],
): boolean {
  if (typeof moduleExports !== "object" || moduleExports === null) {
    return false;
  }

  const record = moduleExports as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0) return false;

  if (previousExports !== undefined) {
    for (const key of previousExports) {
      if (!Object.hasOwn(record, key)) {
        return false;
      }
    }
  }

  for (const key of keys) {
    const value = asKey(record[key]);
    if (value === null || !familiesByType.has(value)) {
      return false;
    }
  }

  return true;
}

// Connect the runtime to a renderer-owned reconciler. The adapter installs the
// family resolver and schedules updates through the same reconciler instance.
/** Injects renderer. */
export function injectRenderer(renderer: RefreshAdapter): void {
  if (renderers.has(renderer)) return;

  renderer.setRefreshHandler(resolveFamilyByType);
  renderers.add(renderer);
  for (const update of unscheduledRefreshes) {
    renderer.scheduleRefresh(update);
  }
  unscheduledRefreshes.length = 0;
}

// Apply queued registrations: advance each family to its newest version, bucket
// it as updated (re-render in place) or stale (remount), and drive the renderers.
/** Performs refresh. */
export function performRefresh(): RefreshUpdate | null {
  if (pendingUpdates.length === 0) return null;

  const updates = pendingUpdates;
  pendingUpdates = [];

  const updatedFamilies = new Set<RefreshFamily>();
  const staleFamilies = new Set<RefreshFamily>();

  for (const [family, nextType] of updates) {
    const prevType = family.current;
    family.current = nextType;
    if (isSignatureStale(prevType, nextType)) staleFamilies.add(family);
    else updatedFamilies.add(family);
  }

  // If a family was edited more than once and any edit was stale, prefer remount.
  for (const family of staleFamilies) updatedFamilies.delete(family);

  const update: RefreshUpdate = { staleFamilies, updatedFamilies };
  if (renderers.size === 0) {
    unscheduledRefreshes.push(update);
    return update;
  }
  for (const renderer of renderers) renderer.scheduleRefresh(update);
  return update;
}

function opaqueHookId(target: object): number {
  let id = opaqueHookIds.get(target);
  if (id === undefined) {
    id = nextOpaqueHookId++;
    opaqueHookIds.set(target, id);
  }
  return id;
}

function resolveSignatureKey(
  target: object,
  visited: Set<object> | null = null,
): string | null {
  const sig = signatures.get(target);
  if (sig === undefined) {
    return `#opaque:${opaqueHookId(target)}`;
  }
  if (sig.forceReset) return null;
  if (sig.fullKey !== undefined) return sig.fullKey;
  if (sig.getCustomHooks === undefined) {
    sig.fullKey = sig.key;
    return sig.key;
  }
  if (visited?.has(target) === true) return null;

  const seen = visited ?? new Set<object>();
  seen.add(target);
  try {
    const hooks = sig.getCustomHooks();
    const parts = [sig.key];
    for (const hook of hooks) {
      const hookKey = asKey(hook);
      if (hookKey === null) return null;
      const resolved = resolveSignatureKey(hookKey, seen);
      if (resolved === null) return null;
      parts.push(`[${resolved}]`);
    }
    const fullKey = parts.join("\n");
    sig.fullKey = fullKey;
    return fullKey;
  } catch {
    return null;
  } finally {
    seen.delete(target);
  }
}

function isSignatureStale(prevType: unknown, nextType: object): boolean {
  const prevKey = asKey(prevType);
  const prevSig = prevKey === null ? undefined : signatures.get(prevKey);
  const nextSig = signatures.get(nextType);

  if (prevSig === undefined && nextSig === undefined) return false;
  if (prevKey === null || prevSig === undefined || nextSig === undefined) {
    return true;
  }
  if (nextSig.forceReset) return true;

  const prevFull = resolveSignatureKey(prevKey);
  const nextFull = resolveSignatureKey(nextType);
  return prevFull === null || nextFull === null || prevFull !== nextFull;
}
