import {
  EARLY_EVENT_HANDLER_PROPERTY,
  EARLY_EVENT_QUEUE_PROPERTY,
  REPLAYABLE_EVENT_TYPES,
} from "@bgub/fig/internal";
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
  slot: string;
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
  root: Container | null;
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

interface QueuedReplayableEvent {
  event: Event;
  // The logical dispatch origin (a portal target or the root), captured
  // while the target is still attached so replays keep portal bubbling.
  listenerTarget: Container | null;
  root: Container;
  type: string;
}

interface PortalChild {
  logicalParent: Container;
  root: Container;
  target: Container;
}

interface RootOptions {
  hydrate?: HydrationCallback;
  run: RootRun;
}

interface ContainerRecord {
  hydrate: HydrationCallback | null;
  hydrationListeners: Array<readonly [string, EventListener]> | null;
  listeners: Map<string, RootListener>;
  // Each root delegates once per physical target, shared by all portal
  // children there. The root itself holds one permanent reference.
  targets: Map<Container, number>;
  run: RootRun;
}

// A target (often document.body) can contain children of several portals.
// Only a direct child identifies which logical branch an event came from.
const portalChildren = new WeakMap<EventTarget, PortalChild>();
const eventSlots = new WeakMap<Element, EventSlot[]>();
const containerRecords = new WeakMap<Container, ContainerRecord>();
// Keyed per (event, root): each root resolves selective hydration against
// its own tree, so an outer root's "none" must not shadow a nested root's
// "blocked". The inner WeakMap avoids retaining other roots' containers
// while a queued replayable event keeps the native event alive.
const eventHydrationResults = new WeakMap<
  Event,
  WeakMap<Container, HydrationTargetResult>
>();
const queuedReplayableEvents: QueuedReplayableEvent[] = [];
// Shared with the server's inline early-event-capture script: both sides
// must agree on which events queue for replay.
const replayableEvents = new Set<string>(REPLAYABLE_EVENT_TYPES);
const discreteEvents = new Set([
  "beforeinput",
  "beforetoggle",
  "cancel",
  "close",
  "blur",
  "change",
  "click",
  "contextmenu",
  "dblclick",
  "focus",
  "focusin",
  "focusout",
  "input",
  "keydown",
  "keyup",
  "mousedown",
  "mouseup",
  "pointercancel",
  "pointerdown",
  "pointerup",
  "reset",
  "submit",
  "toggle",
  "touchcancel",
  "touchend",
  "touchstart",
]);
const continuousEvents = new Set([
  "drag",
  "dragover",
  "mousemove",
  "pointermove",
  "scroll",
  "touchmove",
  "wheel",
]);
const hydrationEvents = new Set([
  ...discreteEvents,
  ...continuousEvents,
  "mouseenter",
  "mouseleave",
]);
// Non-bubbling events attach directly to their element with native
// semantics: a delegated bubble-phase root listener would never fire for
// them in a real browser. focus/blur included — the platform's bubbling
// variants are focusin/focusout, which delegate like any bubbling event, so
// Fig does not emulate bubbling focus the way React does.
const nonDelegatedEvents = new Set([
  "abort",
  "beforetoggle",
  "blur",
  "cancel",
  "canplay",
  "canplaythrough",
  "close",
  "durationchange",
  "emptied",
  "encrypted",
  "ended",
  "error",
  "focus",
  "invalid",
  "load",
  "loadeddata",
  "loadedmetadata",
  "loadstart",
  "mouseenter",
  "mouseleave",
  "pause",
  "play",
  "playing",
  "pointerenter",
  "pointerleave",
  "progress",
  "ratechange",
  "resize",
  "scroll",
  "scrollend",
  "seeked",
  "seeking",
  "stalled",
  "suspend",
  "timeupdate",
  "toggle",
  "volumechange",
  "waiting",
]);
let batch: Batch = (callback) => callback();

type HydrationCallback = (
  target: EventTarget | null,
  priority: EventPriority,
) => HydrationTargetResult;

export function setEventBatching(nextBatch: Batch): void {
  batch = nextBatch;
}

export function registerRoot(container: Container, options: RootOptions): void {
  const record: ContainerRecord = {
    hydrate: null,
    hydrationListeners: null,
    listeners: new Map(),
    targets: new Map([[container, 1]]),
    run: options.run,
  };
  containerRecords.set(container, record);
  if (options.hydrate === undefined) return;

  record.hydrate = options.hydrate;
  ensureHydrationListeners(container, record);
  adoptEarlyEvents(container);
}

type EarlyEventCarrier = Document & {
  [EARLY_EVENT_QUEUE_PROPERTY]?: Event[];
  [EARLY_EVENT_HANDLER_PROPERTY]?: EventListener;
};

// Events left over after each root claimed its own, kept per document so
// later-hydrating roots (multiple containers on one page) still find theirs.
const unclaimedEarlyEvents = new WeakMap<Document, Event[]>();

// The server's inline capture script queues replayable events that fired
// before this bundle executed. Adopt them into the standard replay queue:
// a discrete replay forces synchronous hydration of its target, so a
// pre-bundle click on server-rendered content is honored as soon as the
// drain microtask runs instead of being lost.
function adoptEarlyEvents(root: Container): void {
  const carrier = (root.ownerDocument ?? root) as EarlyEventCarrier;
  let unclaimed = unclaimedEarlyEvents.get(carrier);

  if (unclaimed === undefined) {
    const queue = carrier[EARLY_EVENT_QUEUE_PROPERTY];
    if (!Array.isArray(queue)) return;

    const handler = carrier[EARLY_EVENT_HANDLER_PROPERTY];
    if (
      typeof handler === "function" &&
      typeof carrier.removeEventListener === "function"
    ) {
      for (const type of REPLAYABLE_EVENT_TYPES) {
        carrier.removeEventListener(type, handler, true);
      }
    }
    delete carrier[EARLY_EVENT_QUEUE_PROPERTY];
    delete carrier[EARLY_EVENT_HANDLER_PROPERTY];

    unclaimed = queue;
    unclaimedEarlyEvents.set(carrier, unclaimed);
  }

  let claimed = false;
  for (let index = 0; index < unclaimed.length;) {
    const event = unclaimed[index];
    if (
      replayableEvents.has(event.type) &&
      targetWithinRoot(root, event.target)
    ) {
      unclaimed.splice(index, 1);
      queueReplayableEvent(root, event.type, event);
      claimed = true;
      continue;
    }
    index += 1;
  }

  if (claimed) queueMicrotask(replayQueuedEvents);
}

export function unregisterRoot(container: Container): void {
  const record = containerRecords.get(container);
  if (record === undefined) return;

  clearHydrationListeners(container, record);
  record.hydrate = null;

  // Slot teardown normally empties this map before unmount finishes; sweep
  // whatever remains so no delegated listener outlives the root.
  for (const target of record.targets.keys()) {
    for (const listener of record.listeners.values())
      unlisten(target, listener);
  }

  containerRecords.delete(container);

  for (let index = queuedReplayableEvents.length - 1; index >= 0; index -= 1) {
    if (queuedReplayableEvents[index].root === container) {
      queuedReplayableEvents.splice(index, 1);
    }
  }
}

export function enableRootHydration(container: Container): void {
  const record = containerRecords.get(container);
  if (record === undefined || record.hydrate === null) return;
  ensureHydrationListeners(container, record);
}

export function disableRootHydration(container: Container): void {
  const record = containerRecords.get(container);
  if (record !== undefined) clearHydrationListeners(container, record);
}

function clearHydrationListeners(
  container: Container,
  record: ContainerRecord,
): void {
  if (record.hydrationListeners === null) return;
  for (const [type, listener] of record.hydrationListeners) {
    container.removeEventListener(type, listener, true);
  }
  record.hydrationListeners = null;
}

export function updateEvents(
  element: Element,
  descriptors: readonly NativeEventDescriptor[],
): void {
  const previousSlots = eventSlots.get(element) ?? [];
  if (previousSlots.length === 0 && descriptors.length === 0) return;
  const previousBySlot = new Map<string, EventSlot>();
  for (const slot of previousSlots) previousBySlot.set(slot.slot, slot);
  const nextSlots: EventSlot[] = [];
  let root: Container | null | undefined;

  for (const descriptor of descriptors) {
    const capture = descriptor.options?.capture === true;
    const passive = descriptor.options?.passive === true;
    let slot = previousBySlot.get(descriptor.slot);
    previousBySlot.delete(descriptor.slot);

    if (
      slot === undefined ||
      slot.type !== descriptor.type ||
      slot.capture !== capture ||
      slot.passive !== passive
    ) {
      if (root === undefined) root = rootFor(element);
      if (slot !== undefined) removeEventSlot(slot);
      slot = addEventSlot(element, root, descriptor, capture, passive);
    } else if (slot.callback !== descriptor.callback) {
      slot.callback = descriptor.callback;
    }
    nextSlots.push(slot);
  }

  for (const slot of previousBySlot.values()) removeEventSlot(slot);
  if (nextSlots.length === 0) eventSlots.delete(element);
  else eventSlots.set(element, nextSlots);
}

export function attachElementEvents(element: Element): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  const root = rootFor(element);

  for (const slot of slots) {
    attachEventSlot(element, root, slot);
  }
}

export function detachElementEvents(element: Element): void {
  const slots = eventSlots.get(element);
  if (slots === undefined) return;
  for (const slot of slots) removeEventSlot(slot);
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

export function replayQueuedEvents(): void {
  // Replays preserve the user's input order per root: a still-blocked entry
  // stalls later entries of ITS root only, so an independent root's
  // never-completing boundary cannot head-of-line block everyone else.
  const stalledRoots = new Set<Container>();

  for (let index = 0; index < queuedReplayableEvents.length;) {
    const queued = queuedReplayableEvents[index];

    // Liveness is checked against the logical dispatch origin: a portal
    // target lives outside the root container's DOM.
    const anchor = queued.listenerTarget ?? queued.root;
    if (!targetWithinRoot(anchor, queued.event.target)) {
      queuedReplayableEvents.splice(index, 1);
      continue;
    }

    // Attempt hydration even for stalled roots so later boundaries make
    // progress; only dispatch is withheld to keep ordering.
    if (hydrateQueuedEvent(queued) === "blocked") {
      stalledRoots.add(queued.root);
      index += 1;
      continue;
    }

    if (stalledRoots.has(queued.root)) {
      index += 1;
      continue;
    }

    queuedReplayableEvents.splice(index, 1);
    dispatchReplayedEvent(queued);
  }
}

function addEventSlot(
  element: Element,
  root: Container | null,
  descriptor: NativeEventDescriptor,
  capture: boolean,
  passive: boolean,
): EventSlot {
  const slot: EventSlot = {
    attachment: null,
    capture,
    callback: descriptor.callback,
    controller: null,
    passive,
    slot: descriptor.slot,
    type: descriptor.type,
  };
  attachEventSlot(element, root, slot);
  return slot;
}

function removeEventSlot(slot: EventSlot): void {
  detachEventSlot(slot);
  abortEventSlot(slot);
}

function dispatchRootEvent(
  root: Container,
  listenerTarget: Container,
  type: string,
  capture: boolean,
  passive: boolean,
  event: Event,
): void {
  // A portal target can contain the root or sit inside it. Only the first
  // boundary for this root dispatches the event.
  if (listenerTargetFor(event.target, root) !== listenerTarget) return;
  if (hydrateForEvent(root, type, event) === "blocked") return;

  const entries = extractDispatches(
    root,
    listenerTarget,
    type,
    capture,
    passive,
    event,
  );
  if (entries.length === 0) return;

  withPropagationState(event, false, (state) =>
    invokeDispatches(entries, event, state),
  );
}

function ensureHydrationListeners(
  root: Container,
  record: ContainerRecord,
): void {
  if (record.hydrationListeners !== null) return;
  record.hydrationListeners = [];

  for (const type of hydrationEvents) {
    const listener = (event: Event) => hydrateForEvent(root, type, event);
    record.hydrationListeners.push([type, listener]);
    root.addEventListener(type, listener, {
      capture: true,
      passive: passiveHydrationEvent(type),
    });
  }
}

function activeHydrationCallback(root: Container): HydrationCallback | null {
  const record = containerRecords.get(root);
  return record !== undefined && record.hydrationListeners !== null
    ? record.hydrate
    : null;
}

function hydrateForEvent(
  root: Container,
  type: string,
  event: Event,
): HydrationTargetResult {
  const hydrate = activeHydrationCallback(root);
  if (hydrate === null) return "none";

  let results = eventHydrationResults.get(event);
  const previousResult = results?.get(root);
  if (previousResult !== undefined) return previousResult;

  const priority = eventPriority(type);
  const result = runWithEventPriority(priority, () =>
    hydrate(event.target, priority),
  );
  if (results === undefined) {
    results = new WeakMap();
    eventHydrationResults.set(event, results);
  }
  results.set(root, result);

  // Queue only on the fresh computation: the capture hydration listener and
  // the delegated dispatch guard both land here for the same (event, root).
  if (result === "blocked" && replayableEvents.has(type)) {
    queueReplayableEvent(root, type, event);
  }

  return result;
}

function queueReplayableEvent(
  root: Container,
  type: string,
  event: Event,
): void {
  queuedReplayableEvents.push({
    event,
    listenerTarget: listenerTargetFor(event.target, root),
    root,
    type,
  });
}

function hydrateQueuedEvent(
  queued: QueuedReplayableEvent,
): HydrationTargetResult {
  const hydrate = activeHydrationCallback(queued.root);
  if (hydrate === null) return "none";

  const priority = eventPriority(queued.type);
  return runWithEventPriority(priority, () =>
    hydrate(queued.event.target, priority),
  );
}

// Replays a queued event after selective hydration: the spent native event
// no longer propagates, so one synthetic dispatch stands in for both phases
// (`passive: null` matches every slot — no live root listener partitions
// them by key here). The bubble phase extracts after capture handlers ran,
// mirroring live DOM listener semantics; one propagation state spans both
// phases, ignoring the spent event's stale cancelBubble.
function dispatchReplayedEvent(queued: QueuedReplayableEvent): void {
  const { event, root, type } = queued;
  const listenerTarget = queued.listenerTarget ?? queued.root;

  withPropagationState(event, true, (state) => {
    invokeDispatches(
      extractDispatches(root, listenerTarget, type, true, null, event),
      event,
      state,
    );

    if (state.immediateStopped || state.stopped) return;

    invokeDispatches(
      extractDispatches(root, listenerTarget, type, false, null, event),
      event,
      state,
    );
  });
}

function extractDispatches(
  root: Container,
  listenerTarget: Container,
  type: string,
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
    const slots = eventSlots.get(element);
    if (slots === undefined) continue;

    for (const slot of slots) {
      if (
        slot.attachment?.root !== root ||
        slot.type !== type ||
        slot.capture !== capture ||
        (passive !== null && slot.passive !== passive)
      ) {
        continue;
      }

      entries.push({
        callback: slot.callback,
        element,
        root,
        slot,
      });
    }
  }

  return entries;
}

function invokeDispatches(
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
      dispatchEventSlot(entry, event);
    } catch (error) {
      // A delegated callback is a native listener: reporting its error must
      // not stop other listeners or turn event replay into a render failure.
      reportHandlerError(error);
    } finally {
      // A slot detached mid-dispatch still ran — it was subscribed when the
      // event fired — but its signal must end aborted per the abort-on-removal
      // contract, even if the handler threw.
      const slot = entry.slot;
      if (slot.attachment === null) {
        abortEventSlot(slot);
      }
    }
  }
}

function reportHandlerError(error: unknown): void {
  if (typeof reportError === "function") reportError(error);
  else
    setTimeout(() => {
      throw error;
    });
}

function dispatchEventSlot(entry: DispatchEntry, event: Event): void {
  const slot = entry.slot;
  abortEventSlot(slot);
  slot.controller = new AbortController();
  const signal = slot.controller.signal;

  batch(() => {
    runWithRootScope(entry.root, () =>
      runWithEventPriority(eventPriority(slot.type), () => {
        withCurrentTarget(event, entry.element, (currentEvent) => {
          entry.callback(currentEvent, signal);
        });
      }),
    );
  });
}

function runWithRootScope<T>(root: Container | null, callback: () => T): T {
  const run = root === null ? null : (containerRecords.get(root)?.run ?? null);
  return run === null ? callback() : run(callback);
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
    try {
      dispatchEventSlot(
        {
          callback: slot.callback,
          element,
          root: slot.attachment?.root ?? null,
          slot,
        },
        event,
      );
    } finally {
      if (slot.attachment === null) {
        abortEventSlot(slot);
      }
    }
  };
  slot.attachment = { element, listener, root };
  element.addEventListener(slot.type, listener, {
    capture: slot.capture,
    passive: slot.passive,
  });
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
  const key = `${type}:${capture}:${passive}`;
  let entry = record.listeners.get(key);
  if (entry === undefined) {
    entry = {
      capture,
      count: 0,
      listener: (event) =>
        dispatchRootEvent(
          root,
          event.currentTarget as Container,
          type,
          capture,
          passive,
          event,
        ),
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
    releaseRootListener(
      attachment.root,
      `${slot.type}:${slot.capture}:${slot.passive}`,
    );
  }
}

function eventPath(
  root: Container,
  listenerTarget: Container,
  event: Event,
): Element[] {
  const path: Element[] = [];
  const composedPath = event.composedPath?.();

  if (composedPath !== undefined) {
    const index = composedPath.indexOf(listenerTarget);
    if (index !== -1) {
      for (let pathIndex = 0; pathIndex < index; pathIndex += 1) {
        const node = composedPath[pathIndex];
        if (isElementNode(node)) path.push(node);
      }
      appendLogicalPortalPath(path, root, composedPath[index - 1]);
      return path;
    }
  }

  let child: EventTarget | null = null;
  for (
    let current = event.target;
    current && current !== listenerTarget;
    current = parentOf(current)
  ) {
    child = current;
    if (isElementNode(current)) path.push(current);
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

function targetWithinRoot(
  root: Container,
  target: EventTarget | null,
): boolean {
  for (let current: unknown = target; current !== null;) {
    if (current === root) return true;
    current = parentOf(current);
  }

  return false;
}

function listenerTargetFor(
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

function eventPriority(type: string): EventPriority {
  if (discreteEvents.has(type)) return "discrete";
  if (continuousEvents.has(type)) return "continuous";
  return "default";
}

function passiveHydrationEvent(type: string): boolean {
  // Hydration listeners never call preventDefault, so scroll-blocking touch
  // events can stay passive alongside the continuous set.
  return (
    continuousEvents.has(type) || type === "touchstart" || type === "touchend"
  );
}
