import { attachElementBind, detachElementBind } from "./bind.ts";
import { attachElementEvents, detachElementEvents } from "./events.ts";
import { isElementNode, takeUnattached } from "./tree.ts";

// Bind bookkeeping and event state attach and detach together when DOM moves in
// or out of the live tree; a single pass keeps that pairing unforgettable
// (a hook calling one without the other leaks signals or listeners) and
// halves the traversal per insertion/removal. Bind callbacks activate after
// commit-level restoration, once all event listeners are attached. Both collect
// the elements first: abort listeners and bind callbacks run user code, which
// could otherwise hide a later descendant by changing the DOM.

export function attachSubtree(node: Node): void {
  for (const element of takeUnattached(node)) {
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
