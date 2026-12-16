import type { FigNode } from "@bgub/fig";
import { cn, type ElementProps } from "../../lib/utils.ts";

export interface ProgressProps extends ElementProps<"div"> {
  value?: number;
  max?: number;
}

export function Progress({
  value = 0,
  max = 100,
  class: className,
  ...props
}: ProgressProps): FigNode {
  const clamped = Math.min(max, Math.max(0, value));
  const pct = max > 0 ? (clamped / max) * 100 : 0;

  return (
    <div
      aria-valuemax={max}
      aria-valuemin={0}
      aria-valuenow={clamped}
      class={cn(
        "bg-primary/20 relative h-2 w-full overflow-hidden rounded-full",
        className,
      )}
      data-slot="progress"
      role="progressbar"
      {...props}
    >
      <div
        class="bg-primary h-full w-full flex-1 transition-all"
        data-slot="progress-indicator"
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    </div>
  );
}
