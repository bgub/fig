import type { FigNode } from "@bgub/fig";
import { cn, type ElementProps } from "../../lib/utils.ts";

export interface AspectRatioProps extends ElementProps<"div"> {
  ratio?: number;
}

export function AspectRatio({
  ratio = 1,
  class: className,
  style,
  children,
  ...props
}: AspectRatioProps): FigNode {
  return (
    <div
      class={cn("relative w-full overflow-hidden", className)}
      data-slot="aspect-ratio"
      style={{
        aspectRatio: String(ratio),
        ...(typeof style === "object" && style !== null ? style : {}),
      }}
      {...props}
    >
      {children}
    </div>
  );
}
