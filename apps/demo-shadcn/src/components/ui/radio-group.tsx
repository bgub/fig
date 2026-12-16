import { createContext, type FigNode, readContext } from "@bgub/fig";
import {
  type RadioGroupOptions,
  type RadioGroupParts,
  useRadioGroup,
} from "@bgub/fig-headless/radio-group";
import { cn, type ElementProps } from "../../lib/utils.ts";

const RadioGroupContext = createContext<RadioGroupParts<string> | null>(null);

function useRadioGroupContext(): RadioGroupParts<string> {
  const ctx = readContext(RadioGroupContext);
  if (!ctx) {
    throw new Error("RadioGroupItem must be rendered inside <RadioGroup>.");
  }
  return ctx;
}

export interface RadioGroupProps
  extends
    Omit<ElementProps<"div">, "defaultValue" | "value">,
    RadioGroupOptions<string> {}

export function RadioGroup({
  value,
  defaultValue,
  disabled,
  name,
  onValueChange,
  orientation,
  readOnly,
  required,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  class: className,
  mix,
  children,
  ...props
}: RadioGroupProps): FigNode {
  const group = useRadioGroup<string>({
    defaultValue,
    disabled,
    name,
    onValueChange,
    orientation,
    readOnly,
    required,
    value,
  });

  return (
    <RadioGroupContext value={group}>
      <div
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : "Radio group")}
        aria-labelledby={ariaLabelledBy}
        class={cn("grid gap-3", className)}
        data-slot="radio-group"
        mix={[group.root(), mix]}
        {...props}
      >
        {children}
      </div>
    </RadioGroupContext>
  );
}

export interface RadioGroupItemProps extends Omit<
  ElementProps<"input">,
  "checked" | "defaultChecked" | "type" | "value"
> {
  value: string;
}

export function RadioGroupItem({
  value,
  disabled,
  class: className,
  mix,
  ...props
}: RadioGroupItemProps): FigNode {
  const group = useRadioGroupContext();
  const checked = group.value === value;

  return (
    <span
      class="relative inline-flex size-4 shrink-0 items-center justify-center align-middle"
      data-slot="radio-group-item-wrapper"
    >
      <input
        class={cn(
          "peer border-input bg-background text-primary dark:bg-input/30 checked:border-primary checked:bg-primary dark:checked:bg-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 aspect-square size-4 shrink-0 cursor-pointer appearance-none rounded-full border shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] aria-invalid:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        data-slot="radio-group-item"
        data-state={checked ? "checked" : "unchecked"}
        mix={[group.radio(value, { disabled: Boolean(disabled) }), mix]}
        {...props}
      />
      <span
        aria-hidden="true"
        class="bg-primary-foreground pointer-events-none absolute size-2 scale-0 rounded-full transition-transform peer-checked:scale-100"
        data-slot="radio-group-indicator"
      />
    </span>
  );
}
