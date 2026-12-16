import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type PopoverOptions,
  type PopoverParts,
  usePopover,
} from "@bgub/fig-headless/popover";
import {
  type PopupPositionOptions,
  type PopupPositionParts,
  usePopupPosition,
} from "@bgub/fig-headless/popup/position";
import { cn, type ElementProps } from "../../lib/utils.ts";

interface PopoverContextValue {
  popover: PopoverParts;
  position: PopupPositionParts;
}

const PopoverContext = createContext<PopoverContextValue | null>(null);

function usePopoverContext(): PopoverContextValue {
  const ctx = readContext(PopoverContext);
  if (!ctx) {
    throw new Error("Popover parts must be rendered inside <Popover>.");
  }
  return ctx;
}

export interface PopoverProps
  extends PopoverOptions, Omit<PopupPositionOptions, "open"> {
  children?: FigNode;
}

export function Popover({
  side = "bottom",
  align = "center",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  children,
  ...options
}: PopoverProps): FigNode {
  const popover = usePopover(options);
  const position = usePopupPosition({
    align,
    alignOffset,
    collisionPadding,
    open: popover.open,
    side,
    sideOffset,
    trackAnchorAnimation,
  });

  return (
    <PopoverContext value={{ popover, position }}>{children}</PopoverContext>
  );
}

export type PopoverTriggerProps = HostIntrinsicElements["button"];

export function PopoverTrigger({
  mix,
  ...props
}: PopoverTriggerProps): FigNode {
  const { popover, position } = usePopoverContext();
  return (
    <button
      data-slot="popover-trigger"
      data-state={popover.open ? "open" : "closed"}
      mix={[popover.trigger(), position.anchor(), mix]}
      {...props}
    />
  );
}

export interface PopoverContentProps extends ElementProps<"div"> {
  surfaceClass?: string;
}

export function PopoverContent({
  class: className,
  surfaceClass,
  mix,
  children,
  ...props
}: PopoverContentProps): FigNode {
  const { popover, position } = usePopoverContext();

  return (
    <div
      class="fig-popup z-50"
      data-slot="popover-positioner"
      data-state={popover.open ? "open" : "closed"}
      mix={[popover.popover(), position.popup(), mix]}
      {...props}
    >
      <div
        class={cn(
          "fig-popup-surface w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden",
          className,
          surfaceClass,
        )}
        data-slot="popover-content"
      >
        {children}
      </div>
    </div>
  );
}

export function PopoverHeader({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-col gap-1 text-sm", className)}
      data-slot="popover-header"
      {...props}
    />
  );
}

/** Names the surrounding `PopoverContent` dialog via `aria-labelledby`. */
export function PopoverTitle({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["h3"]): FigNode {
  const { popover } = usePopoverContext();
  return (
    <h3
      class={cn("font-medium leading-none", className)}
      data-slot="popover-title"
      mix={[popover.title(), mix]}
      {...props}
    />
  );
}

/** Describes the surrounding `PopoverContent` dialog via `aria-describedby`. */
export function PopoverDescription({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["p"]): FigNode {
  const { popover } = usePopoverContext();
  return (
    <p
      class={cn("text-muted-foreground text-sm", className)}
      data-slot="popover-description"
      mix={[popover.description(), mix]}
      {...props}
    />
  );
}
