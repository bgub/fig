import { attachElementBind, detachElementBind } from "./bind.ts";
import {
  attachElementEvents,
  type Container,
  detachElementEvents,
  rootFor,
} from "./events.ts";
import { isElementNode } from "./tree.ts";

// Bind bookkeeping and event state attach and detach together when DOM moves in
// or out of the live tree; a single pass keeps that pairing unforgettable
// (a hook calling one without the other leaks signals or listeners) and
// halves the traversal per insertion/removal. Bind callbacks activate after
// commit-level restoration, once all event listeners are attached. Both collect
// the elements first: abort listeners and bind callbacks run user code, which
// could otherwise hide a later descendant by changing the DOM.

export function attachSubtree(node: Node): void {
  attach(elementsIn(node));
}

// A custom element may already have moved some of them away as it connected. Then
// only the DOM tells which ones are still here; the others attach once Fig moves
// them back.
export function attachNewTree(tree: Element, elements: Element[]): void {
  if (elements.length === 0) return;
  if (elements.every((element) => tree.contains(element)))
    attach(elements, rootFor(tree));
  else attachSubtree(tree);
}

function attach(elements: Element[], root?: Container | null): void {
  for (const element of elements) {
    attachElementBind(element);
    attachElementEvents(element, root);
  }
}

export function detachSubtree(node: Node): void {
  for (const element of elementsIn(node)) {
    detachElementBind(element);
    detachElementEvents(element);
  }
}

function elementsIn(node: Node): Element[] {
  const elements: Element[] = [];
  if (isElementNode(node)) collect(node, elements);
  return elements;
}

function collect(element: Element, elements: Element[]): void {
  elements.push(element);
  let child = element.firstElementChild;
  for (; child !== null; child = child.nextElementSibling)
    collect(child, elements);
}
