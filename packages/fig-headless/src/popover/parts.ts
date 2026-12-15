import { createMixin, type MixinContext } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { expectHost, expectPopupId } from "../internal/diagnostics.ts";
import { bindPart } from "../internal/parts.ts";
import type { PopoverRegistry } from "./registry.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** Widget-level state every part reads. Built once per root render. */
export interface PopoverPartState {
  readonly nativeToggle: (event: Event) => void;
  readonly open: boolean;
  readonly id: string;
  readonly registry: PopoverRegistry;
  readonly requestOpen: (
    open: boolean,
    event: Event,
    trigger: Element | undefined,
  ) => boolean;
}

export const popoverTriggerMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: PopoverPartState) => {
    if (__DEV__) expectHost(context, "popover trigger", "button");
    return {
      type: context.props.type ?? "button",
      "aria-controls": state.id,
      "aria-expanded": String(state.open),
      bind: bindPart(context, state.registry, state.registry.bindAnchor),
      "data-open": state.open ? "" : undefined,
      popovertarget: state.id,
      // With popover support the browser toggles through popovertarget, which
      // works before hydration; without it the widget does the toggling.
      mix: on("click", (event) => {
        if (event.defaultPrevented || state.registry.popup()?.showPopover)
          return;
        state.requestOpen(!state.open, event, event.currentTarget as Element);
      }),
    };
  },
);

export const popoverMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: PopoverPartState) => {
    if (__DEV__) expectPopupId(context, state.id);
    return {
      bind: bindPart(context, state.registry, state.registry.bindPopup),
      "data-open": state.open ? "" : undefined,
      id: state.id,
      mix: [
        on("beforetoggle", state.nativeToggle),
        on("toggle", state.nativeToggle),
      ],
      popover: context.props.popover ?? "auto",
    };
  },
);
