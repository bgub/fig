import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn, type ElementProps } from "../../lib/utils.ts";

export type AlertVariant = "default" | "destructive";

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  default: "bg-card text-card-foreground",
  destructive:
    "text-destructive bg-card [&>svg]:text-current *:data-[slot=alert-description]:text-destructive/90",
};

export interface AlertProps extends ElementProps<"div"> {
  variant?: AlertVariant;
}

export function Alert({
  variant = "default",
  class: className,
  ...props
}: AlertProps): FigNode {
  return (
    <div
      class={cn(
        "relative w-full rounded-lg border px-4 py-3 text-sm grid has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
        VARIANT_CLASSES[variant],
        className,
      )}
      data-slot="alert"
      data-variant={variant}
      role="alert"
      {...props}
    />
  );
}

export function AlertTitle({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "col-start-2 line-clamp-1 min-h-4 font-medium tracking-tight",
        className,
      )}
      data-slot="alert-title"
      {...props}
    />
  );
}

export function AlertDescription({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "text-muted-foreground col-start-2 grid justify-items-start gap-1 text-sm [&_p]:leading-relaxed",
        className,
      )}
      data-slot="alert-description"
      {...props}
    />
  );
}
