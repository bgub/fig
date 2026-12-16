import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type NumberFieldOptions,
  type NumberFieldParts,
  useNumberField,
} from "@bgub/fig-headless/number-field";
import { MinusIcon, PlusIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

const NumberFieldContext = createContext<NumberFieldParts | null>(null);

function useNumberFieldContext(): NumberFieldParts {
  const ctx = readContext(NumberFieldContext);
  if (!ctx) {
    throw new Error("NumberField parts must be rendered inside <NumberField>.");
  }
  return ctx;
}

export interface NumberFieldProps
  extends
    Omit<ElementProps<"div">, "defaultValue" | "value">,
    NumberFieldOptions {
  numberField?: NumberFieldParts;
}

export function NumberField({
  numberField: external,
  value,
  defaultValue,
  name,
  min,
  max,
  step,
  largeStep,
  allowOutOfRange,
  snapOnStep,
  disabled,
  readOnly,
  required,
  onValueChange,
  class: className,
  children,
  ...props
}: NumberFieldProps): FigNode {
  const internal = useNumberField({
    allowOutOfRange,
    defaultValue,
    disabled,
    largeStep,
    max,
    min,
    name,
    onValueChange,
    readOnly,
    required,
    snapOnStep,
    step,
    value,
  });
  const parts = external ?? internal;

  return (
    <NumberFieldContext value={parts}>
      <div
        class={cn("inline-flex flex-col gap-1.5", className)}
        data-slot="number-field"
        {...props}
      >
        {children ?? (
          <NumberFieldGroup>
            <NumberFieldDecrement />
            <NumberFieldInput />
            <NumberFieldIncrement />
          </NumberFieldGroup>
        )}
      </div>
    </NumberFieldContext>
  );
}

export function NumberFieldGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        // `w-fit` keeps a flex-column parent from stretching the border past
        // the stepper; pass `w-full` and the input grows to fill instead.
        "border-input focus-within:border-ring focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive/20 has-[[aria-invalid=true]]:ring-[3px] dark:bg-input/30 inline-flex h-9 w-fit items-center overflow-hidden rounded-md border bg-transparent shadow-xs transition-[color,box-shadow] focus-within:ring-[3px]",
        className,
      )}
      data-slot="number-field-group"
      {...props}
    />
  );
}

export interface NumberFieldInputProps extends Omit<
  ElementProps<"input">,
  "type" | "value" | "defaultValue"
> {
  connectField?: boolean;
}

export function NumberFieldInput({
  connectField = true,
  class: className,
  mix,
  ...props
}: NumberFieldInputProps): FigNode {
  const formField = connectField ? useFieldContext() : null;
  const field = useNumberFieldContext();
  return (
    <input
      class={cn(
        "fig-number-input h-full w-20 min-w-0 flex-1 bg-transparent px-2.5 py-1 text-center text-sm tabular-nums outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      data-slot="number-field-input"
      mix={[formField?.control(), field.input(), mix]}
      {...props}
    />
  );
}

export type NumberFieldDecrementProps = HostIntrinsicElements["button"];

export function NumberFieldDecrement({
  "aria-label": ariaLabel = "Decrease",
  class: className,
  mix,
  children,
  ...props
}: NumberFieldDecrementProps): FigNode {
  const field = useNumberFieldContext();
  return (
    <button
      aria-label={ariaLabel}
      class={cn(
        "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground inline-flex h-full w-9 shrink-0 items-center justify-center border-r transition-colors outline-none cursor-pointer disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        className,
      )}
      data-slot="number-field-decrement"
      mix={[field.decrement(), mix]}
      {...props}
    >
      {children ?? <MinusIcon class="size-3.5" />}
    </button>
  );
}

export type NumberFieldIncrementProps = HostIntrinsicElements["button"];

export function NumberFieldIncrement({
  "aria-label": ariaLabel = "Increase",
  class: className,
  mix,
  children,
  ...props
}: NumberFieldIncrementProps): FigNode {
  const field = useNumberFieldContext();
  return (
    <button
      aria-label={ariaLabel}
      class={cn(
        "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground inline-flex h-full w-9 shrink-0 items-center justify-center border-l transition-colors outline-none cursor-pointer disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        className,
      )}
      data-slot="number-field-increment"
      mix={[field.increment(), mix]}
      {...props}
    >
      {children ?? <PlusIcon class="size-3.5" />}
    </button>
  );
}
