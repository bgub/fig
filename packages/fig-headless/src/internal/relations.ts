import { type Composite, type CompositeItem } from "./composite.ts";
import { assertPanelOwner, assertUniqueValues } from "./diagnostics.ts";
import { sameValue, setIdReference } from "./parts.ts";
import { createPartCollection } from "./registration.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/**
 * Pairs composite items with the panels they control.
 *
 * Generated ids cover the ordinary case at render time, but a caller may put
 * its own id on either host, so the committed DOM is the only place the real
 * pairing can be resolved.
 */
export function createRelations(
  composite: Composite,
  registrationChanged: () => void,
) {
  const panels = createPartCollection<unknown>(registrationChanged);

  function bindPanel(
    node: HTMLElement,
    signal: AbortSignal,
    value: unknown,
  ): void {
    panels.bind(node, signal, value);
    if (__DEV__) assertUniqueValues(panels.items(), "panel");
  }

  function sync(): readonly CompositeItem[] {
    const items = composite.items();
    const mountedPanels = panels.items();
    if (__DEV__) assertUniqueValues(mountedPanels, "panel");
    for (const item of items) {
      const panel = mountedPanels.find((entry) =>
        sameValue(entry.value, item.value),
      );
      setIdReference(item.node, "aria-controls", panel?.node.id);
    }
    for (const panel of mountedPanels) {
      const owner = items.find((item) => sameValue(item.value, panel.value));
      if (__DEV__) assertPanelOwner(owner?.node);
      setIdReference(panel.node, "aria-labelledby", owner?.node.id);
    }
    return items;
  }

  return { bindPanel, sync };
}
