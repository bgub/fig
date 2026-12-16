import type { FigNode } from "@bgub/fig";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

export interface InputProps extends ElementProps<"input"> {
  /** Automatically bind to enclosing `<Field>` context (default `true`). */
  connectField?: boolean;
}

export function Input({
  class: className,
  type = "text",
  connectField = true,
  mix,
  ...props
}: InputProps): FigNode {
  const field = connectField ? useFieldContext() : null;

  return (
    <input
      class={cn(
        "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input flex h-9 w-full min-w-0 rounded-md border bg-transparent px-2.5 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className,
      )}
      data-slot="input"
      mix={[field?.control(), mix]}
      type={type}
      {...props}
    />
  );
}
