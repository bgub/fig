import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { ChevronRightIcon, MoreHorizontalIcon } from "../icons.tsx";
import { cn } from "../../lib/utils.ts";

export function Breadcrumb({
  ...props
}: HostIntrinsicElements["nav"]): FigNode {
  return <nav aria-label="breadcrumb" data-slot="breadcrumb" {...props} />;
}

export function BreadcrumbList({
  class: className,
  ...props
}: HostIntrinsicElements["ol"]): FigNode {
  return (
    <ol
      class={cn(
        "text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm break-words sm:gap-2.5",
        className,
      )}
      data-slot="breadcrumb-list"
      {...props}
    />
  );
}

export function BreadcrumbItem({
  class: className,
  ...props
}: HostIntrinsicElements["li"]): FigNode {
  return (
    <li
      class={cn("inline-flex items-center gap-1.5", className)}
      data-slot="breadcrumb-item"
      {...props}
    />
  );
}

export function BreadcrumbLink({
  class: className,
  ...props
}: HostIntrinsicElements["a"]): FigNode {
  return (
    <a
      class={cn("hover:text-foreground transition-colors", className)}
      data-slot="breadcrumb-link"
      {...props}
    />
  );
}

export function BreadcrumbPage({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      aria-current="page"
      aria-disabled="true"
      class={cn("text-foreground font-normal", className)}
      data-slot="breadcrumb-page"
      role="link"
      {...props}
    />
  );
}

export function BreadcrumbSeparator({
  children,
  class: className,
  ...props
}: HostIntrinsicElements["li"]): FigNode {
  return (
    <li
      aria-hidden="true"
      class={cn("[&>svg]:size-3.5", className)}
      data-slot="breadcrumb-separator"
      role="presentation"
      {...props}
    >
      {children ?? <ChevronRightIcon />}
    </li>
  );
}

export function BreadcrumbEllipsis({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      aria-hidden="true"
      class={cn("flex size-9 items-center justify-center", className)}
      data-slot="breadcrumb-ellipsis"
      role="presentation"
      {...props}
    >
      <MoreHorizontalIcon class="size-4" />
      <span class="sr-only">More</span>
    </span>
  );
}
