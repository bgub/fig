import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn, type ElementProps } from "../../lib/utils.ts";

export function ItemGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("group/item-group flex flex-col", className)}
      data-slot="item-group"
      role="list"
      {...props}
    />
  );
}

export function ItemSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("bg-border my-0 h-px w-full", className)}
      data-slot="item-separator"
      role="separator"
      {...props}
    />
  );
}

export type ItemVariant = "default" | "outline" | "muted";
export type ItemSize = "default" | "sm";

const ITEM_VARIANTS: Record<ItemVariant, string> = {
  default: "bg-transparent",
  muted: "bg-muted/50",
  outline: "border-border",
};

const ITEM_SIZES: Record<ItemSize, string> = {
  default: "p-4 gap-4",
  sm: "py-3 px-4 gap-2.5",
};

export interface ItemProps extends ElementProps<"div"> {
  variant?: ItemVariant;
  size?: ItemSize;
}

export function Item({
  variant = "default",
  size = "default",
  class: className,
  ...props
}: ItemProps): FigNode {
  return (
    <div
      class={cn(
        "group/item flex flex-wrap items-center rounded-md border border-transparent text-sm transition-colors duration-100 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        ITEM_VARIANTS[variant],
        ITEM_SIZES[size],
        className,
      )}
      data-size={size}
      data-slot="item"
      data-variant={variant}
      role="listitem"
      {...props}
    />
  );
}

export interface ItemMediaProps extends ElementProps<"div"> {
  variant?: "default" | "icon" | "image";
}

export function ItemMedia({
  variant = "default",
  class: className,
  ...props
}: ItemMediaProps): FigNode {
  return (
    <div
      class={cn(
        "flex shrink-0 items-center justify-center gap-2 [&_svg]:pointer-events-none",
        variant === "icon" &&
          "size-8 border rounded-sm bg-muted [&_svg:not([class*='size-'])]:size-4",
        variant === "image" &&
          "size-10 rounded-sm overflow-hidden [&_img]:size-full [&_img]:object-cover",
        className,
      )}
      data-slot="item-media"
      data-variant={variant}
      {...props}
    />
  );
}

export function ItemContent({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-1 flex-col gap-1", className)}
      data-slot="item-content"
      {...props}
    />
  );
}

export function ItemTitle({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "flex w-fit items-center gap-2 text-sm leading-snug font-medium",
        className,
      )}
      data-slot="item-title"
      {...props}
    />
  );
}

export function ItemDescription({
  class: className,
  ...props
}: HostIntrinsicElements["p"]): FigNode {
  return (
    <p
      class={cn(
        "text-muted-foreground line-clamp-2 text-sm leading-normal font-normal text-balance",
        className,
      )}
      data-slot="item-description"
      {...props}
    />
  );
}

export function ItemActions({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex items-center gap-2", className)}
      data-slot="item-actions"
      {...props}
    />
  );
}
