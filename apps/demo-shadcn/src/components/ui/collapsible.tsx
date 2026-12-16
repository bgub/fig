import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type AccordionParts,
  useAccordion,
} from "@bgub/fig-headless/accordion";
import { cn, type ElementProps } from "../../lib/utils.ts";

const ITEM_VALUE = "collapsible-panel";

const CollapsibleContext = createContext<AccordionParts<string> | null>(null);

function useCollapsibleContext(): AccordionParts<string> {
  const ctx = readContext(CollapsibleContext);
  if (!ctx) {
    throw new Error(
      "CollapsibleTrigger and CollapsibleContent must be rendered inside <Collapsible>.",
    );
  }
  return ctx;
}

export interface CollapsibleProps extends ElementProps<"div"> {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Collapsible({
  open,
  defaultOpen = false,
  disabled,
  onOpenChange,
  class: className,
  mix,
  children,
  ...props
}: CollapsibleProps): FigNode {
  const accordion = useAccordion<string>({
    collapsible: true,
    defaultValue: defaultOpen ? [ITEM_VALUE] : [],
    disabled,
    onValueChange: onOpenChange
      ? (values) => onOpenChange(values.includes(ITEM_VALUE))
      : undefined,
    value: open === undefined ? undefined : open ? [ITEM_VALUE] : [],
  });
  const isOpen = accordion.isOpen(ITEM_VALUE);

  return (
    <CollapsibleContext value={accordion}>
      <div
        class={className}
        data-open={isOpen ? "" : undefined}
        data-slot="collapsible"
        data-state={isOpen ? "open" : "closed"}
        mix={[accordion.root(), mix]}
        {...props}
      >
        {children}
      </div>
    </CollapsibleContext>
  );
}

export type CollapsibleTriggerProps = HostIntrinsicElements["button"];

export function CollapsibleTrigger({
  class: className,
  mix,
  ...props
}: CollapsibleTriggerProps): FigNode {
  const accordion = useCollapsibleContext();
  const isOpen = accordion.isOpen(ITEM_VALUE);

  return (
    <button
      class={className}
      data-slot="collapsible-trigger"
      data-state={isOpen ? "open" : "closed"}
      mix={[accordion.trigger(ITEM_VALUE), mix]}
      {...props}
    />
  );
}

export type CollapsibleContentProps = HostIntrinsicElements["div"];

export function CollapsibleContent({
  class: className,
  mix,
  ...props
}: CollapsibleContentProps): FigNode {
  const accordion = useCollapsibleContext();
  const isOpen = accordion.isOpen(ITEM_VALUE);

  return (
    <div
      class={cn(isOpen ? "fig-accordion-panel" : "hidden", className)}
      data-slot="collapsible-content"
      data-state={isOpen ? "open" : "closed"}
      mix={[accordion.panel(ITEM_VALUE), mix]}
      {...props}
    />
  );
}
