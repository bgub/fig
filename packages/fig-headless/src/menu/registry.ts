import type { MenuSelectHandler } from "./menu.tsx";
import type { PartReference } from "../internal/part-reference.ts";
import { createComposite, isNativeEnabled } from "../internal/composite.ts";

export type MenuItemKind = "checkbox" | "item" | "radio" | "submenu";

export interface MenuItemConfig {
  readonly onSelect?: MenuSelectHandler;
  readonly checked: boolean | undefined;
  readonly closeOnSelect: boolean;
  readonly disabled: boolean;
  readonly kind: MenuItemKind;
  readonly value: unknown;
}

export interface MenuItemRegistration extends MenuItemConfig {
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
}

export type MenuRegistry = ReturnType<typeof createMenuRegistry>;

/** Adds menu activation metadata and typeahead to the shared focus composite. */
export function createMenuRegistry() {
  const composite = createComposite<MenuItemRegistration>({
    container: '[role="menu"]',
    item: '[role^="menuitem"]',
    name: "menu",
  });
  const labels = new WeakMap<HTMLElement, PartReference>();
  let typeahead = "";
  let typeaheadTimer: ReturnType<typeof setTimeout> | undefined;

  function items(skipDisabled?: boolean) {
    return composite
      .items()
      .filter(
        (item) => isNativeEnabled(item) && !(skipDisabled && item.disabled),
      );
  }

  function bindMenuItem(
    node: HTMLElement,
    signal: AbortSignal,
    config: MenuItemConfig,
  ): void {
    composite.bindEntry(node, signal, { ...config, node, signal });
  }

  function bindMenu(
    node: HTMLElement,
    signal: AbortSignal,
    label: PartReference,
  ): void {
    labels.set(node, label);
    composite.bindContainer(node, signal);
  }

  /**
   * Moves to the next item whose text starts with what has been typed.
   * Successive keystrokes extend the search until the pause resets it, and a
   * repeated single character steps through items starting with it.
   */
  function focusByTypeahead(
    key: string,
    skipDisabled?: boolean,
  ): MenuItemRegistration | undefined {
    if (key.length !== 1 || key === " ") return undefined;
    if (typeaheadTimer !== undefined) clearTimeout(typeaheadTimer);
    typeaheadTimer = setTimeout(() => {
      typeahead = "";
    }, 500);
    const normalized = key.toLowerCase();
    const repeat = typeahead.length === 1 && typeahead === normalized;
    typeahead = repeat ? typeahead : typeahead + normalized;

    const ordered = items(skipDisabled);
    const active = ordered.findIndex(
      (entry) => entry.node === entry.node.ownerDocument.activeElement,
    );
    const from = active === -1 ? 0 : active + (repeat ? 1 : 0);
    for (let step = 0; step < ordered.length; step += 1) {
      const entry = ordered[(from + step) % ordered.length]!;
      const label = entry.node.textContent?.trim().toLowerCase() ?? "";
      if (label.startsWith(typeahead)) {
        entry.node.focus();
        return entry;
      }
    }
    return undefined;
  }

  return {
    bindMenu,
    bindMenuItem,
    containerNode: composite.containerNode,
    focusByTypeahead,
    items,
    menuItemAt: composite.itemAt,
    moveFocus: composite.moveFocus,
    syncLabel: (node: HTMLElement, id: string | undefined) =>
      labels.get(node)?.sync(node, id),
  };
}
