import { createDomRegistry, type DomRegistryOptions } from "./registration.ts";

export type Orientation = "horizontal" | "vertical";

export interface CompositeItem {
  readonly disabled: boolean;
  readonly node: HTMLElement;
  readonly value: unknown;
}

export type CompositeOptions = DomRegistryOptions;

export interface FocusMoveOptions {
  /** Wraps movement at both ends. */
  readonly loop: boolean;
  readonly orientation: Orientation;
  /**
   * Passes over disabled items. Tabs deliberately land on them so their
   * unavailable state is discoverable; toolbars/menus skip them.
   */
  readonly skipDisabled?: boolean;
}

export type Composite = ReturnType<typeof createComposite>;

/**
 * Shared registration and keyboard movement for widgets whose items live in
 * one container: tabs in a tablist, triggers in an accordion, items in a
 * toolbar or menu.
 */
export function createComposite<Item extends CompositeItem = CompositeItem>(
  options: CompositeOptions,
) {
  const registry = createDomRegistry<Item>(options);

  function bindItem(
    node: HTMLElement,
    signal: AbortSignal,
    value: unknown,
    disabled: boolean,
  ): void {
    registry.bindEntry(node, signal, { disabled, node, value } as Item);
  }

  /**
   * Moves focus for an arrow, Home, or End key, and reports the item that took
   * it so a caller can select along with the movement.
   */
  function moveFocus(
    event: KeyboardEvent,
    move: FocusMoveOptions,
    currentItem?: Item,
  ): Item | undefined {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return undefined;
    }
    const current = currentItem ?? registry.itemAt(event.target);
    if (current === undefined) return undefined;
    const ordered = registry.items().filter(isNativeEnabled);
    if (!ordered.includes(current)) return undefined;

    const reachable =
      move.skipDisabled === true
        ? ordered.filter((entry) => !entry.disabled || entry === current)
        : ordered;
    const from = reachable.indexOf(current);
    const last = reachable.length - 1;

    let nextIndex: number;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = last;
    else {
      const delta = arrowDelta(
        event.key,
        move.orientation,
        isRightToLeft(registry.containerNode()),
      );
      if (delta === null) return undefined;
      nextIndex = move.loop
        ? (from + delta + reachable.length) % reachable.length
        : Math.min(last, Math.max(0, from + delta));
    }

    event.preventDefault();
    const next = reachable[nextIndex]!;
    if (next === current) return undefined;
    next.node.focus();
    return next;
  }

  return {
    bindContainer: registry.bindContainer,
    bindEntry: registry.bindEntry,
    bindItem,
    containerNode: registry.containerNode,
    itemAt: registry.itemAt,
    items: registry.items,
    moveFocus,
  };
}

function arrowDelta(
  key: string,
  orientation: Orientation,
  rightToLeft: boolean,
): -1 | 1 | null {
  if (orientation === "vertical") {
    if (key === "ArrowUp") return -1;
    if (key === "ArrowDown") return 1;
    return null;
  }
  if (key === "ArrowLeft") return rightToLeft ? 1 : -1;
  if (key === "ArrowRight") return rightToLeft ? -1 : 1;
  return null;
}

/** Native disability blocks DOM focus; ARIA disability remains discoverable. */
export function isNativeEnabled(item: CompositeItem): boolean {
  return !item.node.matches(":disabled");
}

function isRightToLeft(node: Element | null): boolean {
  if (node === null) return false;
  const declared = node.closest("[dir]")?.getAttribute("dir");
  if (declared === "rtl" || declared === "ltr") return declared === "rtl";
  return getComputedStyle(node).direction === "rtl";
}
