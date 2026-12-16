import type { Container } from "./events.ts";

type FocusableElement = Element & { focus?: (options: FocusOptions) => void };
type Point = readonly [node: Node, offset: number];
type Boundary = readonly [target: Node, offset: number, anchored?: boolean];

/** Preserve browser interaction state across the whole mutation phase. */
export function preserveFocus(container: Container, mutate: () => void): void {
  const doc = container.ownerDocument ?? (container as Document);
  const containingRoot = container.getRootNode();
  let root: Document | ShadowRoot =
    containingRoot.nodeType === 11 && "host" in containingRoot
      ? (containingRoot as ShadowRoot)
      : doc;
  let focused = (root.activeElement ??
    (root = doc).activeElement) as FocusableElement | null;
  while (focused?.shadowRoot?.activeElement) {
    root = focused.shadowRoot;
    focused = root.activeElement as FocusableElement;
  }
  // The document's default focus is not a user interaction to restore.
  if (!focused || focused === doc.body || focused === doc.documentElement) {
    mutate();
    return;
  }
  const restoreSelection = captureSelection(focused, root, doc);
  try {
    mutate();
  } finally {
    if (focused.isConnected && focused.ownerDocument === doc) {
      restoreSelection?.();
      // Selection repair can focus an outer editing host or fire a listener
      // that redirects focus. Make at most one explicit focus attempt afterward;
      // bindings and useBeforePaint apply their policy after restoration.
      if (root.activeElement !== focused && isVisible(focused)) {
        focused.focus?.({ preventScroll: true });
      }
    }
  }
}

function captureSelection(
  element: Element,
  root: Document | ShadowRoot,
  doc: Document,
): (() => void) | null {
  if (element.localName === "input" || element.localName === "textarea") {
    const input = element as HTMLInputElement | HTMLTextAreaElement;
    const {
      selectionStart: start,
      selectionEnd: end,
      selectionDirection: direction,
    } = input;
    if (start === null || end === null) return null;
    return () => {
      // Input type updates can make text selection unavailable during commit.
      if (
        input.selectionStart !== null &&
        (input.selectionStart !== start ||
          input.selectionEnd !== end ||
          input.selectionDirection !== direction) &&
        isVisible(input)
      ) {
        input.setSelectionRange(start, end, direction ?? undefined);
      }
    };
  }
  const selection = doc.getSelection();
  const range = selection && selectionRange(selection, root);
  if (
    !selection ||
    !range ||
    !element.contains(range.startContainer) ||
    !element.contains(range.endContainer)
  ) {
    return null;
  }
  // Text offsets belong to their text node; child offsets belong to the selected
  // child, not its old index. A live Range alone loses those identities on moves.
  const { startContainer, startOffset, endContainer, endOffset, collapsed } =
    range;
  const startBoundary = captureBoundary(startContainer, startOffset, false);
  const endBoundary = collapsed
    ? startBoundary
    : captureBoundary(endContainer, endOffset, true);
  const backward = isBackward(selection, range);

  return () => {
    const start = resolveBoundary(startBoundary);
    const end = collapsed ? start : resolveBoundary(endBoundary);
    if (
      !start ||
      !end ||
      !element.contains(start[0]) ||
      !element.contains(end[0])
    ) {
      return;
    }
    const current = selectionRange(selection, root);
    // Reassert remapped boundaries even when the live Range agrees: browsers
    // can adjust the Range while retaining a stale selection for typing.
    if (
      current &&
      start[0] === startContainer &&
      start[1] === startOffset &&
      end[0] === endContainer &&
      end[1] === endOffset &&
      sameRange(current, start, end) &&
      isBackward(selection, current) === backward
    ) {
      return;
    }
    // setEnd collapses an inverted range. Do not turn reordered boundary
    // children into a new selection; shortened text may legitimately collapse.
    const ordered = doc.createRange();
    ordered.setStart(start[0], start[1]);
    ordered.setEnd(end[0], end[1]);
    if (
      !sameRange(ordered, start) ||
      (!collapsed &&
        ordered.collapsed &&
        (startContainer.nodeType !== 3 || endContainer.nodeType !== 3)) ||
      !isVisible(element)
    ) {
      return;
    }
    const [anchor, focus] = backward ? [end, start] : [start, end];
    selection.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
  };
}

function sameRange(range: AbstractRange, start: Point, end?: Point): boolean {
  return (
    range.startContainer === start[0] &&
    range.startOffset === start[1] &&
    (end === undefined ||
      (range.endContainer === end[0] && range.endOffset === end[1]))
  );
}

function selectionRange(
  selection: Selection,
  root: Document | ShadowRoot,
): AbstractRange | null {
  if (root.nodeType === 11 && selection.getComposedRanges) {
    return (
      selection.getComposedRanges({ shadowRoots: [root as ShadowRoot] })[0] ??
      null
    );
  }
  return selection.rangeCount ? selection.getRangeAt(0) : null;
}

function isBackward(selection: Selection, range: AbstractRange): boolean {
  return (
    selection.direction === "backward" ||
    (selection.direction === undefined &&
      selection.anchorNode === range.endContainer &&
      selection.anchorOffset === range.endOffset)
  );
}

function captureBoundary(node: Node, offset: number, end: boolean): Boundary {
  if (node.nodeType === 3) return [node, offset];
  // Range starts and carets stick before the next child, or after the last one
  // at the end. Range ends stick after the previous child, or before the first.
  const after = offset > 0 && (end || offset === node.childNodes.length);
  const child = node.childNodes[offset - (after ? 1 : 0)];
  return child ? [child, after ? 1 : 0, true] : [node, 0];
}

function resolveBoundary([target, offset, anchored]: Boundary): Point | null {
  if (!anchored) {
    return [
      target,
      target.nodeType === 3
        ? Math.min(offset, target.nodeValue?.length ?? 0)
        : 0,
    ];
  }
  const parent = target.parentNode;
  if (!parent) return null;
  let index = offset;
  for (let prev = target.previousSibling; prev; prev = prev.previousSibling) {
    index++;
  }
  return [parent, index];
}

function isVisible(element: Element): boolean {
  return element.checkVisibility?.({ visibilityProperty: true }) !== false;
}
