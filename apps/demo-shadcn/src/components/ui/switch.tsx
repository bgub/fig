import type { FigNode } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { type SwitchOptions, useSwitch } from "@bgub/fig-headless/switch";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

/** Switches toggle on Enter as well as Space (native checkboxes only do Space). */
const toggleOnEnter = on("keydown", (event) => {
  if (event.key !== "Enter" || event.defaultPrevented || event.repeat) return;
  event.preventDefault();
  (event.currentTarget as HTMLInputElement).click();
});

export interface SwitchProps
  extends
    Omit<
      ElementProps<"input">,
      | "checked"
      | "defaultChecked"
      | "disabled"
      | "name"
      | "readOnly"
      | "required"
      | "type"
      | "value"
    >,
    SwitchOptions {
  size?: "default" | "sm";
  connectField?: boolean;
}

export function Switch({
  checked,
  defaultChecked,
  disabled,
  name,
  onCheckedChange,
  readOnly,
  required,
  value,
  size = "default",
  connectField = true,
  class: className,
  mix,
  ...props
}: SwitchProps): FigNode {
  const field = connectField ? useFieldContext() : null;
  const sw = useSwitch({
    checked,
    defaultChecked,
    disabled,
    name,
    onCheckedChange,
    readOnly,
    required,
    value,
  });

  return (
    <span
      class={cn(
        "relative inline-flex shrink-0 items-center align-middle",
        size === "sm" ? "h-3.5 w-6" : "h-[1.15rem] w-8",
      )}
      data-size={size}
      data-slot="switch-wrapper"
    >
      <input
        class={cn(
          "peer bg-input checked:bg-primary dark:bg-input/80 dark:checked:bg-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 shrink-0 cursor-pointer appearance-none rounded-full border border-transparent shadow-xs transition-colors outline-none focus-visible:ring-[3px] aria-invalid:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" ? "h-3.5 w-6" : "h-[1.15rem] w-8",
          className,
        )}
        data-size={size}
        data-slot="switch"
        data-state={sw.checked ? "checked" : "unchecked"}
        mix={[field?.control(), sw.control(), toggleOnEnter, mix]}
        {...props}
      />
      <span
        aria-hidden="true"
        class={cn(
          "pointer-events-none absolute left-0.5 rounded-full bg-background ring-0 transition-transform dark:bg-foreground dark:peer-checked:bg-primary-foreground",
          size === "sm"
            ? "size-3 peer-checked:translate-x-[calc(100%-2px)]"
            : "size-4 peer-checked:translate-x-[calc(100%-2px)]",
        )}
        data-slot="switch-thumb"
      />
    </span>
  );
}
