import {
  type CompositeItem,
  createComposite,
  type Orientation,
} from "../internal/composite.ts";
import { assertAccessibleName } from "../internal/diagnostics.ts";
import { onAbort } from "../internal/parts.ts";
import { createRelations } from "../internal/relations.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type TabsOrientation = Orientation;

export type TabsRegistry = ReturnType<typeof createTabsRegistry>;

/**
 * The shared composite plus what only tabs need: panel relationships and
 * pointer-vs-keyboard focus tracking.
 */
export function createTabsRegistry(registrationChanged: () => void) {
  const composite = createComposite({
    container: '[role="tablist"]',
    item: '[role="tab"]',
    name: "tabs",
    registrationChanged,
  });
  let pointerDown = false;

  const relations = createRelations(composite, registrationChanged);

  function containsFocus(): boolean {
    const node = composite.containerNode();
    return node !== null && node.contains(node.ownerDocument.activeElement);
  }

  /** True while a pointer press that may also move focus is still down. */
  function pointerActive(): boolean {
    return pointerDown;
  }

  function notePointerDown(
    target: EventTarget | null,
    signal: AbortSignal,
  ): void {
    pointerDown = true;
    const release = () => {
      pointerDown = false;
    };
    if (target instanceof Element) {
      const owner = target.ownerDocument;
      owner.addEventListener("pointerup", release, { once: true, signal });
      owner.addEventListener("pointercancel", release, { once: true, signal });
    }
    onAbort(signal, release);
  }

  /** Synchronizes panel relationships against the committed DOM. */
  function sync(): readonly CompositeItem[] {
    const items = relations.sync();
    if (__DEV__) {
      const container = composite.containerNode();
      if (container !== null) assertAccessibleName(container, "tab list");
    }
    return items;
  }

  return {
    ...composite,
    bindPanel: relations.bindPanel,
    containsFocus,
    notePointerDown,
    pointerActive,
    sync,
  };
}
