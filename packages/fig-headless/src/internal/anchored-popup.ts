import { assertSinglePart } from "./diagnostics.ts";
import { createPartCollection, createPartSlot } from "./registration.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

const sources = /* @__PURE__ */ new WeakMap<Element, Element | undefined>();

/** Follow the same invokers used by showPopover across portal boundaries. */
export function containsPopup(
  root: Element,
  node: Element | null,
  anchor?: Element | null,
) {
  const seen = new Set<Element>();
  while (node && !seen.has(node)) {
    if (node === root || node === anchor) return true;
    seen.add(node);
    node = sources.get(node) ?? node.parentElement;
  }
  return false;
}

/** Native top-layer synchronization shared by anchored popup widgets. */
export function createAnchoredPopup(
  registrationChanged: () => void,
  name: string,
) {
  function checkedSlot(kind: string) {
    const collection = createPartCollection(registrationChanged);
    return {
      bind: (node: HTMLElement, signal: AbortSignal) =>
        collection.bind(node, signal, undefined),
      node: () => {
        const entries = collection.items();
        assertSinglePart(entries, `${name} ${kind}`);
        return entries[0]?.node;
      },
    };
  }

  const anchorSlot = __DEV__
    ? checkedSlot("anchor")
    : createPartSlot(registrationChanged);
  const popupSlot = __DEV__
    ? checkedSlot("popup")
    : createPartSlot(registrationChanged);
  // One host may be both source and anchor, with independent lifetimes.
  const sourceSlot = __DEV__
    ? checkedSlot("source")
    : createPartSlot(registrationChanged);

  function sync(open: boolean, anchorName: string): void {
    const anchor = anchorSlot.node();
    anchor?.style.setProperty("anchor-name", anchorName);
    const popup = popupSlot.node();
    if (!popup) return;
    const source = sourceSlot.node() ?? anchor ?? undefined;
    sources.set(popup, open ? source : undefined);
    popup.style.setProperty("position-anchor", anchorName);
    if (!popup.showPopover) {
      popup.hidden = !open;
      return;
    }
    if (open === popup.matches(":popover-open")) return;
    // The source establishes the native popover tree even when a child popup
    // is mounted outside its parent popup (for example through a portal).
    if (open) popup.showPopover({ source });
    else popup.hidePopover();
  }

  return {
    anchor: anchorSlot.node,
    bindAnchor: anchorSlot.bind,
    bindPopup: popupSlot.bind,
    bindSource: sourceSlot.bind,
    popup: popupSlot.node,
    sync,
  };
}

export function toggledOpen(event: Event): boolean | undefined {
  const state = (event as Event & { newState?: unknown }).newState;
  return state === "open" ? true : state === "closed" ? false : undefined;
}
