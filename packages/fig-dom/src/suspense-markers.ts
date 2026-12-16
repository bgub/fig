import {
  SUSPENSE_BROWSER_MARKER,
  SUSPENSE_CLIENT_MARKER,
  SUSPENSE_COMPLETED_MARKER,
  SUSPENSE_END_MARKER,
  SUSPENSE_PENDING_PREFIX,
} from "@bgub/fig/internal";
import type { DehydratedSuspenseBoundary } from "@bgub/fig-reconciler";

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

export function isWithinSuspenseBoundary(
  target: unknown,
  boundary: DehydratedSuspenseBoundary<Element, TextLike>,
): boolean {
  if (!isNode(target)) return false;

  const { start, end } = boundary;
  const startParent = start.parentNode;
  const endParent = end.parentNode;
  if (startParent === null && endParent === null) return false;

  for (let node: Node | null = target; node !== null; node = node.parentNode) {
    if (node === start || node === end) return false;

    if (startParent !== null && node.parentNode === startParent) {
      for (
        let sibling: Node | null = node;
        sibling !== null;
        sibling = sibling.previousSibling
      ) {
        if (sibling === start) return true;
        if (sibling === end) return false;
      }
      return false;
    }
    if (endParent !== null && node.parentNode === endParent) {
      for (
        let sibling: Node | null = node;
        sibling !== null;
        sibling = sibling.nextSibling
      ) {
        if (sibling === end) return true;
      }
      return false;
    }
  }

  return false;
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

export function removeNode(node: Node): void {
  node.parentNode?.removeChild(node);
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "parentNode" in value;
}
