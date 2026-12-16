import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type PopupPositionOptions,
  type PopupPositionParts,
  usePopupPosition,
} from "@bgub/fig-headless/popup/position";
import {
  type TooltipOptions,
  type TooltipParts,
  useTooltip,
} from "@bgub/fig-headless/tooltip";
import { cn } from "../../lib/utils.ts";

interface TooltipProviderConfig {
  delayDuration: number;
  closeDelay: number;
}

const TooltipProviderContext = createContext<TooltipProviderConfig>({
  closeDelay: 100,
  delayDuration: 250,
});

export interface TooltipProviderProps {
  delayDuration?: number;
  closeDelay?: number;
  children?: FigNode;
}

export function TooltipProvider({
  delayDuration = 250,
  closeDelay = 100,
  children,
}: TooltipProviderProps): FigNode {
  return (
    <TooltipProviderContext value={{ closeDelay, delayDuration }}>
      {children}
    </TooltipProviderContext>
  );
}

interface TooltipContextValue {
  tooltip: TooltipParts;
  position: PopupPositionParts;
}

const TooltipContext = createContext<TooltipContextValue | null>(null);

function useTooltipContext(): TooltipContextValue {
  const ctx = readContext(TooltipContext);
  if (!ctx) {
    throw new Error("Tooltip parts must be rendered inside <Tooltip>.");
  }
  return ctx;
}

export interface TooltipProps
  extends TooltipOptions, Omit<PopupPositionOptions, "open"> {
  children?: FigNode;
}

export function Tooltip({
  delay,
  closeDelay,
  side = "top",
  align = "center",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  children,
  ...options
}: TooltipProps): FigNode {
  const provider = readContext(TooltipProviderContext);
  const tooltip = useTooltip({
    ...options,
    closeDelay: closeDelay ?? provider.closeDelay,
    delay: delay ?? provider.delayDuration,
  });
  const position = usePopupPosition({
    align,
    alignOffset,
    collisionPadding,
    open: tooltip.open,
    side,
    sideOffset,
    trackAnchorAnimation,
  });

  return (
    <TooltipContext value={{ position, tooltip }}>{children}</TooltipContext>
  );
}

export type TooltipTriggerProps = HostIntrinsicElements["button"];

export function TooltipTrigger({
  mix,
  type = "button",
  ...props
}: TooltipTriggerProps): FigNode {
  const { tooltip, position } = useTooltipContext();
  return (
    <button
      data-slot="tooltip-trigger"
      data-state={tooltip.open ? "open" : "closed"}
      mix={[tooltip.trigger(), position.anchor(), mix]}
      type={type}
      {...props}
    />
  );
}

export type TooltipContentProps = HostIntrinsicElements["div"];

export function TooltipContent({
  class: className,
  mix,
  children,
  ...props
}: TooltipContentProps): FigNode {
  const { tooltip, position } = useTooltipContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="tooltip-positioner"
      data-state={tooltip.open ? "open" : "closed"}
      mix={[tooltip.tooltip(), position.popup(), mix]}
      {...props}
    >
      <div
        class={cn(
          "fig-popup-surface w-fit max-w-xs rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background shadow-sm",
          className,
        )}
        data-slot="tooltip-content"
      >
        {children}
      </div>
    </div>
  );
}
