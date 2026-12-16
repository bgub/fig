import type { FigNode } from "@bgub/fig";
import { type ClassValue, cn, type ElementProps } from "../../lib/utils.ts";

export type BadgeVariant =
  | "default"
  | "secondary"
  | "destructive"
  | "outline"
  | "ghost";

const BASE =
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-primary text-primary-foreground [a&]:hover:bg-primary/90",
  destructive:
    "bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a&]:hover:bg-destructive/20",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  outline:
    "border-border text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
  secondary:
    "bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90",
};

export function badgeVariants(options?: {
  variant?: BadgeVariant;
  class?: ClassValue;
}): string {
  return cn(
    BASE,
    VARIANT_CLASSES[options?.variant ?? "default"],
    options?.class,
  );
}

export interface BadgeProps extends ElementProps<"span"> {
  variant?: BadgeVariant;
}

export function Badge({
  variant = "default",
  class: className,
  ...props
}: BadgeProps): FigNode {
  return (
    <span
      class={badgeVariants({ class: className, variant })}
      data-slot="badge"
      data-variant={variant}
      {...props}
    />
  );
}
