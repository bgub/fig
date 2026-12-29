import {
  SUSPENSE_BROWSER_MARKER,
  SUSPENSE_CLIENT_MARKER,
  SUSPENSE_COMPLETED_MARKER,
  SUSPENSE_END_MARKER,
  SUSPENSE_PENDING_PREFIX,
} from "@bgub/fig/internal";
import type { DehydratedSuspenseBoundary } from "@bgub/fig-reconciler";
import { insertDomNode } from "./placement.ts";

// Parsing of the server's Suspense streaming markers (see
// @bgub/fig/internal suspense-protocol) into dehydrated boundaries, plus the
// DOM-range helpers that consume them.

type TextLike = Text | Comment;
type BoundaryStatus = DehydratedSuspenseBoundary<Element, TextLike>["status"];

export function suspenseBoundaryFor(
  node: Element | TextLike,
): DehydratedSuspenseBoundary<Element, TextLike> | null {
  const initialStatus = suspenseStatus(node);
  if (initialStatus === null) return null;

  const start = node as Comment;
  const end = findBalancedMarker(start.nextSibling, true);
  if (end === null) return null;

  return {
    end,
    forceClientRender: false,
    id:
      initialStatus === "pending"
        ? start.data.slice(SUSPENSE_PENDING_PREFIX.length)
        : null,
    start,
    get error() {
      const placeholder = start.nextSibling;
      if (placeholder === null || !("dataset" in placeholder)) return null;
      const { dataset } = placeholder as Element & { dataset: DOMStringMap };
      return { digest: dataset.dgst, message: dataset.msg };
    },
    get status() {
      return suspenseStatus(start) ?? initialStatus;
    },
  };
}

function suspenseStatus(node: Node): BoundaryStatus | null {
  if (node.nodeType !== 8) return null;
  const data = (node as Comment).data;
  if (data === SUSPENSE_COMPLETED_MARKER) return "completed";
  if (data === SUSPENSE_CLIENT_MARKER) return "client-rendered";
  if (data === SUSPENSE_BROWSER_MARKER) return "browser-rendered";
  return data.startsWith(SUSPENSE_PENDING_PREFIX) &&
    data.length > SUSPENSE_PENDING_PREFIX.length
    ? "pending"
    : null;
}

function findBalancedMarker(
  node: Node | null,
  forward: boolean,
): Comment | null {
  let depth = 0;

  for (
    let current = node;
    current !== null;
    current = forward ? current.nextSibling : current.previousSibling
  ) {
    if (current.nodeType !== 8) continue;
    const isEnd = (current as Comment).data === SUSPENSE_END_MARKER;
    const isStart = !isEnd && suspenseStatus(current) !== null;
    if (forward ? isStart : isEnd) depth += 1;
    else if (forward ? isEnd : isStart) {
      if (depth === 0) return current as Comment;
      depth -= 1;
    }
  }

  return null;
}

// Event-target boundary discovery walks outward from the target instead of
// searching the tree: at each ancestor level, scanning the preceding siblings
// right-to-left, an end marker closes over a boundary that sits entirely
// before the target, so a start marker reached at depth zero is unmatched and
// its range encloses the target. Passing a returned start marker back in
// resumes the search at the next enclosing boundary (needed when a marker has
// no live fiber because it is nested inside an outer dehydrated boundary).
export function enclosingSuspenseBoundaryStart(
  target: unknown,
): TextLike | null {
  if (!isNode(target)) return null;

  for (let node: Node | null = target; node !== null; node = node.parentNode) {
    const start = findBalancedMarker(node.previousSibling, false);
    if (start !== null) return start;
  }

  return null;
}

// Dehydrated nodes have no props to restore on reveal. Keep their server
// values through repeated hides and speculative hydration attempts.
const hiddenText = new WeakMap<Node, string>();
const hiddenDisplays = new WeakMap<
  Element,
  {
    display: string;
    priority: string;
    hadStyle: boolean;
  }
>();
const hiddenBoundaries = new WeakSet<Node>();
// Hiding server content is rare, and a WeakMap is slow to ask about each node.
let hasHidden = false;

export function serverText(node: Node): string | null {
  return (hasHidden ? hiddenText.get(node) : undefined) ?? node.nodeValue;
}

export function restoreServerDisplay(element: Element): void {
  const saved = hasHidden ? hiddenDisplays.get(element) : undefined;
  if (saved === undefined) return;
  hiddenDisplays.delete(element);
  const { style } = element as HTMLElement;
  style.setProperty("display", saved.display, saved.priority);
  if (!saved.hadStyle && style.length === 0) element.removeAttribute("style");
}

export function setDehydratedSuspenseVisibility(
  { start, end }: DehydratedSuspenseBoundary<Element, TextLike>,
  hidden: boolean,
): void {
  if (start.parentNode === null || start.parentNode !== end.parentNode) return;
  if (hidden) {
    hasHidden = true;
    hiddenBoundaries.add(start);
  } else if (!hiddenBoundaries.delete(start)) return;

  for (
    let node = start.nextSibling;
    node !== null && node !== end;
    node = node.nextSibling
  ) {
    if (node.nodeType === 8 && suspenseStatus(node) !== null) {
      // A nested boundary may hydrate independently once this one commits.
      if (hidden) hiddenBoundaries.add(node);
      else hiddenBoundaries.delete(node);
    } else if (node.nodeType === 1) {
      const element = node as HTMLElement;
      if (!hidden) restoreServerDisplay(element);
      else if (!hiddenDisplays.has(element)) {
        hiddenDisplays.set(element, {
          display: element.style.display,
          priority: element.style.getPropertyPriority("display"),
          hadStyle: element.hasAttribute("style"),
        });
        element.style.setProperty("display", "none", "important");
      }
    } else if (node.nodeType === 3) {
      if (hidden) {
        if (!hiddenText.has(node)) hiddenText.set(node, node.nodeValue!);
        node.nodeValue = "";
      } else if (hiddenText.has(node)) {
        node.nodeValue = hiddenText.get(node)!;
        hiddenText.delete(node);
      }
    }
  }
}

export function refreshSuspenseVisibility(
  boundary: DehydratedSuspenseBoundary<Element, TextLike>,
): void {
  // A streamed segment replaces the fallback before invoking its retry.
  if (hiddenBoundaries.has(boundary.start))
    setDehydratedSuspenseVisibility(boundary, true);
}

/** Whether a direct child of the boundary's parent sits between its markers. */
export function rangeContains(
  { start, end }: DehydratedSuspenseBoundary<Element, TextLike>,
  child: Node,
): boolean {
  let node: Node | null = start;
  while (node !== null && node !== end && node !== child)
    node = node.nextSibling;
  return node === child;
}

export function removeSuspenseBoundaryRange(
  boundary: DehydratedSuspenseBoundary<Element, TextLike>,
): void {
  for (let node: Node | null = boundary.start; node !== null;) {
    const next: Node | null = node.nextSibling;
    removeNode(node);
    if (node === boundary.end) return;
    node = next;
  }
}

// Moves the last node first, so that each node goes right before the one that
// follows it and a range that is already in place stays untouched.
export function insertSuspenseBoundaryRange(
  parent: Document | DocumentFragment | Element,
  boundary: DehydratedSuspenseBoundary<Element, TextLike>,
  before: Node | null,
): void {
  for (let node: Node | null = boundary.end; node !== null;) {
    const previous: Node | null = node.previousSibling;
    insertDomNode(parent, node, before);
    if (node === boundary.start) return;
    before = node;
    node = previous;
  }
}

export function removeNode(node: Node): void {
  node.parentNode?.removeChild(node);
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "parentNode" in value;
}
