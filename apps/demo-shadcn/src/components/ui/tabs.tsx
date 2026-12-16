import { createContext, type FigNode, readContext } from "@bgub/fig";
import {
  type TabsListOptions,
  type TabsOptions,
  type TabsOrientation,
  type TabsParts,
  useTabs,
} from "@bgub/fig-headless/tabs";
import { cn, type ElementProps } from "../../lib/utils.ts";

interface TabsContextValue {
  tabs: TabsParts<string>;
  orientation: TabsOrientation;
}

const TabsContext = createContext<TabsContextValue | null>(null);
const TabsListVariantContext = createContext<"default" | "line">("default");

function useTabsContext(): TabsContextValue {
  const ctx = readContext(TabsContext);
  if (!ctx) {
    throw new Error("Tabs parts must be rendered inside <Tabs>.");
  }
  return ctx;
}

export interface TabsProps
  extends
    Omit<ElementProps<"div">, "defaultValue" | "value">,
    TabsOptions<string> {}

export function Tabs({
  value,
  defaultValue,
  orientation = "horizontal",
  onValueChange,
  class: className,
  children,
  ...props
}: TabsProps): FigNode {
  const tabs = useTabs<string>({
    defaultValue,
    onValueChange,
    orientation,
    value,
  });

  return (
    <TabsContext value={{ orientation, tabs }}>
      <div
        class={cn(
          "group/tabs flex gap-2",
          orientation === "vertical" ? "flex-row" : "flex-col",
          className,
        )}
        data-orientation={orientation}
        data-slot="tabs"
        {...props}
      >
        {children}
      </div>
    </TabsContext>
  );
}

export interface TabsListProps extends ElementProps<"div">, TabsListOptions {
  variant?: "default" | "line";
}

export function TabsList({
  variant = "default",
  activateOnFocus = true,
  loopFocus = true,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  class: className,
  mix,
  children,
  ...props
}: TabsListProps): FigNode {
  const { tabs, orientation } = useTabsContext();

  return (
    <TabsListVariantContext value={variant}>
      <div
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : "Tabs")}
        aria-labelledby={ariaLabelledBy}
        class={cn(
          "group/tabs-list inline-flex w-fit items-center justify-center text-muted-foreground",
          orientation === "vertical" ? "h-fit flex-col" : "h-9",
          variant === "default"
            ? "rounded-lg bg-muted p-[3px]"
            : "gap-1 rounded-none bg-transparent p-0 border-b border-border",
          className,
        )}
        data-slot="tabs-list"
        data-variant={variant}
        mix={[tabs.list({ activateOnFocus, loopFocus }), mix]}
        {...props}
      >
        {children}
      </div>
    </TabsListVariantContext>
  );
}

export interface TabsTriggerProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value: string;
}

export function TabsTrigger({
  value,
  disabled,
  class: className,
  mix,
  children,
  ...props
}: TabsTriggerProps): FigNode {
  const { tabs, orientation } = useTabsContext();
  const variant = readContext(TabsListVariantContext);
  const active = tabs.value === value;

  return (
    <button
      class={cn(
        "relative inline-flex items-center justify-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all outline-none cursor-pointer hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        orientation === "vertical"
          ? "w-full justify-start"
          : "h-[calc(100%-1px)] flex-1",
        variant === "default"
          ? "data-[active]:bg-background data-[active]:text-foreground data-[active]:shadow-sm dark:data-[active]:border-input dark:data-[active]:bg-input/30 dark:data-[active]:text-foreground"
          : "rounded-none bg-transparent pb-2 data-[active]:text-foreground after:absolute after:bg-foreground after:opacity-0 after:transition-opacity data-[active]:after:opacity-100 " +
              (orientation === "vertical"
                ? "after:inset-y-0 after:-right-1 after:w-0.5"
                : "after:inset-x-0 after:-bottom-px after:h-0.5"),
        className,
      )}
      data-slot="tabs-trigger"
      data-state={active ? "active" : "inactive"}
      disabled={disabled}
      mix={[tabs.tab(value, { disabled: Boolean(disabled) }), mix]}
      {...props}
    >
      {children}
    </button>
  );
}

export interface TabsContentProps extends ElementProps<"div"> {
  value: string;
}

export function TabsContent({
  value,
  class: className,
  mix,
  ...props
}: TabsContentProps): FigNode {
  const { tabs } = useTabsContext();
  const active = tabs.value === value;

  return (
    <div
      class={cn("flex-1 text-sm outline-none", !active && "hidden", className)}
      data-slot="tabs-content"
      data-state={active ? "active" : "inactive"}
      mix={[tabs.panel(value), mix]}
      {...props}
    />
  );
}
