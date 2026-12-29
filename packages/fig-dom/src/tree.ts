export const htmlNamespace = "http://www.w3.org/1999/xhtml";
export const mathNamespace = "http://www.w3.org/1998/Math/MathML";
export const svgNamespace = "http://www.w3.org/2000/svg";

// New elements that have events or binds, or contain some, with their children
// that do. Most have neither, so attaching a new tree doesn't look for them in
// the DOM. An element that is already there attaches its own when it gets them.
const unattached = new WeakMap<Node, Element[]>();

export function markUnattached(element: Element, child?: Element): void {
  if (element.parentNode !== null) return;
  let children = unattached.get(element);
  if (children === undefined) unattached.set(element, (children = []));
  if (child !== undefined) children.push(child);
}

export function appendUnattached(parent: Element, child: Node): void {
  if (unattached.has(child)) markUnattached(parent, child as Element);
}

// A custom element may take out children as it connects. They stay marked until
// they are inserted again.
export function takeUnattached(
  node: Node,
  elements: Element[] = [],
): Element[] {
  const children = unattached.get(node);
  if (children !== undefined && node.parentNode !== null) {
    unattached.delete(node);
    elements.push(node as Element);
    for (const child of children) takeUnattached(child, elements);
  }
  return elements;
}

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
