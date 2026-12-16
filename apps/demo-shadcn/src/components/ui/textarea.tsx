import type { FigNode } from "@bgub/fig";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

export interface TextareaProps extends ElementProps<"textarea"> {
  connectField?: boolean;
}

export function Textarea({
  class: className,
  connectField = true,
  mix,
  ...props
}: TextareaProps): FigNode {
  const field = connectField ? useFieldContext() : null;

  return (
    <textarea
      class={cn(
        "border-input placeholder:text-muted-foreground dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-2.5 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
      data-slot="textarea"
      mix={[field?.control(), mix]}
      {...props}
    />
  );
}
