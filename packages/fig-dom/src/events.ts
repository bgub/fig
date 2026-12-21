import {
  type EventPriority,
  type HydrationTargetResult,
  runWithEventPriority,
} from "@bgub/fig-reconciler";
import {
  type EventCallback,
  type NativeEventDescriptor,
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

interface EventSlot {
  attachment: EventAttachment | null;
  capture: boolean;
  callback: EventCallback;
  controller: AbortController | null;
  passive: boolean;
  type: string;
}

type EventAttachment =
  | {
      element: Element;
      listener: EventListener;
      root: Container | null;
    }
  | { root: Container };

// Snapshot of one handler invocation, extracted before any handler runs: a
// re-entrant commit inside a handler may detach slots or swap callbacks
// mid-dispatch, and listeners subscribed when the event fired must still
// run exactly once with the fields they had at extraction.
interface DispatchEntry {
  callback: EventCallback;
  element: Element;
  slot: EventSlot;
}

// type/capture/passive are stored rather than re-parsed from the listener
// key: event types may themselves contain the key separator (":").
interface RootListener {
  capture: boolean;
  count: number;
  listener: EventListener;
  passive: boolean;
  type: string;
}

interface PortalChild {
  logicalParent: Container;
  root: Container;
  target: Container;
}

interface ContainerRecord {
  listeners: Map<string, RootListener>;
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
const eventSlots = new WeakMap<Element, Map<string, EventSlot>>();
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
export function afterDiscreteEvent(
  signal: AbortSignal,
  restore: () => void,
): void {
  queueMicrotask(() => {
    if (signal.aborted) return;
    flushDiscreteUpdates();
    if (!signal.aborted) restore();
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
    listeners: new Map(),
    targets: new Map([[container, 1]]),
    run,
  });
}

export function unregisterRoot(container: Container): void {
  const record = containerRecords.get(container);
  if (record === undefined) return;

  eventHydration?.clear(container);

  // Slot teardown normally empties this map before unmount finishes; sweep
  // whatever remains so no delegated listener outlives the root.
  for (const target of record.targets.keys()) {
    for (const listener of record.listeners.values())
      unlisten(target, listener);
  }

  containerRecords.delete(container);
}

export function updateEvents(
  element: Element,
  descriptors: readonly NativeEventDescriptor[],
): void {
  const previous = eventSlots.get(element);
  if (previous === undefined && descriptors.length === 0) return;

  if (descriptors.length === 0) {
    detachElementEvents(element);
    return;
  }

  const next = new Map<string, EventSlot>();
  let root: Container | null | undefined;

  for (const descriptor of descriptors) {
    const capture = descriptor.options?.capture === true;
    const passive = descriptor.options?.passive === true;
    let slot = previous?.get(descriptor.slot);
    previous?.delete(descriptor.slot);

    if (
      slot === undefined ||
      slot.type !== descriptor.type ||
      slot.capture !== capture ||
      slot.passive !== passive
    ) {
      if (root === undefined) root = rootFor(element);
      if (slot !== undefined) removeEventSlot(slot);
      slot = {
        attachment: null,
        capture,
        callback: descriptor.callback,
        controller: null,
        passive,
        type: descriptor.type,
      };
      attachEventSlot(element, root, slot);
    } else {
      slot.callback = descriptor.callback;
    }
    next.set(descriptor.slot, slot);
  }

  if (previous !== undefined) {
    for (const slot of previous.values()) removeEventSlot(slot);
  }
  eventSlots.set(element, next);
}

export function attachElementEvents(element: Element): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  const root = rootFor(element);

  for (const slot of slots.values()) {
    attachEventSlot(element, root, slot);
  }
}

export function detachElementEvents(element: Element): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  for (const slot of slots.values()) removeEventSlot(slot);
  eventSlots.delete(element);
}

function rootFor(node: Element): Container | null {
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
    for (const listener of record.listeners.values()) listen(target, listener);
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
    for (const listener of record.listeners.values())
      unlisten(target, listener);
  }
}

function removeEventSlot(slot: EventSlot): void {
  detachEventSlot(slot);
  abortEventSlot(slot);
}

function dispatchRootEvent(
  root: Container,
  capture: boolean,
  passive: boolean,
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
// them by key here). The bubble phase extracts after capture handlers ran,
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
  const type = event.type;

  for (
    let index = capture ? path.length - 1 : 0;
    index >= 0 && index < path.length;
    index += step
  ) {
    const element = path[index];
    const slots = eventSlots.get(element);
    if (slots === undefined) continue;

    for (const slot of slots.values()) {
      if (
        slot.attachment?.root !== root ||
        slot.type !== type ||
        slot.capture !== capture ||
        (passive !== null && slot.passive !== passive)
      ) {
        continue;
      }

      entries.push({ callback: slot.callback, element, slot });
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
      dispatchEventSlot(entry.slot, entry.element, entry.callback, root, event);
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
  callback: EventCallback,
  root: Container | null,
  event: Event,
): void {
  abortEventSlot(slot);
  slot.controller = new AbortController();
  const signal = slot.controller.signal;

  try {
    batch(() => {
      const invoke = () =>
        runWithEventPriority(eventPriority(slot.type), () => {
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
    if (slot.attachment === null) abortEventSlot(slot);
  }
}

function abortEventSlot(slot: EventSlot): void {
  slot.controller?.abort();
  slot.controller = null;
}

function attachEventSlot(
  element: Element,
  root: Container | null,
  slot: EventSlot,
): void {
  if (nonDelegatedEvents.has(slot.type)) {
    attachDirectEventSlot(element, root, slot);
  } else {
    attachDelegatedEventSlot(root, slot);
  }
}

function attachDirectEventSlot(
  element: Element,
  root: Container | null,
  slot: EventSlot,
): void {
  // The root scopes dispatch (root.data.run and friends), same as the
  // delegated path. The first attach can run before insertion, when the
  // element's root lookup still resolves null, so a re-attach on the same
  // element refreshes the root without re-adding the DOM listener.
  const attachment = slot.attachment;
  if (attachment !== null) {
    if (root !== null) attachment.root = root;
    return;
  }

  const listener: EventListener = (event) => {
    dispatchEventSlot(
      slot,
      element,
      slot.callback,
      slot.attachment?.root ?? null,
      event,
    );
  };
  slot.attachment = { element, listener, root };
  element.addEventListener(slot.type, listener, {
    capture: slot.capture,
    passive: slot.passive,
  });
}

function listenerKey(slot: EventSlot): string {
  return `${slot.type}:${slot.capture}:${slot.passive}`;
}

function listen(target: Container, entry: RootListener): void {
  target.addEventListener(entry.type, entry.listener, {
    capture: entry.capture,
    passive: entry.passive,
  });
}

function unlisten(target: Container, entry: RootListener): void {
  target.removeEventListener(entry.type, entry.listener, entry.capture);
}

function attachDelegatedEventSlot(
  root: Container | null,
  slot: EventSlot,
): void {
  if (root === null || slot.attachment?.root === root) return;
  detachEventSlot(slot);
  slot.attachment = { root };

  const record = containerRecords.get(root)!;
  const { type, capture, passive } = slot;
  const key = listenerKey(slot);
  let entry = record.listeners.get(key);
  if (entry === undefined) {
    entry = {
      capture,
      count: 0,
      listener: (event) => dispatchRootEvent(root, capture, passive, event),
      passive,
      type,
    };
    record.listeners.set(key, entry);
    for (const target of record.targets.keys()) listen(target, entry);
  }
  entry.count++;
}

function releaseRootListener(root: Container, key: string): void {
  const record = containerRecords.get(root);
  const entry = record?.listeners.get(key);
  if (!record || !entry || --entry.count > 0) return;
  record.listeners.delete(key);
  for (const target of record.targets.keys()) unlisten(target, entry);
}

function detachEventSlot(slot: EventSlot): void {
  const attachment = slot.attachment;
  if (attachment === null) return;
  slot.attachment = null;

  if ("element" in attachment) {
    attachment.element.removeEventListener(
      slot.type,
      attachment.listener,
      slot.capture,
    );
  } else {
    releaseRootListener(attachment.root, listenerKey(slot));
  }
}

function eventPath(
  root: Container,
  listenerTarget: Container,
  event: Event,
): Element[] {
  const path: Element[] = [];
  const composedPath = event.composedPath?.();
  const index = composedPath?.indexOf(listenerTarget) ?? -1;
  let child: EventTarget | null | undefined;

  if (index !== -1) {
    for (let i = 0; i < index; i += 1) {
      const node = composedPath![i];
      if (isElementNode(node)) path.push(node);
    }
    child = composedPath![index - 1];
  } else {
    for (
      let current = event.target;
      current && current !== listenerTarget;
      current = parentOf(current)
    ) {
      child = current;
      if (isElementNode(current)) path.push(current);
    }
  }

  appendLogicalPortalPath(path, root, child);
  return path;
}

function appendLogicalPortalPath(
  path: Element[],
  root: Container,
  child: EventTarget | null | undefined,
): void {
  const portal = child && portalChildren.get(child);
  if (portal?.root !== root) return;

  // Jump from each portal child directly to its logical parent, skipping
  // the physical target even when another portal shares it.
  let cursor: Node | null = portal.logicalParent;
  while (cursor !== null && cursor !== root) {
    if (isElementNode(cursor)) path.push(cursor);
    cursor = portalChildren.get(cursor)?.logicalParent ?? parentOf(cursor);
  }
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
