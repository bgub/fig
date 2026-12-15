import { useBeforePaint, useId, useMemo } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { createAnchoredPopup } from "../internal/anchored-popup.ts";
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
  const popup = usePopupState({ ...options, requestReconcile: reconcile });
  const id = useId();
  const popoverId = options.id ?? `${id}-popover`;
  useBeforePaint(() => {
    registry.sync(
      popup.getOpen(),
      `--fig-popover-${id.replaceAll(/[^\w-]/g, "-")}`,
    );
  });
  const focusOut =
    dismissOnFocusOut && popup.open
      ? on("focusout", (event) => {
          const next = event.relatedTarget;
          if (
            next instanceof Node &&
            !registry.anchor()?.contains(next) &&
            !registry.popup()?.contains(next)
          )
            popup.requestOpen(false, event);
        })
      : undefined;
  const state = {
    ...popup,
    registry,
    popoverId,
    focusOut,
    reconcile,
    trigger: () => popoverTriggerMixin(state),
    popover: () => popoverMixin(state),
  };
  return state;
}
