import {
  type EventPriority,
  type HydrationTargetResult,
  runWithEventPriority,
} from "@bgub/fig-reconciler";
import { abort } from "@bgub/fig/internal";
import type {
  ListenerKind,
  NativeEventDescriptor,
  RestoreDescriptor,
} from "./event-descriptor.ts";
import {
  type PropagationState,
  withCurrentTarget,
  withPropagationState,
} from "./event-propagation.ts";
import { isElementNode, parentOf } from "./tree.ts";

/** Describes container. */
export type Container = Document | DocumentFragment | Element;
type Batch = <T>(callback: () => T) => T;
type RootRun = <T>(callback: () => T) => T;

type EventDescriptor = NativeEventDescriptor | RestoreDescriptor;

interface EventSlot {
  // From the latest render. An update only replaces it with one that needs the
  // same listener.
  descriptor: EventDescriptor;
  controller: AbortController | null;
  // Counts scheduled restorations; only the latest one runs.
  restores: number;
  // Set while subscribed: its own element listener, or the shared root entry.
  listener: EventListener | RootListener | null;
  root: Container | null;
}

// Snapshot of one handler invocation, extracted before any handler runs: a
// re-entrant commit inside a handler may detach slots or swap callbacks
// mid-dispatch, and listeners subscribed when the event fired must still
// run exactly once with the fields they had at extraction.
interface DispatchEntry {
  descriptor: EventDescriptor;
  element: Element;
  slot: EventSlot;
}

// Doubles as its own listener options.
interface RootListener extends ListenerKind {
  count: number;
  listener: EventListener;
  release(this: void): void;
}

interface PortalChild {
  logicalParent: Container;
  root: Container;
  target: Container;
}

interface ContainerRecord {
  listeners: Set<RootListener>;
  // Each root delegates once per physical target, shared by all portal
  // children there. The root itself holds one permanent reference.
  targets: Map<Container, number>;
  run: RootRun;
}

export interface EventHydrationHooks {
  clear(container: Container): void;
  guard(root: Container, event: Event): HydrationTargetResult;
  replay(this: void): void;
}

// A target (often document.body) can contain children of several portals.
// Only a direct child identifies which logical branch an event came from.
const portalChildren = new WeakMap<EventTarget, PortalChild>();
const eventSlots = new WeakMap<Element, EventSlot[]>();
const noSlots: readonly EventSlot[] = [];
const containerRecords = new WeakMap<Container, ContainerRecord>();

const wordSet = (words: string): Set<string> => new Set(words.split(" "));

export const discreteEvents = wordSet(
  "beforeinput beforetoggle cancel close blur change click contextmenu dblclick focus focusin focusout input keydown keyup mousedown mouseup pointercancel pointerdown pointerup reset submit toggle touchcancel touchend touchstart",
);
export const continuousEvents = wordSet(
  "drag dragover mousemove pointermove scroll touchmove wheel",
);
// Non-bubbling events attach directly to their element with native
// semantics: a delegated bubble-phase root listener would never fire for
// them in a real browser. focus/blur included — the platform's bubbling
// variants are focusin/focusout, which delegate like any bubbling event, so
// Fig does not emulate bubbling focus the way React does.
const nonDelegatedEvents = wordSet(
  "abort beforetoggle blur cancel canplay canplaythrough close durationchange emptied encrypted ended error focus invalid load loadeddata loadedmetadata loadstart mouseenter mouseleave pause play playing pointerenter pointerleave progress ratechange resize scroll scrollend seeked seeking stalled suspend timeupdate toggle volumechange waiting",
);
let flushDiscreteUpdates: () => void = () => {};
let batch: Batch = (callback) => callback();
let eventHydration: EventHydrationHooks | null = null;

export function setEventBatching(nextBatch: Batch, flush: () => void): void {
  flushDiscreteUpdates = flush;
  batch = nextBatch;
}

// Let the rest of the delegated handlers observe the native edit. Commit
// accepted edits before restoring, so a matching value never moves the caret.
// A newer event or a removed slot (no listener) cancels the restoration.
function scheduleRestore(
  slot: EventSlot,
  element: Element,
  restore: RestoreDescriptor["restore"],
): void {
  const id = ++slot.restores;
  const pending = () => slot.restores === id && slot.listener !== null;
  queueMicrotask(() => {
    if (!pending()) return;
    flushDiscreteUpdates();
    if (pending()) restore(element);
  });
}

export function installEventHydration(hooks: EventHydrationHooks): void {
  eventHydration = hooks;
}

export function scheduleHydrationReplay(): void {
  if (eventHydration !== null) queueMicrotask(eventHydration.replay);
}

export function registerRoot(container: Container, run: RootRun): void {
  containerRecords.set(container, {
    listeners: new Set(),
    targets: new Map([[container, 1]]),
    run,
  });
}

export function unregisterRoot(container: Container): void {
  const record = containerRecords.get(container);
  if (record === undefined) return;

  eventHydration?.clear(container);

  // Slot teardown normally empties this set before unmount finishes; sweep
  // whatever remains so no delegated listener outlives the root.
  for (const target of record.targets.keys()) {
    for (const listener of record.listeners) unlisten(target, listener);
  }

  containerRecords.delete(container);
}

export function updateEvents(
  element: Element,
  descriptors: readonly EventDescriptor[],
  root?: Container | null,
): void {
  if (descriptors.length === 0) {
    detachElementEvents(element);
    return;
  }

  const previous = eventSlots.get(element) ?? noSlots;
  // Its exact size: an array that grows reserves room for many more.
  // oxlint-disable-next-line unicorn/no-new-array
  const next = new Array<EventSlot>(descriptors.length);
  let kept = 0;

  for (let index = 0; index < next.length; index += 1) {
    const descriptor = descriptors[index];
    // They rarely move.
    let slot: EventSlot | undefined = previous[index];
    if (slot?.descriptor.slot !== descriptor.slot)
      slot = previous.find((old) => old.descriptor.slot === descriptor.slot);
    if (slot !== undefined && !sameListener(slot.descriptor, descriptor)) {
      removeEventSlot(element, slot);
      slot = undefined;
    }
    if (slot === undefined) {
      if (root === undefined) root = rootFor(element);
      slot = {
        descriptor,
        controller: null,
        restores: 0,
        listener: null,
        root: null,
      };
      attachEventSlot(element, root, slot);
    } else {
      slot.descriptor = descriptor;
      if (slot === previous[index]) kept += 1;
    }
    next[index] = slot;
  }

  if (kept === previous.length && kept === next.length) return;
  for (const slot of previous)
    if (!next.includes(slot)) removeEventSlot(element, slot);
  eventSlots.set(element, next);
}

function sameListener(a: ListenerKind, b: ListenerKind): boolean {
  return (
    a.type === b.type && a.capture === b.capture && a.passive === b.passive
  );
}

export function attachElementEvents(
  element: Element,
  root?: Container | null,
): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  if (root === undefined) root = rootFor(element);

  for (const slot of slots) attachEventSlot(element, root, slot);
}

export function detachElementEvents(element: Element): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  for (const slot of slots) removeEventSlot(element, slot);
  eventSlots.delete(element);
}

export function rootFor(node: Element): Container | null {
  for (let current: Node | null = node; current; current = parentOf(current)) {
    if (current !== node && containerRecords.has(current as Container))
      return current as Container;
    const portal = portalChildren.get(current);
    if (portal) return portal.root;
  }
  return null;
}

export function registerPortalChild(
  target: Container,
  child: Node,
  portal: { root: Container; logicalParent: Container },
): void {
  // Moving an existing child within its portal retains the same ownership.
  if (portalChildren.has(child)) return;
  portalChildren.set(child, { ...portal, target });
  const record = containerRecords.get(portal.root)!;
  const count = record.targets.get(target) ?? 0;
  record.targets.set(target, count + 1);
  if (count === 0)
    for (const listener of record.listeners) listen(target, listener);
}

export function removePortalChild(child: Node): void {
  const portal = portalChildren.get(child);
  if (!portal) return;
  portalChildren.delete(child);
  const { root, target } = portal;
  const record = containerRecords.get(root)!;
  const count = record.targets.get(target)!;
  if (count > 1) record.targets.set(target, count - 1);
  else {
    record.targets.delete(target);
    for (const listener of record.listeners) unlisten(target, listener);
  }
}

function removeEventSlot(element: Element, slot: EventSlot): void {
  detachEventSlot(element, slot);
  abortEventSlot(slot);
}

function dispatchRootEvent(
  root: Container,
  { capture, passive }: ListenerKind,
  event: Event,
): void {
  const listenerTarget = event.currentTarget as Container;
  // A portal target can contain the root or sit inside it. Only the first
  // boundary for this root dispatches the event.
  if (listenerTargetFor(event.target, root) !== listenerTarget) return;
  if (eventHydration?.guard(root, event) === "blocked") return;

  const entries = extractDispatches(
    root,
    listenerTarget,
    capture,
    passive,
    event,
  );
  if (entries.length === 0) return;

  withPropagationState(event, false, (state) =>
    invokeDispatches(root, entries, event, state),
  );
}

// Replays a queued event after selective hydration: the spent native event
// no longer propagates, so one synthetic dispatch stands in for both phases
// (`passive: null` matches every slot — no live root listener partitions
// them here). The bubble phase extracts after capture handlers ran,
// mirroring live DOM listener semantics; one propagation state spans both
// phases, ignoring the spent event's stale cancelBubble.
export function dispatchReplayedRootEvent(
  root: Container,
  listenerTarget: Container,
  event: Event,
): void {
  withPropagationState(event, true, (state) => {
    for (const capture of [true, false]) {
      invokeDispatches(
        root,
        extractDispatches(root, listenerTarget, capture, null, event),
        event,
        state,
      );
      if (state.immediateStopped || state.stopped) return;
    }
  });
}

function extractDispatches(
  root: Container,
  listenerTarget: Container,
  capture: boolean,
  passive: boolean | null,
  event: Event,
): DispatchEntry[] {
  const path = eventPath(root, listenerTarget, event);
  const entries: DispatchEntry[] = [];
  const step = capture ? -1 : 1;

  for (
    let index = capture ? path.length - 1 : 0;
    index >= 0 && index < path.length;
    index += step
  ) {
    const element = path[index];
    for (const slot of eventSlots.get(element) ?? noSlots) {
      const { descriptor } = slot;
      if (
        slot.root === root &&
        descriptor.type === event.type &&
        descriptor.capture === capture &&
        (passive === null || descriptor.passive === passive)
      )
        entries.push({ descriptor, element, slot });
    }
  }

  return entries;
}

function invokeDispatches(
  root: Container,
  entries: DispatchEntry[],
  event: Event,
  state: PropagationState,
): void {
  let currentElement: Element | null = null;

  for (const entry of entries) {
    if (state.immediateStopped) return;

    // stopPropagation lets remaining handlers on the same element run and
    // skips every later element.
    if (entry.element !== currentElement) {
      if (currentElement !== null && state.stopped) return;
      currentElement = entry.element;
    }

    try {
      dispatchEventSlot(
        entry.slot,
        entry.element,
        entry.descriptor,
        root,
        event,
      );
    } catch (error) {
      // A delegated callback is a native listener: reporting its error must
      // not stop other listeners or turn event replay into a render failure.
      if (typeof reportError === "function") reportError(error);
      else
        setTimeout(() => {
          throw error;
        });
    }
  }
}

function dispatchEventSlot(
  slot: EventSlot,
  element: Element,
  { callback, restore, type }: EventDescriptor,
  root: Container | null,
  event: Event,
): void {
  // Restoration is internal: it needs no signal, batch, or event priority.
  if (callback === undefined) {
    scheduleRestore(slot, element, restore);
    return;
  }

  abortEventSlot(slot);
  slot.controller = new AbortController();
  const signal = slot.controller.signal;

  try {
    batch(() => {
      const invoke = () =>
        runWithEventPriority(eventPriority(type), () => {
          if (event.currentTarget === element) {
            callback(event, signal);
          } else {
            withCurrentTarget(event, element, (currentEvent) =>
              callback(currentEvent, signal),
            );
          }
        });
      const run = root === null ? null : containerRecords.get(root)?.run;
      if (run) run(invoke);
      else invoke();
    });
  } finally {
    // A slot detached mid-dispatch still ran — it was subscribed when the
    // event fired — but its signal must end aborted per the abort-on-removal
    // contract, even if the handler threw.
    if (slot.listener === null) abortEventSlot(slot);
  }
}

function abortEventSlot(slot: EventSlot): void {
  if (slot.controller !== null) abort(slot.controller);
  slot.controller = null;
}

function attachEventSlot(
  element: Element,
  root: Container | null,
  slot: EventSlot,
): void {
  const { type, capture, passive } = slot.descriptor;

  if (nonDelegatedEvents.has(type)) {
    // The root scopes dispatch (root.data.run and friends), same as the
    // delegated path. The first attach can run before insertion, when the
    // element's root lookup still resolves null, so a re-attach on the same
    // element refreshes the root without re-adding the DOM listener.
    slot.root = root ?? slot.root;
    if (slot.listener !== null) return;
    slot.listener = (event) =>
      dispatchEventSlot(slot, element, slot.descriptor, slot.root, event);
    element.addEventListener(type, slot.listener, { capture, passive });
    return;
  }

  if (root === null || slot.root === root) return;
  detachEventSlot(element, slot);
  slot.root = root;

  const { listeners, targets } = containerRecords.get(root)!;
  let entry: RootListener | undefined;
  for (const listener of listeners) {
    if (!sameListener(slot.descriptor, listener)) continue;
    entry = listener;
    break;
  }
  if (entry === undefined) {
    entry = {
      capture,
      count: 0,
      listener: (event) => dispatchRootEvent(root, entry!, event),
      passive,
      release() {
        listeners.delete(entry!);
        for (const target of targets.keys()) unlisten(target, entry!);
      },
      type,
    };
    listeners.add(entry);
    for (const target of targets.keys()) listen(target, entry);
  }
  entry.count++;
  slot.listener = entry;
}

function detachEventSlot(element: Element, slot: EventSlot): void {
  const { listener } = slot;
  slot.listener = slot.root = null;
  if (typeof listener === "function")
    element.removeEventListener(
      slot.descriptor.type,
      listener,
      slot.descriptor.capture,
    );
  else if (listener !== null && --listener.count === 0) listener.release();
}

function listen(target: Container, entry: RootListener): void {
  target.addEventListener(entry.type, entry.listener, entry);
}

function unlisten(target: Container, entry: RootListener): void {
  target.removeEventListener(entry.type, entry.listener, entry);
}

function eventPath(
  root: Container,
  listenerTarget: Container,
  event: Event,
): Element[] {
  const composed = event.composedPath?.() ?? [];
  const index = composed.indexOf(listenerTarget);
  // A spent event being replayed no longer has a composed path.
  const path = composed.slice(0, Math.max(index, 0));
  if (index === -1) {
    for (
      let current = event.target;
      current && current !== listenerTarget;
      current = parentOf(current)
    )
      path.push(current);
  }

  // Jump from each portal child directly to its logical parent, skipping
  // the physical target even when another portal shares it.
  const portal = portalChildren.get(path[path.length - 1]);
  let cursor: Node | null = portal?.root === root ? portal.logicalParent : null;
  while (cursor !== null && cursor !== root) {
    path.push(cursor);
    cursor = portalChildren.get(cursor)?.logicalParent ?? parentOf(cursor);
  }
  return path.filter(isElementNode);
}

export function listenerTargetFor(
  node: EventTarget | null,
  root: Container,
): Container | null {
  for (let current = node; current !== null; current = parentOf(current)) {
    if (current === root) return root;
    const portal = portalChildren.get(current);
    if (portal?.root === root) return portal.target;
  }
  return null;
}

export function eventPriority(type: string): EventPriority {
  if (discreteEvents.has(type)) return "discrete";
  if (continuousEvents.has(type)) return "continuous";
  return "default";
}
