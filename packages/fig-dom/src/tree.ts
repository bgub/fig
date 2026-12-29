export const htmlNamespace = "http://www.w3.org/1999/xhtml";
export const mathNamespace = "http://www.w3.org/1998/Math/MathML";
export const svgNamespace = "http://www.w3.org/2000/svg";

export function visitElementSubtree(
  node: Node,
  visitor: (element: Element) => void,
  subtrees?: WeakSet<Node>,
): void {
  if (!isElementNode(node)) return;

  // Visitors run user bind callbacks and abort listeners synchronously.
  // Snapshot the entire original element set before the first callback so a
  // callback cannot hide a later descendant by mutating its parent first.
  const elements: Element[] = [];
  collectElementSubtree(node, elements, subtrees);
  for (const element of elements) {
    visitor(element);
  }
}

function collectElementSubtree(
  node: Element,
  elements: Element[],
  subtrees?: WeakSet<Node>,
): void {
  if (subtrees?.has(node) === false) return;
  elements.push(node);

  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (isElementNode(child)) collectElementSubtree(child, elements, subtrees);
  }
}

// New elements that have events or binds, or contain some. Most have neither, so
// attaching a new tree only has to look at these. An element that is already in
// the document attaches its own when it gets them.
export const withBehavior = new WeakSet<Node>();

export function isElementNode(node: unknown): node is Element {
  return node != null && (node as { nodeType?: unknown }).nodeType === 1;
}

export function elementName(element: Element): string {
  return element.localName.toLowerCase();
}

export function isHtmlElement(element: Element): boolean {
  return (
    element.namespaceURI === null || element.namespaceURI === htmlNamespace
  );
}

// Known limitation: the walk follows parentNode only and never hops shadow
// boundaries (a ShadowRoot's parentNode is null, and there is no `.host`
// fallback). Fig content rendered inside shadow trees is out of scope for
// root resolution, delegated dispatch, and replay targeting; register the
// in-shadow container as a portal target to route events explicitly.
export function parentOf(node: unknown): Node | null {
  return (node as { parentNode?: Node | null } | null)?.parentNode ?? null;
}

// The shared "absent prop" predicate: null, undefined, and false all mean
// "not provided" for prop-shaped values (bind, mix, unsafeHTML,
// attributes) — one authority so the prop kinds cannot drift.
export function isEmptyPropValue(value: unknown): boolean {
  return value === null || value === undefined || value === false;
}
