import type {
  AssetResourceOwner,
  HostCommitActivation,
} from "@bgub/fig-reconciler";
import type { MixinContext } from "@bgub/fig";
import { mixinSlot } from "@bgub/fig/internal";
import { isEmptyPropValue, markUnattached } from "./tree.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** A callback owns work until its binding signal aborts. */
export type Bind<T extends Element = Element> = (
  node: T,
  signal: AbortSignal,
) => undefined;

const HostBindingBrand = Symbol.for("fig.host-binding");

/** An opaque committed host behavior created by hostBinding(). */
export interface HostBinding<T extends Element = Element> {
  readonly [HostBindingBrand]: Bind<T>;
}

interface HostBindingDescriptor<
  T extends Element = Element,
> extends HostBinding<T> {
  readonly owner: object;
  readonly slot: string;
}

/** Host prop value; arrays preserve each member's independent lifetime. */
export type Binding<T extends Element = Element> =
  | Bind<T>
  | HostBinding<T>
  | readonly (Binding<T> | false | null | undefined)[];

/**
 * Declare a behavior inside a mixin. Its callback runs on each committed
 * update, with the same signal until the owner/slot disappears, is replaced,
 * or Activity hides the host. Raw bind functions retain callback lifetimes.
 */
export function hostBinding<T extends Element = Element>(
  context: MixinContext,
  owner: object,
  update: Bind<T>,
): HostBinding<T> {
  const binding: HostBindingDescriptor<T> = {
    [HostBindingBrand]: update,
    owner,
    slot: mixinSlot(context),
  };
  return binding;
}

type BindKey = number | string;

interface BindSlot {
  assetOwner: AssetResourceOwner | undefined;
  callback: Bind;
  owner: object | undefined;
  controller: AbortController | null;
  strictRan?: boolean;
}

const bindSlots = new WeakMap<Element, Map<BindKey, BindSlot>>();
const suspendedBindElements = new WeakSet<Element>();

interface PendingBind {
  element: Element;
  key: BindKey;
  update: boolean;
}

let pendingBinds: Map<BindSlot, PendingBind> | null = null;

/** Collect callbacks during mutation/restoration; activate after tree publication. */
export function deferBindCallbacks(
  mutate: () => void,
): HostCommitActivation<Element> {
  const previous = pendingBinds;
  const pending = new Map<BindSlot, PendingBind>();
  pendingBinds = pending;
  try {
    mutate();
  } finally {
    pendingBinds = previous;
  }
  return (run) => {
    // Callback-triggered work must not join a surrounding mutation's queue.
    const surrounding = pendingBinds;
    pendingBinds = null;
    try {
      for (const [slot, { element, key, update }] of pending)
        run(
          element,
          () => runBindSlot(element, key, slot, update),
          slot.assetOwner,
        );
    } finally {
      pending.clear();
      pendingBinds = surrounding;
    }
  };
}

/** Compose callbacks into one callable binding with a shared lifetime. */
export function composeBind<T extends Element = Element>(
  ...binds: Array<Bind<T> | false | null | undefined>
): Bind<T> {
  const callbacks = binds.filter(
    (bind): bind is Bind<T> => typeof bind === "function",
  );
  return (node, signal) => {
    for (const bind of callbacks) bind(node, signal);
  };
}

export function updateBind(
  element: Element,
  value: unknown,
  assetOwner?: AssetResourceOwner,
): void {
  const previous = bindSlots.get(element);
  if (isEmptyPropValue(value)) {
    if (previous !== undefined) detachElementBind(element);
    return;
  }

  const next = new Map<BindKey, BindSlot>();
  let position = 0;

  function add(key: BindKey, callback: Bind, owner?: object): void {
    const old = previous?.get(key);
    const same =
      old !== undefined &&
      old.owner === owner &&
      (owner !== undefined || old.callback === callback);
    const slot: BindSlot = same
      ? old
      : { assetOwner, callback, owner, controller: null };
    if (__DEV__ && !same && old !== undefined && old.owner === owner) {
      slot.strictRan = old.strictRan;
    }
    slot.assetOwner = assetOwner;
    slot.callback = callback;
    next.set(key, slot);
  }

  function collect(input: unknown): void {
    if (isEmptyPropValue(input)) position++;
    else if (Array.isArray(input)) input.forEach(collect);
    else if (typeof input === "function") add(position++, input as Bind);
    else if (isHostBinding(input)) {
      if (next.has(input.slot)) throw new Error("Duplicate host binding slot.");
      add(input.slot, input[HostBindingBrand], input.owner);
    } else {
      throw new Error("The bind prop must contain callbacks or host bindings.");
    }
  }

  // Single-callback fast path skips recursive array/host-binding inspection.
  if (typeof value === "function") add(0, value as Bind);
  else collect(value);

  // Retire removed or replaced owners before publishing any replacements.
  if (previous !== undefined) {
    for (const [key, old] of previous) {
      if (next.get(key) !== old) removeBindSlot(old);
    }
  }

  if (next.size === 0) {
    if (previous !== undefined) bindSlots.delete(element);
    return;
  }
  // Publish every retained lifetime before user code can throw and trigger
  // teardown, including siblings whose update has not run yet.
  bindSlots.set(element, next);
  markUnattached(element);
  for (const [key, slot] of next) {
    scheduleBindSlot(element, key, slot, slot.owner !== undefined);
  }
}

export function attachElementBind(element: Element): void {
  for (const [key, slot] of bindSlots.get(element) ?? [])
    scheduleBindSlot(element, key, slot, false);
}

export function suspendBind(element: Element): void {
  suspendedBindElements.add(element);
  abortElementBinds(element);
}

export function resumeBind(element: Element): void {
  suspendedBindElements.delete(element);
  attachElementBind(element);
}

export function detachElementBind(element: Element): void {
  abortElementBinds(element);
  bindSlots.delete(element);
}

function abortElementBinds(element: Element): void {
  for (const slot of bindSlots.get(element)?.values() ?? [])
    removeBindSlot(slot);
}

function scheduleBindSlot(
  element: Element,
  key: BindKey,
  slot: BindSlot,
  update: boolean,
): void {
  if (slot.controller !== null && !update) return;
  if (pendingBinds !== null) {
    pendingBinds.set(slot, { element, key, update });
  } else {
    runBindSlot(element, key, slot, update);
  }
}

function runBindSlot(
  element: Element,
  key: BindKey,
  slot: BindSlot,
  update: boolean,
): void {
  // A later mutation, visibility change, or callback can retire queued work.
  if (
    bindSlots.get(element)?.get(key) !== slot ||
    element.parentNode === null ||
    suspendedBindElements.has(element)
  )
    return;
  if (slot.controller !== null) {
    if (update) slot.callback(element, slot.controller.signal);
    return;
  }

  let runStrict = false;
  if (__DEV__) {
    // Marked before the callback so re-entrant attaches cannot re-enter the
    // strict cycle.
    runStrict = !slot.strictRan;
    slot.strictRan = true;
  }
  slot.controller = new AbortController();
  slot.callback(element, slot.controller.signal);
  if (__DEV__ && runStrict) {
    // Strict re-run: abort and re-invoke first-time binds so callbacks that
    // ignore their AbortSignal surface in development.
    removeBindSlot(slot);
    slot.controller = new AbortController();
    slot.callback(element, slot.controller.signal);
  }
}

function removeBindSlot(slot: BindSlot): void {
  const controller = slot.controller;
  slot.controller = null;
  controller?.abort();
}

function isHostBinding(value: unknown): value is HostBindingDescriptor {
  return (
    typeof value === "object" && value !== null && HostBindingBrand in value
  );
}
