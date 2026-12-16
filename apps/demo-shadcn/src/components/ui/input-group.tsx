import type { FigNode } from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import { cn, type ElementProps } from "../../lib/utils.ts";
import { Button, type ButtonProps } from "./button.tsx";
import { Input, type InputProps } from "./input.tsx";
import { Textarea, type TextareaProps } from "./textarea.tsx";

export function InputGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "group/input-group border-input dark:bg-input/30 relative flex h-9 w-full min-w-0 items-center rounded-md border shadow-xs transition-[color,box-shadow] outline-none has-[>textarea]:h-auto has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=inline-start]]:[&>input]:pl-1.5 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[data-slot=input-group-control]:focus-visible]:ring-[3px] has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[[data-slot][aria-invalid=true]]:ring-[3px] dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40",
        className,
      )}
      data-slot="input-group"
      role="group"
      {...props}
    />
  );
}

export interface InputGroupAddonProps extends ElementProps<"div"> {
  align?: "inline-start" | "inline-end" | "block-start" | "block-end";
}

/** Clicking an addon (but not a button inside it) focuses the control. */
const focusControl = on("mousedown", (event) => {
  const target = event.target as Element;
  if (target.closest("button, a, input, textarea, select")) return;
  const control = (event.currentTarget as Element)
    .closest("[data-slot=input-group]")
    ?.querySelector<HTMLElement>("[data-slot=input-group-control]");
  if (!control) return;
  event.preventDefault();
  control.focus();
});

export function InputGroupAddon({
  align = "inline-start",
  class: className,
  mix,
  ...props
}: InputGroupAddonProps): FigNode {
  return (
    <div
      class={cn(
        "text-muted-foreground flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
        align === "inline-start" &&
          "order-first pl-2.5 has-[>button]:ml-[-0.25rem] has-[>kbd]:ml-[-0.15rem]",
        align === "inline-end" &&
          "order-last pr-2.5 has-[>button]:mr-[-0.25rem] has-[>kbd]:mr-[-0.15rem]",
        align === "block-start" &&
          "order-first w-full justify-start px-2.5 pt-2.5 [.border-b]:pb-2.5",
        align === "block-end" &&
          "order-last w-full justify-start px-2.5 pb-2.5 [.border-t]:pt-2.5",
        className,
      )}
      data-align={align}
      data-slot="input-group-addon"
      mix={[focusControl, mix]}
      {...props}
    />
  );
}

export function InputGroupButton({
  size = "xs",
  variant = "ghost",
  class: className,
  ...props
}: ButtonProps): FigNode {
  return (
    <Button
      class={cn("shadow-none", className)}
      size={size}
      variant={variant}
      {...props}
    />
  );
}

export function InputGroupText({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      class={cn(
        "text-muted-foreground flex items-center gap-2 text-sm [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      data-slot="input-group-text"
      {...props}
    />
  );
}

export function InputGroupInput({
  class: className,
  ...props
}: InputProps): FigNode {
  return (
    <Input
      class={cn(
        "flex-1 rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent",
        className,
      )}
      data-slot="input-group-control"
      {...props}
    />
  );
}

export function InputGroupTextarea({
  class: className,
  ...props
}: TextareaProps): FigNode {
  return (
    <Textarea
      class={cn(
        "flex-1 resize-none rounded-none border-0 bg-transparent py-2.5 shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent",
        className,
      )}
      data-slot="input-group-control"
      {...props}
    />
  );
}
