import { useBeforePaint, useId, useMemo } from "@bgub/fig";
import {
  containsPopup,
  createAnchoredPopup,
} from "../internal/anchored-popup.ts";
import { usePopupState } from "../internal/popup-state.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";
import { popoverMixin, popoverTriggerMixin } from "./parts.ts";
import type { PopoverOptions } from "./popover.tsx";

export type PopoverRegistry = ReturnType<typeof createAnchoredPopup>;

/** Top layer and source wiring shared by widgets with different focus policies. */
export function usePopupParts(
  options: PopoverOptions,
  dismissOnFocusOut: boolean,
) {
  const reconcile = useRegistrationReconcile();
  const registry = useMemo(() => createAnchoredPopup(reconcile, "popover"), []);
  const popup = usePopupState(options, reconcile);
  const id = useId();

  useBeforePaint((signal) => {
    registry.sync(popup.getOpen(), `--fig-popover-${CSS.escape(id)}`);
    const panel = registry.popup();
    // Observe the destination even when the portal is a sibling of the
    // parent panel in both the DOM and the Fig tree, including while a
    // native popovertarget open is still pending commit.
    if (dismissOnFocusOut && panel) {
      panel.ownerDocument.addEventListener(
        "focusin",
        (event) => {
          if (
            popup.getOpen() &&
            !containsPopup(panel, event.target as Element, registry.anchor())
          )
            popup.requestOpen(false, event);
        },
        { signal },
      );
    }
  });
  const state = {
    ...popup,
    registry,
    id: options.id ?? id,
    reconcile,
    trigger: () => popoverTriggerMixin(state),
    popover: () => popoverMixin(state),
  };
  return state;
}
