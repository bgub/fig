import {
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  createMixin,
  useMemo,
} from "@bgub/fig";
import type {
  OpenChangeDetails,
  OpenChangeHandler,
} from "../internal/open-state.ts";
import { containsPopup } from "../internal/anchored-popup.ts";
import { bindPart } from "../internal/parts.ts";
import { createPartReference } from "../internal/part-reference.ts";
import { createPartSlot } from "../internal/registration.ts";
import { usePopupParts } from "./registry.ts";

export type PopoverOpenChangeDetails = OpenChangeDetails;

export type PopoverOpenChangeHandler = OpenChangeHandler;

export interface PopoverOptions {
  defaultOpen?: boolean;
  /** The popover id emitted on the server and referenced by its trigger. */
  id?: string;
  onOpenChange?: PopoverOpenChangeHandler;
  open?: boolean;
}

export interface PopoverParts {
  readonly open: boolean;
  /** Applies to the caller's own popover element. */
  popover(): MixinDescriptor;
  /** Opens or closes without an activation event. */
  setOpen(open: boolean): void;
  trigger(): MixinDescriptor;
  title(): MixinDescriptor;
  description(): MixinDescriptor;
}

export interface PopoverProps extends PopoverOptions {
  children: (popover: PopoverParts) => FigNode;
}

type Slot = ReturnType<typeof createPartSlot>;
const textPart = /* @__PURE__ */ createMixin(
  (context, slot: Slot, id: string) => ({
    id: context.props.id ?? id,
    bind: bindPart(context, slot, slot.bind),
  }),
);

interface DialogState {
  title: Slot;
  description: Slot;
  sync?: (node: HTMLElement) => void;
  panel?: HTMLElement | null;
}

const dialog = /* @__PURE__ */ createMixin(
  (context, state: DialogState, popup: MixinDescriptor) => {
    const title = createPartReference(context, "aria-labelledby");
    const description = createPartReference(context, "aria-describedby");
    return {
      mix: popup,
      ...title.props,
      ...description.props,
      role: context.props.role ?? "dialog",
      tabindex: context.props.tabindex ?? -1,
      bind: bindPart(context, state, () => {
        state.sync = (node) => {
          title.sync(node, state.title.node()?.id);
          description.sync(node, state.description.node()?.id);
        };
      }),
    };
  },
);

export function usePopover(options: PopoverOptions = {}): PopoverParts {
  const popup = usePopupParts(options, true);
  const { open, registry, reconcile, id } = popup;
  const state = useMemo<DialogState>(
    () => ({
      title: createPartSlot(reconcile),
      description: createPartSlot(reconcile),
    }),
    [],
  );
  useBeforePaint(() => {
    const node = registry.popup();
    if (node) state.sync?.(node);
    const previous = state.panel;
    state.panel = open ? node : null;
    const target = open ? node : previous;
    if (!target) return;
    const { activeElement, body } = target.ownerDocument;
    if (open) {
      if (
        node !== previous &&
        popup.requested() &&
        !containsPopup(target, activeElement) &&
        (!target.showPopover ||
          !activeElement ||
          activeElement === body ||
          registry.anchor()?.contains(activeElement))
      )
        target.querySelector<HTMLElement>("[autofocus]")?.focus();
    } else if (activeElement === body || containsPopup(target, activeElement))
      registry.anchor()?.focus();
  });
  return {
    open,
    setOpen: popup.setOpen,
    trigger: popup.trigger,
    popover: () => dialog(state, popup.popover()),
    title: () => textPart(state.title, id + "-title"),
    description: () => textPart(state.description, id + "-description"),
  };
}

/**
 * {@link usePopover} as a component, for a popover that is not already a
 * component of its own. Opening re-renders this root rather than the caller.
 */
export function Popover(props: PopoverProps): FigNode {
  return props.children(usePopover(props));
}
