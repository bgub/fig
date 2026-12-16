import {
  createContext,
  type FigNode,
  readContext,
  useMemo,
  useReactive,
  useStableEvent,
} from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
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
import { cn } from "../../lib/utils.ts";

interface HoverCardContextValue {
  popover: PopoverParts;
  position: PopupPositionParts;
  scheduleOpen: () => void;
  scheduleClose: () => void;
  cancelTimers: () => void;
}

const HoverCardContext = createContext<HoverCardContextValue | null>(null);

function useHoverCardContext(): HoverCardContextValue {
  const ctx = readContext(HoverCardContext);
  if (!ctx) {
    throw new Error("HoverCard parts must be rendered inside <HoverCard>.");
  }
  return ctx;
}

export interface HoverCardProps
  extends PopoverOptions, Omit<PopupPositionOptions, "open"> {
  openDelay?: number;
  closeDelay?: number;
  children?: FigNode;
}

export function HoverCard({
  openDelay = 300,
  closeDelay = 180,
  side = "bottom",
  align = "center",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  children,
  ...options
}: HoverCardProps): FigNode {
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

  const timers = useMemo(
    () => ({
      closeId: undefined as ReturnType<typeof setTimeout> | undefined,
      openId: undefined as ReturnType<typeof setTimeout> | undefined,
    }),
    [],
  );

  const cancelTimers = useStableEvent(() => {
    if (timers.openId !== undefined) {
      clearTimeout(timers.openId);
      timers.openId = undefined;
    }
    if (timers.closeId !== undefined) {
      clearTimeout(timers.closeId);
      timers.closeId = undefined;
    }
  });

  useReactive((signal) => {
    signal.addEventListener("abort", () => cancelTimers(), { once: true });
  }, []);

  const scheduleOpen = useStableEvent(() => {
    if (timers.closeId !== undefined) {
      clearTimeout(timers.closeId);
      timers.closeId = undefined;
    }
    if (popover.open || timers.openId !== undefined) return;
    timers.openId = setTimeout(() => {
      timers.openId = undefined;
      popover.setOpen(true);
    }, openDelay);
  });

  const scheduleClose = useStableEvent(() => {
    if (timers.openId !== undefined) {
      clearTimeout(timers.openId);
      timers.openId = undefined;
    }
    if (!popover.open || timers.closeId !== undefined) return;
    timers.closeId = setTimeout(() => {
      timers.closeId = undefined;
      popover.setOpen(false);
    }, closeDelay);
  });

  return (
    <HoverCardContext
      value={{ cancelTimers, popover, position, scheduleClose, scheduleOpen }}
    >
      {children}
    </HoverCardContext>
  );
}

export type HoverCardTriggerProps = HostIntrinsicElements["button"];

export function HoverCardTrigger({
  class: className,
  mix,
  type = "button",
  ...props
}: HoverCardTriggerProps): FigNode {
  const { popover, position, scheduleOpen, scheduleClose } =
    useHoverCardContext();

  return (
    <button
      class={className}
      data-slot="hover-card-trigger"
      data-state={popover.open ? "open" : "closed"}
      mix={[
        popover.trigger(),
        position.anchor(),
        on("pointerenter", (event) => {
          if (event.pointerType === "mouse") scheduleOpen();
        }),
        on("pointerleave", (event) => {
          if (event.pointerType === "mouse") scheduleClose();
        }),
        on("focusin", () => scheduleOpen()),
        on("focusout", () => scheduleClose()),
        mix,
      ]}
      type={type}
      {...props}
    />
  );
}

export type HoverCardContentProps = HostIntrinsicElements["div"];

export function HoverCardContent({
  class: className,
  mix,
  children,
  ...props
}: HoverCardContentProps): FigNode {
  const { popover, position, cancelTimers, scheduleClose } =
    useHoverCardContext();

  return (
    <div
      class="fig-popup z-50"
      data-slot="hover-card-positioner"
      data-state={popover.open ? "open" : "closed"}
      mix={[
        popover.popover(),
        position.popup(),
        on("pointerenter", () => cancelTimers()),
        on("pointerleave", (event) => {
          if (event.pointerType === "mouse") scheduleClose();
        }),
        on("focusin", () => cancelTimers()),
        on("focusout", () => scheduleClose()),
        mix,
      ]}
      {...props}
    >
      <div
        class={cn(
          "fig-popup-surface w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden",
          className,
        )}
        data-slot="hover-card-content"
      >
        {children}
      </div>
    </div>
  );
}
