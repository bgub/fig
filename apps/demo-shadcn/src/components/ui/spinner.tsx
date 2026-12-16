import type { FigNode } from "@bgub/fig";
import { type IconProps, Loader2Icon } from "../icons.tsx";
import { cn } from "../../lib/utils.ts";

export function Spinner({ class: className, ...props }: IconProps): FigNode {
  return (
    <Loader2Icon
      aria-hidden={undefined}
      aria-label="Loading"
      class={cn("size-4 animate-spin", className)}
      data-slot="spinner"
      role="status"
      {...props}
    />
  );
}
