import { assertSinglePart } from "./diagnostics.ts";
import { createPartCollection, createPartSlot } from "./registration.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** Native top-layer synchronization shared by anchored popup widgets. */
export function createAnchoredPopup(
  registrationChanged: () => void,
  name: string,
) {
  function slot(kind: string) {
    if (__DEV__) {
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
    return createPartSlot(registrationChanged);
  }

  const anchorSlot = slot("anchor");
  const popupSlot = slot("popup");
  // One host may be both source and anchor, with independent lifetimes.
  const sourceSlot = slot("source");

  function sync(open: boolean, anchorName: string): void {
    const anchor = anchorSlot.node();
    anchor?.style.setProperty("anchor-name", anchorName);
    const popup = popupSlot.node();
    if (!popup) return;
    popup.style.setProperty("position-anchor", anchorName);
    if (typeof popup.showPopover !== "function") {
      popup.hidden = !open;
      return;
    }
    if (open === popup.matches(":popover-open")) return;
    // The source establishes the native popover tree even when a child popup
    // is mounted outside its parent popup (for example through a portal).
    if (open) {
      popup.showPopover({ source: sourceSlot.node() ?? anchor ?? undefined });
    } else popup.hidePopover();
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
