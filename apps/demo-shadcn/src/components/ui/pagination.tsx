import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { type ButtonSize, buttonVariants } from "./button.tsx";

export function Pagination({
  class: className,
  ...props
}: HostIntrinsicElements["nav"]): FigNode {
  return (
    <nav
      aria-label="pagination"
      class={cn("mx-auto flex w-full justify-center", className)}
      data-slot="pagination"
      role="navigation"
      {...props}
    />
  );
}

export function PaginationContent({
  class: className,
  ...props
}: HostIntrinsicElements["ul"]): FigNode {
  return (
    <ul
      class={cn("flex flex-row items-center gap-1", className)}
      data-slot="pagination-content"
      {...props}
    />
  );
}

export function PaginationItem(props: HostIntrinsicElements["li"]): FigNode {
  return <li data-slot="pagination-item" {...props} />;
}

export interface PaginationLinkProps extends ElementProps<"a"> {
  isActive?: boolean;
  size?: ButtonSize;
}

export function PaginationLink({
  class: className,
  isActive,
  size = "icon",
  ...props
}: PaginationLinkProps): FigNode {
  return (
    <a
      aria-current={isActive ? "page" : undefined}
      class={buttonVariants({
        class: className,
        size,
        variant: isActive ? "outline" : "ghost",
      })}
      data-active={isActive ? "true" : undefined}
      data-slot="pagination-link"
      {...props}
    />
  );
}

export function PaginationPrevious({
  class: className,
  ...props
}: PaginationLinkProps): FigNode {
  return (
    <PaginationLink
      aria-label="Go to previous page"
      class={cn("gap-1 px-2.5 sm:pl-2.5", className)}
      size="default"
      {...props}
    >
      <ChevronLeftIcon />
      <span class="hidden sm:block">Previous</span>
    </PaginationLink>
  );
}

export function PaginationNext({
  class: className,
  ...props
}: PaginationLinkProps): FigNode {
  return (
    <PaginationLink
      aria-label="Go to next page"
      class={cn("gap-1 px-2.5 sm:pr-2.5", className)}
      size="default"
      {...props}
    >
      <span class="hidden sm:block">Next</span>
      <ChevronRightIcon />
    </PaginationLink>
  );
}

export function PaginationEllipsis({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      aria-hidden="true"
      class={cn("flex size-9 items-center justify-center", className)}
      data-slot="pagination-ellipsis"
      {...props}
    >
      <MoreHorizontalIcon class="size-4" />
      <span class="sr-only">More pages</span>
    </span>
  );
}
