import type { Props } from "@bgub/fig";
import {
  ACTIVITY_TEMPLATE_ATTRIBUTE,
  EARLY_EVENT_HANDLER_PROPERTY,
  EARLY_EVENT_QUEUE_PROPERTY,
  escapeRawText,
  lowerCaseName,
  HYDRATION_SKIP_ATTRIBUTE,
  REPLAYABLE_EVENT_TYPES,
  TEXT_SEPARATOR_DATA,
} from "@bgub/fig/internal";
import {
  type EventPriority,
  type HydrationTargetResult,
  runWithEventPriority,
} from "@bgub/fig-reconciler";
import {
  type Container,
  continuousEvents,
  discreteEvents,
  dispatchReplayedRootEvent,
  eventPriority,
  installEventHydration,
  listenerTargetFor,
} from "./events.ts";
import { hydrateElement } from "./props.ts";
import {
  hostConfig,
  isDocumentContainer,
  isDocumentShellName,
  type TextLike,
} from "./renderer.ts";
import {
  enclosingSuspenseBoundaryStart,
  refreshSuspenseVisibility,
  removeNode,
  rangeContains,
  insertSuspenseBoundaryRange,
  removeSuspenseBoundaryRange,
  restoreServerDisplay,
  serverText,
  setDehydratedSuspenseVisibility,
  suspenseBoundaryFor,
} from "./suspense-markers.ts";
import {
  elementName,
  isElementNode,
  isEmptyPropValue,
  isHtmlElement,
} from "./tree.ts";

type HydrationNode = Element | TextLike | DocumentType;
type RetriableSuspenseMarker = TextLike & { __figRetry?: () => void };

type HydrationCallback = (
  target: EventTarget | null,
  priority: EventPriority,
) => HydrationTargetResult;

interface HydrationRecord {
  hydrate: HydrationCallback;
  listener: EventListener | null;
  // Kept per root: each resolves selective hydration against its own tree, so
  // an outer root's "none" must not shadow a nested root's "blocked".
  results: WeakMap<Event, HydrationTargetResult>;
}

interface QueuedReplayableEvent {
  event: Event;
  // The logical dispatch origin (a portal target or the root), captured
  // while the target is still attached so replays keep portal bubbling.
  listenerTarget: Container | null;
  root: Container;
}

type EarlyEventCarrier = Document & {
  [EARLY_EVENT_QUEUE_PROPERTY]?: Event[];
  [EARLY_EVENT_HANDLER_PROPERTY]?: EventListener;
};

const hydrationRecords = new WeakMap<Container, HydrationRecord>();
const queuedReplayableEvents: QueuedReplayableEvent[] = [];
// Events left over after each root claimed its own, kept per document so
// later-hydrating roots (multiple containers on one page) still find theirs.
const unclaimedEarlyEvents = new WeakMap<Document, Event[]>();

let attached = false;

export function attachHydration(): void {
  if (attached) return;
  attached = true;

  installEventHydration({
    clear: clearHydrationRoot,
    guard: hydrateForEvent,
    replay: replayQueuedEvents,
  });

  Object.assign(hostConfig, {
    getFirstHydratableChild: hydratableFirstChild,
    getNextHydratableSibling: (node: Element | TextLike) =>
      nextHydratableNode(node.nextSibling as HydrationNode | null),
    canHydrateInstance: (node: Element | TextLike, type: string) =>
      (node as Element).localName === type ||
      (isElementNode(node) && elementName(node) === lowerCaseName(type)),
    canHydrateTextInstance: (
      node: Element | TextLike,
      text: string,
      suppressHydrationWarning?: boolean,
    ) =>
      node.nodeType === 3 &&
      (suppressHydrationWarning === true || serverText(node) === text),
    canHydrateRawText: (
      instance: Element,
      text: string | null,
      suppressHydrationWarning?: boolean,
    ) => matchesRawText(instance, text, suppressHydrationWarning),
    // Password managers and other browser extensions can append their own roots
    // before hydration. Html, head, and body are document singletons, so retain
    // an unmatched tail instead of clearing the document and its stylesheets.
    canRetainHydrationTail: (instance: Element) =>
      isDocumentShellName(elementName(instance)),
    commitHydratedInstance: (element: Element, props: Props, type: string) => {
      restoreServerDisplay(element);
      hydrateElement(element, props, type);
    },
    setDehydratedSuspenseVisibility,
    getActivityBoundary: (node: Element | TextLike, owner: string | null) => {
      if (!isElementNode(node) || elementName(node) !== "template") return null;
      const named = node.getAttribute(ACTIVITY_TEMPLATE_ATTRIBUTE);
      if (named === null) return null;
      return named === "" || owner === null || named === owner ? node : null;
    },
    getFirstActivityHydratable: (boundary: Element) =>
      nextHydratableNode(
        activityTemplateContent(boundary).firstChild as HydrationNode | null,
      ),
    commitHydratedActivityBoundary: (boundary: Element) => {
      const parent = boundary.parentNode;
      if (parent === null) return;
      const content = activityTemplateContent(boundary);
      while (content.firstChild !== null) {
        parent.insertBefore(content.firstChild, boundary);
      }
      parent.removeChild(boundary);
    },
    getSuspenseBoundary: suspenseBoundaryFor,
    getEnclosingSuspenseBoundaryStart: enclosingSuspenseBoundaryStart,
    shouldRecoverSuspenseMismatchAtRoot: (
      container: Container,
      boundary: Parameters<typeof removeSuspenseBoundaryRange>[0],
    ) =>
      isDocumentContainer(container) &&
      rangeContains(boundary, container.documentElement),
    registerSuspenseBoundaryRetry: (
      boundary: Parameters<typeof removeSuspenseBoundaryRange>[0],
      retry: () => void,
    ) => {
      (boundary.start as RetriableSuspenseMarker).__figRetry = () => {
        refreshSuspenseVisibility(boundary);
        retry();
      };
    },
    commitHydratedSuspenseBoundary: (
      boundary: Parameters<typeof removeSuspenseBoundaryRange>[0],
    ) =>
      retireBoundary(
        boundary,
        boundary.status === "completed" && !boundary.forceClientRender,
      ),
    removeDehydratedSuspenseBoundary: retireBoundary,
    insertDehydratedSuspenseBoundary: insertSuspenseBoundaryRange,
    completeRootHydration: (container: Container) => {
      toggleHydrationListeners(container, false);
      // Non-discrete early events blocked on the pre-commit shell have no
      // boundary hook to re-drain them; root completion is their backstop.
      scheduleReplay();
    },
    resumeRootHydration: (container: Container) =>
      toggleHydrationListeners(container, true),
  });
}

export function registerHydrationRoot(
  container: Container,
  hydrate: HydrationCallback,
): void {
  hydrationRecords.set(container, {
    hydrate,
    listener: null,
    results: new WeakMap(),
  });
  toggleHydrationListeners(container, true);
  adoptEarlyEvents(container);
}

function retireBoundary(
  boundary: Parameters<typeof removeSuspenseBoundaryRange>[0],
  keepContent?: boolean,
): void {
  (boundary.start as RetriableSuspenseMarker).__figRetry = undefined;
  if (keepContent) {
    removeNode(boundary.start);
    removeNode(boundary.end);
  } else {
    // The replay pass drops queued events whose targets left the tree with
    // the boundary.
    removeSuspenseBoundaryRange(boundary);
  }
  scheduleReplay();
}

function scheduleReplay(): void {
  queueMicrotask(replayQueuedEvents);
}

function clearHydrationRoot(container: Container): void {
  toggleHydrationListeners(container, false);
  hydrationRecords.delete(container);
  for (let index = queuedReplayableEvents.length - 1; index >= 0; index -= 1) {
    if (queuedReplayableEvents[index].root === container) {
      queuedReplayableEvents.splice(index, 1);
    }
  }
}

function toggleHydrationListeners(root: Container, enable: boolean): void {
  const record = hydrationRecords.get(root);
  if (record === undefined || enable === (record.listener !== null)) return;
  const listener =
    record.listener ?? ((event: Event) => hydrateForEvent(root, event));
  record.listener = enable ? listener : null;

  for (const type of [
    ...discreteEvents,
    ...continuousEvents,
    "mouseenter",
    "mouseleave",
  ]) {
    if (enable) {
      root.addEventListener(type, listener, {
        capture: true,
        passive:
          continuousEvents.has(type) ||
          type === "touchstart" ||
          type === "touchend",
      });
    } else {
      root.removeEventListener(type, listener, true);
    }
  }
}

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
      (REPLAYABLE_EVENT_TYPES as readonly string[]).includes(event.type) &&
      root.contains(event.target as Node | null)
    ) {
      unclaimed.splice(index, 1);
      queueReplayableEvent(root, event);
      claimed = true;
      continue;
    }
    index += 1;
  }

  if (claimed) scheduleReplay();
}

function hydrateForEvent(
  root: Container,
  event: Event,
  replay?: boolean,
): HydrationTargetResult {
  const record = hydrationRecords.get(root);
  if (record === undefined || record.listener === null) return "none";

  const cached = replay ? undefined : record.results.get(event);
  if (cached !== undefined) return cached;

  const priority = eventPriority(event.type);
  const result = runWithEventPriority(priority, () =>
    record.hydrate(event.target, priority),
  );
  if (!replay) {
    record.results.set(event, result);
    // Queue only on the fresh computation: the capture hydration listener and
    // the delegated dispatch guard both land here for the same (event, root).
    if (
      result === "blocked" &&
      (REPLAYABLE_EVENT_TYPES as readonly string[]).includes(event.type)
    ) {
      queueReplayableEvent(root, event);
    }
  }

  return result;
}

function queueReplayableEvent(root: Container, event: Event): void {
  queuedReplayableEvents.push({
    event,
    listenerTarget: listenerTargetFor(event.target, root),
    root,
  });
}

function replayQueuedEvents(): void {
  // Replays preserve the user's input order per root: a still-blocked entry
  // stalls later entries of ITS root only, so an independent root's
  // never-completing boundary cannot head-of-line block everyone else.
  const stalledRoots = new Set<Container>();

  for (let index = 0; index < queuedReplayableEvents.length;) {
    const queued = queuedReplayableEvents[index];

    // Liveness is checked against the logical dispatch origin: a portal
    // target lives outside the root container's DOM.
    const anchor = queued.listenerTarget ?? queued.root;
    if (!anchor.contains(queued.event.target as Node | null)) {
      queuedReplayableEvents.splice(index, 1);
      continue;
    }

    // Attempt hydration even for stalled roots so later boundaries make
    // progress; only dispatch is withheld to keep ordering.
    if (hydrateForEvent(queued.root, queued.event, true) === "blocked") {
      stalledRoots.add(queued.root);
    } else if (!stalledRoots.has(queued.root)) {
      queuedReplayableEvents.splice(index, 1);
      dispatchReplayedRootEvent(queued.root, anchor, queued.event);
      continue;
    }
    index += 1;
  }
}

// Real templates hold children in a content fragment; test doubles hold
// them directly.
function activityTemplateContent(boundary: Element): ParentNode {
  return "content" in boundary ? (boundary.content as ParentNode) : boundary;
}

function hydratableFirstChild(
  parent: Container | Element,
  props?: Props,
): Element | TextLike | null {
  if (props !== undefined) {
    if (!isEmptyPropValue(props.unsafeHTML)) return null;
    if (
      (props.value !== undefined || props.defaultValue !== undefined) &&
      elementName(parent as Element) === "textarea"
    ) {
      return null;
    }
  }
  return nextHydratableNode(parent.firstChild as HydrationNode | null);
}

// The server writes a text-separator comment (TEXT_SEPARATOR_DATA, the
// shared protocol constant) between adjacent text nodes that come from
// different fibers. The hydration cursor steps over separators when
// advancing; only comments with exactly this data are skipped, so the
// fig:suspense marker comments are never affected.
// A DocumentType is document metadata rather than content represented by a
// fiber, so full-document hydration advances through it to the existing html
// element. This also matters when a root Suspense marker precedes the doctype.
// Server-owned elements carrying the shared skip marker likewise have no
// in-tree hydration fiber; the DOM renderer need not know why each exists.
function nextHydratableNode(
  node: HydrationNode | null,
): Element | TextLike | null {
  let current = node;
  while (current !== null) {
    const type = current.nodeType;
    const skipped =
      type === 1
        ? (current as Element).getAttribute(HYDRATION_SKIP_ATTRIBUTE) !== null
        : type === 10 ||
          (type === 8 && current.nodeValue === TEXT_SEPARATOR_DATA);
    if (!skipped) break;
    current = current.nextSibling as HydrationNode | null;
  }
  return current as Element | TextLike | null;
}

// Raw-text elements cannot contain text-separator comments, so SSR writes all
// child text into one DOM text node and escapes breakout sequences across the
// combined source. Passing null checks whether the host uses this path; passing
// the combined client text verifies it before commit restores the original text.
function matchesRawText(
  instance: Element,
  text: string | null,
  suppressHydrationWarning?: boolean,
): boolean {
  const type = elementName(instance);
  if (type !== "script" && type !== "style") return false;
  if (!isHtmlElement(instance)) return false;
  if (text === null) return true;
  if (suppressHydrationWarning === true) return true;
  // HTML parsers normalize line breaks, and raw text has no escape for them.
  const actual = normalizeLineBreaks(instance.textContent ?? "");
  text = normalizeLineBreaks(text);
  return actual === text || actual === escapeRawText(type, text);
}

function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}
