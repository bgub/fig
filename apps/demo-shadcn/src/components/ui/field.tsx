import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type FieldOptions,
  type FieldParts,
  useField,
} from "@bgub/fig-headless/field";
import { cn, type ElementProps } from "../../lib/utils.ts";

const FieldContext = createContext<FieldParts | null>(null);

export function useFieldContext(): FieldParts | null {
  return readContext(FieldContext);
}

export interface FieldProps extends ElementProps<"div">, FieldOptions {
  /** Optional external `useField()` instance (useful when registering with `useForm({ fields })`). */
  field?: FieldParts;
  orientation?: "vertical" | "horizontal" | "responsive";
}

export function Field({
  field: external,
  validationMode,
  validate,
  disabled,
  invalid,
  required,
  orientation = "vertical",
  class: className,
  children,
  ...props
}: FieldProps): FigNode {
  const internal = useField({
    disabled,
    invalid,
    required,
    validate,
    validationMode,
  });
  const parts = external ?? internal;

  return (
    <FieldContext value={parts}>
      <div
        class={cn(
          "group/field flex w-full gap-2",
          orientation === "vertical" && "flex-col",
          orientation === "horizontal" && "flex-row items-center",
          orientation === "responsive" &&
            "flex-col @md/field-group:flex-row @md/field-group:items-center",
          parts.invalid && "text-destructive",
          className,
        )}
        data-invalid={parts.invalid ? "true" : undefined}
        data-orientation={orientation}
        data-slot="field"
        role="group"
        {...props}
      >
        {children}
      </div>
    </FieldContext>
  );
}

export function FieldSet({
  class: className,
  ...props
}: HostIntrinsicElements["fieldset"]): FigNode {
  return (
    <fieldset
      class={cn("flex flex-col gap-6", className)}
      data-slot="field-set"
      {...props}
    />
  );
}

export interface FieldLegendProps extends ElementProps<"legend"> {
  variant?: "legend" | "label";
}

export function FieldLegend({
  variant = "legend",
  class: className,
  ...props
}: FieldLegendProps): FigNode {
  return (
    <legend
      class={cn(
        "mb-3 font-medium",
        variant === "legend" ? "text-base" : "text-sm",
        className,
      )}
      data-slot="field-legend"
      data-variant={variant}
      {...props}
    />
  );
}

export function FieldGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "group/field-group @container/field-group flex w-full flex-col gap-5",
        className,
      )}
      data-slot="field-group"
      {...props}
    />
  );
}

export function FieldContent({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-1 flex-col gap-1.5 leading-snug", className)}
      data-slot="field-content"
      {...props}
    />
  );
}

export function FieldLabel({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["label"]): FigNode {
  const field = readContext(FieldContext);
  return (
    <label
      class={cn(
        "flex w-fit items-center gap-2 text-sm leading-snug font-medium select-none group-data-[invalid=true]/field:text-destructive",
        className,
      )}
      data-slot="field-label"
      mix={[field?.label(), mix]}
      {...props}
    />
  );
}

export function FieldTitle({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "flex w-fit items-center gap-2 text-sm leading-snug font-medium",
        className,
      )}
      data-slot="field-title"
      {...props}
    />
  );
}

export interface FieldDescriptionProps extends ElementProps<"p"> {
  messageKey?: unknown;
}

export function FieldDescription({
  messageKey,
  class: className,
  mix,
  ...props
}: FieldDescriptionProps): FigNode {
  const field = readContext(FieldContext);
  return (
    <p
      class={cn(
        "text-muted-foreground text-sm leading-normal font-normal",
        className,
      )}
      data-slot="field-description"
      mix={[field?.description(messageKey), mix]}
      {...props}
    />
  );
}

export interface FieldErrorProps extends ElementProps<"p"> {
  messageKey?: unknown;
  errors?: readonly (string | { message?: string } | null | undefined)[];
}

export function FieldError({
  messageKey,
  errors,
  class: className,
  mix,
  children,
  ...props
}: FieldErrorProps): FigNode {
  const field = readContext(FieldContext);
  const messages = errors
    ? errors
        .map((e) => (typeof e === "string" ? e : e?.message))
        .filter((m): m is string => Boolean(m))
    : [];

  const content =
    children ??
    (messages.length > 0 ? messages.join(", ") : field?.validationMessage);

  if (!content) return null;

  return (
    <p
      class={cn("text-destructive text-sm font-normal", className)}
      data-slot="field-error"
      mix={[field?.error(messageKey), mix]}
      role="alert"
      {...props}
    >
      {content}
    </p>
  );
}

export function FieldSeparator({
  children,
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("relative -my-1 flex items-center text-xs", className)}
      data-slot="field-separator"
      {...props}
    >
      <div class="bg-border h-px flex-1" />
      {children ? (
        <span class="bg-background text-muted-foreground px-2">{children}</span>
      ) : null}
      {children ? <div class="bg-border h-px flex-1" /> : null}
    </div>
  );
}
