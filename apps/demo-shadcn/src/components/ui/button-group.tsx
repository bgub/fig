import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn, type ElementProps } from "../../lib/utils.ts";

export interface ButtonGroupProps extends ElementProps<"div"> {
  orientation?: "horizontal" | "vertical";
}

export function ButtonGroup({
  orientation = "horizontal",
  class: className,
  ...props
}: ButtonGroupProps): FigNode {
  return (
    <div
      class={cn(
        // A segment keeps its trailing corners unless a later sibling is
        // another segment: popup positioners (a DropdownMenuContent rendered
        // inside the group) and slot-less hidden inputs do not count.
        "flex w-fit items-stretch [&>*]:focus-visible:relative [&>*]:focus-visible:z-10",
        orientation === "horizontal"
          ? "[&>*:not(:first-child)]:rounded-l-none [&>*:not(:first-child)]:border-l-0 [&>*:has(~[data-slot]:not([data-slot$=positioner]))]:rounded-r-none"
          : "flex-col [&>*:not(:first-child)]:rounded-t-none [&>*:not(:first-child)]:border-t-0 [&>*:has(~[data-slot]:not([data-slot$=positioner]))]:rounded-b-none",
        className,
      )}
      data-orientation={orientation}
      data-slot="button-group"
      role="group"
      {...props}
    />
  );
}

export function ButtonGroupText({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "bg-muted flex items-center gap-2 rounded-md border px-4 text-sm font-medium shadow-xs [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      data-slot="button-group-text"
      {...props}
    />
  );
}

export interface ButtonGroupSeparatorProps extends ElementProps<"div"> {
  orientation?: "horizontal" | "vertical";
}

export function ButtonGroupSeparator({
  orientation = "vertical",
  class: className,
  ...props
}: ButtonGroupSeparatorProps): FigNode {
  return (
    <div
      aria-orientation={orientation}
      class={cn(
        "bg-input relative !m-0 self-stretch",
        orientation === "vertical" ? "w-px h-auto" : "h-px w-auto",
        className,
      )}
      data-slot="button-group-separator"
      role="separator"
      {...props}
    />
  );
}
