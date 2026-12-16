import { createContext, type FigNode, readContext } from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import {
  type PopupPositionOptions,
  type PopupPositionParts,
  usePopupPosition,
} from "@bgub/fig-headless/popup/position";
import {
  type MultipleSelectOptions,
  type MultipleSelectParts,
  type SelectOptions,
  type SelectParts,
  useSelect,
} from "@bgub/fig-headless/select";
import { CheckIcon, ChevronDownIcon, XIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

interface SelectContextValue {
  multiple: boolean;
  open: boolean;
  singleValue: string | null;
  multiValues: readonly string[];
  labels: Readonly<Record<string, string>>;
  select: SelectParts<string> | MultipleSelectParts<string>;
  position: PopupPositionParts;
  remove?: (value: string) => void;
}

const SelectContext = createContext<SelectContextValue | null>(null);

function useSelectContext(): SelectContextValue {
  const ctx = readContext(SelectContext);
  if (!ctx) {
    throw new Error("Select parts must be rendered inside <Select>.");
  }
  return ctx;
}

export interface SelectProps
  extends
    Omit<SelectOptions<string>, "multiple">,
    Omit<PopupPositionOptions, "open"> {
  labels?: Readonly<Record<string, string>>;
  children?: FigNode;
}

export function Select({
  labels = {},
  side = "bottom",
  align = "start",
  sideOffset = 4,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  name,
  children,
  ...options
}: SelectProps): FigNode {
  // shadcn shows the placeholder without a default; an explicit `null`
  // keeps headless from adopting the first option.
  const select = useSelect<string>({
    ...options,
    defaultValue: options.defaultValue ?? null,
    name,
  });
  const position = usePopupPosition({
    align,
    alignOffset,
    collisionPadding,
    open: select.open,
    side,
    sideOffset,
    trackAnchorAnimation,
  });

  return (
    <SelectContext
      value={{
        labels,
        multiValues: select.value !== null ? [select.value] : [],
        multiple: false,
        open: select.open,
        position,
        select,
        singleValue: select.value,
      }}
    >
      {children}
      {name ? <input mix={select.hiddenInput()} /> : null}
    </SelectContext>
  );
}

export interface MultiSelectProps
  extends
    Omit<MultipleSelectOptions<string>, "multiple">,
    Omit<PopupPositionOptions, "open"> {
  labels?: Readonly<Record<string, string>>;
  children?: FigNode;
}

export function MultiSelect({
  labels = {},
  side = "bottom",
  align = "start",
  sideOffset = 4,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  name,
  children,
  ...options
}: MultiSelectProps): FigNode {
  const select = useSelect<string>({ ...options, multiple: true, name });
  const position = usePopupPosition({
    align,
    alignOffset,
    collisionPadding,
    open: select.open,
    side,
    sideOffset,
    trackAnchorAnimation,
  });

  return (
    <SelectContext
      value={{
        labels,
        multiValues: select.value,
        multiple: true,
        open: select.open,
        position,
        remove: (val) => select.remove(val),
        select,
        singleValue: select.value[0] ?? null,
      }}
    >
      {children}
      {name
        ? select.value.map((item) => (
            <input key={item} mix={select.hiddenInput(item)} />
          ))
        : null}
    </SelectContext>
  );
}

export interface SelectTriggerProps extends ElementProps<"button"> {
  size?: "default" | "sm";
}

const TRIGGER_CLASS =
  "border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 dark:bg-input/30 dark:hover:bg-input/50 flex w-fit cursor-pointer items-center justify-between gap-1.5 rounded-md border bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] aria-invalid:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

export function SelectTrigger({
  size = "default",
  class: className,
  mix,
  children,
  ...props
}: SelectTriggerProps): FigNode {
  const { select, position, open, multiple, multiValues, singleValue } =
    useSelectContext();
  const empty = multiple ? multiValues.length === 0 : singleValue === null;

  if (!multiple) {
    return (
      <button
        class={cn(TRIGGER_CLASS, className)}
        data-size={size}
        data-slot="select-trigger"
        data-state={open ? "open" : "closed"}
        mix={[select.trigger(), position.anchor(), mix]}
        {...props}
      >
        {children}
        <ChevronDownIcon class="size-4 opacity-50" />
      </button>
    );
  }

  // Multiple selection: removable chips are real buttons beside the trigger,
  // never nested inside it, so removing one neither opens the list nor
  // breaks the trigger's button semantics.
  return (
    <div
      class={cn(
        "border-input has-[[data-slot=select-trigger]:focus-visible]:border-ring has-[[data-slot=select-trigger]:focus-visible]:ring-ring/50 has-[[data-slot=select-trigger]:focus-visible]:ring-[3px] has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive/20 has-[[aria-invalid=true]]:ring-[3px] dark:bg-input/30 flex w-fit flex-wrap items-center gap-1 rounded-md border bg-transparent py-1 pr-1 pl-1.5 text-sm shadow-xs transition-[color,box-shadow] has-[:disabled]:opacity-50",
        size === "sm" ? "min-h-8" : "min-h-9",
        className,
      )}
      data-size={size}
      data-slot="select-trigger-group"
      mix={position.anchor()}
    >
      <SelectChips />
      <button
        class={cn(
          TRIGGER_CLASS,
          "h-auto min-h-6 flex-1 justify-between border-0 bg-transparent py-0.5 pr-1 shadow-none focus-visible:ring-0 dark:bg-transparent",
          empty ? "pl-1" : "pl-0.5",
        )}
        data-size={size}
        data-slot="select-trigger"
        data-state={open ? "open" : "closed"}
        mix={[select.trigger(), mix]}
        {...props}
      >
        {children}
        <ChevronDownIcon class="ml-auto size-4 opacity-50" />
      </button>
    </div>
  );
}

function SelectChips(): FigNode {
  const { multiValues, labels, remove } = useSelectContext();
  return (
    <>
      {multiValues.map((val) => {
        const label = labels[val] ?? val;
        return (
          <span
            class="bg-secondary text-secondary-foreground inline-flex items-center gap-0.5 rounded-sm py-0.5 pr-0.5 pl-1.5 text-xs font-medium"
            data-slot="select-chip"
            key={val}
          >
            {label}
            {remove ? (
              <button
                aria-label={`Remove ${label}`}
                class="text-muted-foreground hover:bg-muted-foreground/20 hover:text-foreground focus-visible:ring-ring/50 inline-flex size-4 cursor-pointer items-center justify-center rounded-xs outline-none focus-visible:ring-2"
                data-slot="select-chip-remove"
                mix={on("click", () => remove(val))}
                type="button"
              >
                <XIcon class="size-3" />
              </button>
            ) : null}
          </span>
        );
      })}
    </>
  );
}

export interface SelectValueProps {
  placeholder?: string;
  formatValue?: (value: string) => string;
}

export function SelectValue({
  placeholder = "Select an option",
  formatValue,
}: SelectValueProps): FigNode {
  const { multiple, singleValue, multiValues, labels } = useSelectContext();
  const labelOf = (v: string): string =>
    formatValue ? formatValue(v) : (labels[v] ?? v);

  if (multiple) {
    // Chips render beside the trigger; the trigger keeps a textual name.
    return multiValues.length === 0 ? (
      <span data-placeholder="" data-slot="select-value">
        {placeholder}
      </span>
    ) : (
      <span class="sr-only" data-slot="select-value">
        {multiValues.map(labelOf).join(", ")}
      </span>
    );
  }

  if (singleValue === null) {
    return (
      <span data-placeholder="" data-slot="select-value">
        {placeholder}
      </span>
    );
  }

  return (
    <span class="truncate" data-slot="select-value">
      {labelOf(singleValue)}
    </span>
  );
}

export type SelectContentProps = HostIntrinsicElements["div"];

export function SelectContent({
  class: className,
  mix,
  children,
  ...props
}: SelectContentProps): FigNode {
  const { select, position, open } = useSelectContext();

  return (
    <div
      class="fig-popup z-50"
      data-slot="select-positioner"
      data-state={open ? "open" : "closed"}
      mix={[select.popup(), position.popup(), mix]}
      {...props}
    >
      <div
        class={cn(
          "fig-popup-surface min-w-[var(--anchor-width,8rem)] max-h-[min(18rem,var(--available-height,18rem))] overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md",
          className,
        )}
        data-slot="select-content"
      >
        {children}
      </div>
    </div>
  );
}

export function SelectGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("py-0.5", className)}
      data-slot="select-group"
      role="group"
      {...props}
    />
  );
}

export function SelectLabel({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "text-muted-foreground px-2 py-1.5 text-xs font-medium",
        className,
      )}
      data-slot="select-label"
      {...props}
    />
  );
}

export interface SelectItemProps extends Omit<ElementProps<"button">, "value"> {
  value: string;
  textValue?: string;
}

export function SelectItem({
  value,
  textValue,
  disabled,
  class: className,
  mix,
  children,
  ...props
}: SelectItemProps): FigNode {
  const { select, multiple, singleValue, multiValues } = useSelectContext();
  const selected = multiple
    ? multiValues.includes(value)
    : singleValue === value;

  return (
    <button
      class={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-left text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      data-slot="select-item"
      mix={[
        select.option(value, { disabled: Boolean(disabled), textValue }),
        mix,
      ]}
      {...props}
    >
      <span class="truncate">{children}</span>
      <span class="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
        {selected ? <CheckIcon class="size-4" /> : null}
      </span>
    </button>
  );
}

export function SelectSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("bg-border pointer-events-none -mx-1 my-1 h-px", className)}
      data-slot="select-separator"
      role="separator"
      {...props}
    />
  );
}
