import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { type ClassValue, cn, type ElementProps } from "../../lib/utils.ts";

export type ToggleVariant = "default" | "outline";
export type ToggleSize = "default" | "sm" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium hover:bg-muted hover:text-muted-foreground disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] outline-none transition-[color,box-shadow] whitespace-nowrap cursor-pointer";

const VARIANT_CLASSES: Record<ToggleVariant, string> = {
  default: "bg-transparent",
  outline:
    "border border-input bg-transparent shadow-xs hover:bg-accent hover:text-accent-foreground",
};

const SIZE_CLASSES: Record<ToggleSize, string> = {
  default: "h-9 px-2 min-w-9",
  lg: "h-10 px-2.5 min-w-10",
  sm: "h-8 px-1.5 min-w-8",
};

export function toggleVariants(options?: {
  variant?: ToggleVariant;
  size?: ToggleSize;
  class?: ClassValue;
}): string {
  return cn(
    BASE,
    VARIANT_CLASSES[options?.variant ?? "default"],
    SIZE_CLASSES[options?.size ?? "default"],
    options?.class,
  );
}

export interface ToggleProps extends ElementProps<"button"> {
  variant?: ToggleVariant;
  size?: ToggleSize;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
}

export function Toggle({
  variant = "default",
  size = "default",
  pressed: controlled,
  defaultPressed = false,
  onPressedChange,
  disabled,
  class: className,
  mix,
  type = "button",
  ...props
}: ToggleProps): FigNode {
  const [uncontrolled, setUncontrolled] = useState(defaultPressed);
  const isPressed = controlled !== undefined ? controlled : uncontrolled;

  return (
    <button
      aria-pressed={isPressed ? "true" : "false"}
      class={toggleVariants({ class: className, size, variant })}
      data-slot="toggle"
      data-state={isPressed ? "on" : "off"}
      disabled={disabled}
      mix={[
        on("click", (event) => {
          if (event.defaultPrevented || disabled) return;
          const next = !isPressed;
          if (controlled === undefined) setUncontrolled(next);
          onPressedChange?.(next);
        }),
        mix,
      ]}
      type={type}
      {...props}
    />
  );
}
