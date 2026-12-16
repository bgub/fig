import type { FigNode } from "@bgub/fig";
import { type CheckboxOptions, useCheckbox } from "@bgub/fig-headless/checkbox";
import { CheckIcon, MinusIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

export interface CheckboxProps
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
    CheckboxOptions {
  connectField?: boolean;
}

export function Checkbox({
  checked,
  defaultChecked,
  disabled,
  indeterminate,
  name,
  onCheckedChange,
  readOnly,
  required,
  value,
  connectField = true,
  class: className,
  mix,
  ...props
}: CheckboxProps): FigNode {
  const field = connectField ? useFieldContext() : null;
  const checkbox = useCheckbox({
    checked,
    defaultChecked,
    disabled,
    indeterminate,
    name,
    onCheckedChange,
    readOnly,
    required,
    value,
  });

  return (
    <span
      class="relative inline-flex size-4 shrink-0 items-center justify-center align-middle"
      data-slot="checkbox-wrapper"
    >
      <input
        class={cn(
          "peer appearance-none size-4 shrink-0 rounded-[4px] border border-input bg-background shadow-xs transition-shadow outline-none cursor-pointer dark:bg-input/30 checked:bg-primary checked:border-primary dark:checked:bg-primary data-[indeterminate]:bg-primary data-[indeterminate]:border-primary dark:data-[indeterminate]:bg-primary focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        data-slot="checkbox"
        data-state={
          indeterminate
            ? "indeterminate"
            : checkbox.checked
              ? "checked"
              : "unchecked"
        }
        mix={[field?.control(), checkbox.control(), mix]}
        {...props}
      />
      {indeterminate ? (
        <MinusIcon
          class="pointer-events-none absolute size-3 text-primary-foreground"
          stroke-width="2.5"
        />
      ) : (
        <CheckIcon
          class="pointer-events-none absolute size-3.5 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100"
          stroke-width="2.5"
        />
      )}
    </span>
  );
}
