import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn } from "../../lib/utils.ts";

export function Kbd({
  class: className,
  ...props
}: HostIntrinsicElements["kbd"]): FigNode {
  return (
    <kbd
      class={cn(
        "bg-muted text-muted-foreground pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm px-1 font-sans text-xs font-medium select-none [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      data-slot="kbd"
      {...props}
    />
  );
}

export function KbdGroup({
  class: className,
  ...props
}: HostIntrinsicElements["kbd"]): FigNode {
  return (
    <kbd
      class={cn("inline-flex items-center gap-1", className)}
      data-slot="kbd-group"
      {...props}
    />
  );
}
