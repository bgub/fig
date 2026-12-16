import type { FigNode } from "@bgub/fig";
import { cn, type ElementProps } from "../../lib/utils.ts";

export interface ScrollAreaProps extends ElementProps<"div"> {
  orientation?: "vertical" | "horizontal" | "both";
}

export function ScrollArea({
  orientation = "vertical",
  class: className,
  children,
  ...props
}: ScrollAreaProps): FigNode {
  return (
    <div
      class={cn(
        "fig-scroll-area relative",
        orientation === "vertical" && "overflow-y-auto overflow-x-hidden",
        orientation === "horizontal" && "overflow-x-auto overflow-y-hidden",
        orientation === "both" && "overflow-auto",
        className,
      )}
      data-slot="scroll-area"
      {...props}
    >
      {children}
    </div>
  );
}
