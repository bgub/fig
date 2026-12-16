import { createContext, type FigNode, readContext, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type ToolbarOrientation,
  type ToolbarParts,
  useToolbar,
} from "@bgub/fig-headless/toolbar";
import { cn, type ElementProps } from "../../lib/utils.ts";
import {
  type ToggleSize,
  type ToggleVariant,
  toggleVariants,
} from "./toggle.tsx";

interface ToggleGroupContextValue {
  toolbar: ToolbarParts<string>;
  variant: ToggleVariant;
  size: ToggleSize;
  spacing: number;
  orientation: ToolbarOrientation;
  disabled: boolean;
  isSelected: (value: string) => boolean;
  toggle: (value: string) => void;
}

const ToggleGroupContext = createContext<ToggleGroupContextValue | null>(null);

function useToggleGroupContext(): ToggleGroupContextValue {
  const ctx = readContext(ToggleGroupContext);
  if (!ctx) {
    throw new Error("ToggleGroupItem must be rendered inside <ToggleGroup>.");
  }
  return ctx;
}

export interface ToggleGroupProps extends Omit<
  ElementProps<"div">,
  "defaultValue" | "value"
> {
  type?: "single" | "multiple";
  value?: string | readonly string[];
  defaultValue?: string | readonly string[];
  onValueChange?: (value: string | readonly string[]) => void;
  variant?: ToggleVariant;
  size?: ToggleSize;
  spacing?: number;
  orientation?: ToolbarOrientation;
  disabled?: boolean;
}

function normalizeValues(
  input: string | readonly string[] | undefined,
): readonly string[] {
  if (input === undefined) return [];
  return typeof input === "string" ? (input ? [input] : []) : input;
}

export function ToggleGroup({
  type = "single",
  value,
  defaultValue,
  onValueChange,
  variant = "default",
  size = "default",
  spacing = 0,
  orientation = "horizontal",
  disabled = false,
  "aria-label": ariaLabel = "Toggle group",
  class: className,
  style,
  mix,
  children,
  ...props
}: ToggleGroupProps): FigNode {
  const [uncontrolled, setUncontrolled] = useState<readonly string[]>(() =>
    normalizeValues(defaultValue),
  );
  const current = value !== undefined ? normalizeValues(value) : uncontrolled;
  const toolbar = useToolbar<string>({ loopFocus: true, orientation });

  const toggle = (itemValue: string): void => {
    if (disabled) return;
    let next: readonly string[];
    if (type === "multiple") {
      next = current.includes(itemValue)
        ? current.filter((v) => v !== itemValue)
        : [...current, itemValue];
    } else {
      next = current.includes(itemValue) ? [] : [itemValue];
    }
    if (value === undefined) setUncontrolled(next);
    onValueChange?.(type === "multiple" ? next : (next[0] ?? ""));
  };

  return (
    <ToggleGroupContext
      value={{
        disabled,
        isSelected: (v) => current.includes(v),
        size,
        orientation,
        spacing,
        toggle,
        toolbar,
        variant,
      }}
    >
      <div
        aria-label={ariaLabel}
        class={cn(
          "group/toggle-group inline-flex w-fit items-center rounded-md",
          orientation === "vertical" && "flex-col",
          variant === "outline" && spacing === 0 && "shadow-xs",
          className,
        )}
        data-orientation={orientation}
        data-size={size}
        data-slot="toggle-group"
        data-spacing={spacing}
        data-variant={variant}
        // `spacing` is a Tailwind spacing multiple, like `gap-{n}`.
        style={{
          gap: spacing > 0 ? `calc(var(--spacing) * ${spacing})` : undefined,
          ...(typeof style === "object" && style !== null ? style : {}),
        }}
        mix={[toolbar.root(), mix]}
        {...props}
      >
        {children}
      </div>
    </ToggleGroupContext>
  );
}

export interface ToggleGroupItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value: string;
  variant?: ToggleVariant;
  size?: ToggleSize;
}

export function ToggleGroupItem({
  value,
  variant,
  size,
  disabled,
  class: className,
  mix,
  type = "button",
  ...props
}: ToggleGroupItemProps): FigNode {
  const ctx = useToggleGroupContext();
  const effectiveVariant = variant ?? ctx.variant;
  const effectiveSize = size ?? ctx.size;
  const isDisabled = Boolean(disabled || ctx.disabled);
  const selected = ctx.isSelected(value);

  return (
    <button
      aria-pressed={selected ? "true" : "false"}
      class={cn(
        toggleVariants({ size: effectiveSize, variant: effectiveVariant }),
        "min-w-0 shrink-0 shadow-none focus:z-10 focus-visible:z-10",
        ctx.spacing === 0 &&
          (ctx.orientation === "vertical"
            ? "w-full rounded-none first:rounded-t-md last:rounded-b-md"
            : "rounded-none first:rounded-l-md last:rounded-r-md"),
        ctx.spacing === 0 &&
          effectiveVariant === "outline" &&
          (ctx.orientation === "vertical"
            ? "border-t-0 first:border-t"
            : "border-l-0 first:border-l"),
        className,
      )}
      data-size={effectiveSize}
      data-slot="toggle-group-item"
      data-spacing={ctx.spacing}
      data-state={selected ? "on" : "off"}
      data-variant={effectiveVariant}
      disabled={isDisabled}
      mix={[
        ctx.toolbar.item(value, { disabled: isDisabled }),
        on("click", (event) => {
          if (event.defaultPrevented || isDisabled) return;
          ctx.toggle(value);
        }),
        mix,
      ]}
      type={type}
      {...props}
    />
  );
}
