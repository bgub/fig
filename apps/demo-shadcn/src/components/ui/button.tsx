import type { FigNode } from "@bgub/fig";
import { type ClassValue, cn, type ElementProps } from "../../lib/utils.ts";

export type ButtonVariant =
  | "default"
  | "destructive"
  | "outline"
  | "secondary"
  | "ghost"
  | "link";

export type ButtonSize =
  | "default"
  | "xs"
  | "sm"
  | "lg"
  | "icon"
  | "icon-xs"
  | "icon-sm"
  | "icon-lg";

const BASE =
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
  destructive:
    "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
  outline:
    "border-border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
  secondary:
    "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary/80",
  ghost:
    "hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground dark:hover:bg-accent/50",
  link: "text-primary underline-offset-4 hover:underline",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  default: "h-9 gap-1.5 px-2.5 has-[>svg]:px-2",
  xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
  sm: "h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 has-[>svg]:px-2",
  lg: "h-10 gap-1.5 px-4 has-[>svg]:px-3",
  icon: "size-9",
  "icon-xs":
    "size-6 rounded-[min(var(--radius-md),8px)] [&_svg:not([class*='size-'])]:size-3",
  "icon-sm": "size-8 rounded-[min(var(--radius-md),10px)]",
  "icon-lg": "size-10",
};

export function buttonVariants(options?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  class?: ClassValue;
}): string {
  const variant = options?.variant ?? "default";
  const size = options?.size ?? "default";
  return cn(BASE, VARIANT_CLASSES[variant], SIZE_CLASSES[size], options?.class);
}

export interface ButtonProps extends ElementProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  class: className,
  variant = "default",
  size = "default",
  type = "button",
  ...props
}: ButtonProps): FigNode {
  return (
    <button
      class={buttonVariants({ variant, size, class: className })}
      data-size={size}
      data-slot="button"
      data-variant={variant}
      type={type}
      {...props}
    />
  );
}
