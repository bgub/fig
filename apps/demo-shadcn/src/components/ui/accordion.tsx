import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type AccordionOptions,
  type AccordionParts,
  useAccordion,
} from "@bgub/fig-headless/accordion";
import { ChevronDownIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

const AccordionContext = createContext<AccordionParts<string> | null>(null);
const AccordionItemContext = createContext<{
  value: string;
  disabled?: boolean;
} | null>(null);

function useAccordionContext(): AccordionParts<string> {
  const ctx = readContext(AccordionContext);
  if (!ctx) {
    throw new Error("Accordion parts must be rendered inside <Accordion>.");
  }
  return ctx;
}

function useAccordionItemContext(): { value: string; disabled?: boolean } {
  const ctx = readContext(AccordionItemContext);
  if (!ctx) {
    throw new Error(
      "AccordionTrigger and AccordionContent must be rendered inside <AccordionItem>.",
    );
  }
  return ctx;
}

function toArray(
  val: string | readonly string[] | undefined,
): readonly string[] | undefined {
  if (val === undefined) return undefined;
  return typeof val === "string" ? (val ? [val] : []) : val;
}

export interface AccordionProps
  extends
    Omit<ElementProps<"div">, "defaultValue" | "value">,
    Omit<AccordionOptions<string>, "defaultValue" | "value"> {
  type?: "single" | "multiple";
  value?: string | readonly string[];
  defaultValue?: string | readonly string[];
}

export function Accordion({
  type = "single",
  multiple,
  collapsible = true,
  value,
  defaultValue,
  disabled,
  orientation,
  onValueChange,
  class: className,
  mix,
  children,
  ...props
}: AccordionProps): FigNode {
  const accordion = useAccordion<string>({
    collapsible,
    defaultValue: toArray(defaultValue),
    disabled,
    multiple: multiple ?? type === "multiple",
    onValueChange,
    orientation,
    value: toArray(value),
  });

  return (
    <AccordionContext value={accordion}>
      <div
        class={cn("w-full", className)}
        data-slot="accordion"
        mix={[accordion.root(), mix]}
        {...props}
      >
        {children}
      </div>
    </AccordionContext>
  );
}

export interface AccordionItemProps extends ElementProps<"div"> {
  value: string;
  disabled?: boolean;
}

export function AccordionItem({
  value,
  disabled,
  class: className,
  children,
  ...props
}: AccordionItemProps): FigNode {
  const accordion = useAccordionContext();
  const open = accordion.isOpen(value);

  return (
    <AccordionItemContext value={{ value, disabled }}>
      <div
        class={cn("border-b last:border-b-0", className)}
        data-open={open ? "" : undefined}
        data-slot="accordion-item"
        data-state={open ? "open" : "closed"}
        {...props}
      >
        {children}
      </div>
    </AccordionItemContext>
  );
}

export type AccordionTriggerProps = HostIntrinsicElements["button"];

export function AccordionTrigger({
  class: className,
  mix,
  children,
  ...props
}: AccordionTriggerProps): FigNode {
  const accordion = useAccordionContext();
  const { value, disabled } = useAccordionItemContext();
  const open = accordion.isOpen(value);

  return (
    <h3 class="flex" data-slot="accordion-header">
      <button
        class={cn(
          "focus-visible:border-ring focus-visible:ring-ring/50 flex flex-1 cursor-pointer items-start justify-between gap-4 rounded-md py-4 text-left text-sm font-medium transition-all outline-none hover:underline focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&[data-open]>[data-slot=accordion-trigger-icon]]:rotate-180",
          className,
        )}
        data-slot="accordion-trigger"
        data-state={open ? "open" : "closed"}
        mix={[accordion.trigger(value, { disabled }), mix]}
        {...props}
      >
        {children}
        <ChevronDownIcon
          class="text-muted-foreground pointer-events-none size-4 shrink-0 translate-y-0.5 transition-transform duration-200"
          data-slot="accordion-trigger-icon"
        />
      </button>
    </h3>
  );
}

export type AccordionContentProps = HostIntrinsicElements["div"];

export function AccordionContent({
  class: className,
  mix,
  children,
  ...props
}: AccordionContentProps): FigNode {
  const accordion = useAccordionContext();
  const { value } = useAccordionItemContext();
  const open = accordion.isOpen(value);

  return (
    <div
      class={cn(
        "overflow-hidden text-sm",
        open ? "fig-accordion-panel" : "hidden",
      )}
      data-slot="accordion-content"
      data-state={open ? "open" : "closed"}
      mix={[accordion.panel(value), mix]}
      {...props}
    >
      <div class={cn("pt-0 pb-4", className)}>{children}</div>
    </div>
  );
}
