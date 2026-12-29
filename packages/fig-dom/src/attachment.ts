import { attachElementBind, detachElementBind } from "./bind.ts";
import { attachElementEvents, detachElementEvents } from "./events.ts";
import { isElementNode, takeBehavior } from "./tree.ts";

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

// For the first insertion of a new tree. A custom element may already have moved
// children as it connected. Then only the DOM tells which ones are still here;
// the others attach once Fig moves them back.
export function attachNewTree(node: Node): void {
  const elements: Element[] = [];
  attach(takeBehavior(node, elements) ? elements : elementsIn(node));
}

function attach(elements: Element[]): void {
  for (const element of elements) {
    attachElementBind(element);
    attachElementEvents(element);
  }
}

export function detachSubtree(node: Node): void {
  for (const element of elementsIn(node)) {
    detachElementBind(element);
    detachElementEvents(element);
  }
}

function elementsIn(node: Node, elements: Element[] = []): Element[] {
  if (isElementNode(node)) {
    elements.push(node);
    for (let child = node.firstChild; child; child = child.nextSibling)
      elementsIn(child, elements);
  }
  return elements;
}
