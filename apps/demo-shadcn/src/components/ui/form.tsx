import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type FormOptions,
  type FormParts,
  useForm,
} from "@bgub/fig-headless/form";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { Button, type ButtonProps } from "./button.tsx";

const FormContext = createContext<FormParts | null>(null);

export function useFormContext(): FormParts | null {
  return readContext(FormContext);
}

export interface FormProps
  extends Omit<ElementProps<"form">, "children">, FormOptions {
  children?: FigNode | ((form: FormParts) => FigNode);
}

export function Form({
  fields,
  validate,
  onSubmit,
  class: className,
  mix,
  children,
  ...props
}: FormProps): FigNode {
  const form = useForm({ fields, onSubmit, validate });

  return (
    <FormContext value={form}>
      <form
        class={cn("space-y-6", className)}
        data-slot="form"
        data-submitting={form.submitting ? "" : undefined}
        mix={[form.root(), mix]}
        {...props}
      >
        {typeof children === "function" ? children(form) : children}
      </form>
    </FormContext>
  );
}

export function FormError({
  class: className,
  children,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  const form = readContext(FormContext);
  const message = children ?? form?.validationMessage;
  if (!message) return null;

  return (
    <div
      class={cn(
        "rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive",
        className,
      )}
      data-slot="form-error"
      role="alert"
      {...props}
    >
      {message}
    </div>
  );
}

export function FormSubmit({
  disabled,
  children = "Submit",
  ...props
}: ButtonProps): FigNode {
  const form = readContext(FormContext);
  return (
    <Button disabled={disabled || form?.submitting} type="submit" {...props}>
      {children}
    </Button>
  );
}
