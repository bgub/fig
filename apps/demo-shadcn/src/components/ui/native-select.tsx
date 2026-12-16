import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { ChevronDownIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

export interface NativeSelectProps extends ElementProps<"select"> {
  size?: "sm" | "default";
  connectField?: boolean;
}

export function NativeSelect({
  size = "default",
  connectField = true,
  class: className,
  mix,
  ...props
}: NativeSelectProps): FigNode {
  const field = connectField ? useFieldContext() : null;

  return (
    // Layout classes (width, margins, grid placement) belong on the wrapper;
    // the select always fills it.
    <div
      class={cn(
        "group/native-select relative w-fit has-[select:disabled]:opacity-50",
        className,
      )}
      data-slot="native-select-wrapper"
    >
      <select
        class={cn(
          "border-input placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 dark:hover:bg-input/50 w-full min-w-0 appearance-none rounded-md border bg-transparent py-2 pr-8 pl-2.5 text-sm shadow-xs transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:cursor-not-allowed focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          size === "sm" ? "h-8 py-1" : "h-9",
        )}
        data-size={size}
        data-slot="native-select"
        mix={[field?.control(), mix]}
        {...props}
      />
      <ChevronDownIcon
        aria-hidden="true"
        class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 opacity-50 select-none"
        data-slot="native-select-icon"
      />
    </div>
  );
}

// System colors follow `color-scheme`, so dropdown rows stay legible in dark
// mode on platforms that render <option> with the page's colors.
export function NativeSelectOption({
  class: className,
  ...props
}: HostIntrinsicElements["option"]): FigNode {
  return (
    <option
      class={cn("bg-[color:Canvas] text-[color:CanvasText]", className)}
      data-slot="native-select-option"
      {...props}
    />
  );
}

export function NativeSelectOptGroup({
  class: className,
  ...props
}: HostIntrinsicElements["optgroup"]): FigNode {
  return (
    <optgroup
      class={cn("bg-[color:Canvas] text-[color:CanvasText]", className)}
      data-slot="native-select-optgroup"
      {...props}
    />
  );
}
