import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn } from "../../lib/utils.ts";

export function Card({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm",
        className,
      )}
      data-slot="card"
      {...props}
    />
  );
}

export function CardHeader({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className,
      )}
      data-slot="card-header"
      {...props}
    />
  );
}

export function CardTitle({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("leading-none font-semibold", className)}
      data-slot="card-title"
      {...props}
    />
  );
}

export function CardDescription({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("text-muted-foreground text-sm", className)}
      data-slot="card-description"
      {...props}
    />
  );
}

export function CardAction({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      data-slot="card-action"
      {...props}
    />
  );
}

export function CardContent({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div class={cn("px-6", className)} data-slot="card-content" {...props} />
  );
}

export function CardFooter({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex items-center px-6 [.border-t]:pt-6", className)}
      data-slot="card-footer"
      {...props}
    />
  );
}
