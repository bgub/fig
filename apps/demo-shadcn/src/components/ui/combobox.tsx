import {
  type FigNode,
  type MixinInput,
  useCallback,
  useMemo,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type ComboboxOptions,
  type MultipleComboboxOptions,
  useCombobox,
} from "@bgub/fig-headless/combobox";
import { usePopupPosition } from "@bgub/fig-headless/popup/position";
import { CheckIcon, ChevronDownIcon, XIcon } from "../icons.tsx";
import { cn } from "../../lib/utils.ts";

export interface ComboboxOptionItem {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly keywords?: readonly string[];
}

function matchesQuery(item: ComboboxOptionItem, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  if (item.label.toLowerCase().includes(normalized)) return true;
  if (item.value.toLowerCase().includes(normalized)) return true;
  return (
    item.keywords?.some((kw) => kw.toLowerCase().includes(normalized)) ?? false
  );
}

function isTyping(event: Event | null): boolean {
  return event?.type === "input";
}

/** Holds the committed input element so wrappers can return focus to it. */
function useInputHandle() {
  const handle = useMemo(
    () => ({
      el: null as HTMLInputElement | null,
      wasOpen: null as boolean | null,
    }),
    [],
  );
  const bind = useCallback(
    (el: HTMLInputElement, signal: AbortSignal): undefined => {
      handle.el = el;
      signal.addEventListener(
        "abort",
        () => {
          if (handle.el === el) handle.el = null;
        },
        { once: true },
      );
      return undefined;
    },
    [handle],
  );
  return { bind, handle };
}

const keepInputFocus = on("mousedown", (event) => event.preventDefault());

const ANCHOR_CLASS =
  "border-input focus-within:border-ring focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive/20 dark:has-[[aria-invalid=true]]:ring-destructive/40 dark:bg-input/30 flex w-full items-center rounded-md border bg-transparent text-sm shadow-xs transition-[color,box-shadow] focus-within:ring-[3px] has-[[aria-invalid=true]]:ring-[3px]";

const CONTENT_CLASS =
  "fig-popup-surface max-h-[min(16rem,var(--available-height,16rem))] overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md";

const ITEM_CLASS =
  "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-left text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export interface ComboboxProps extends Omit<
  ComboboxOptions<string>,
  "multiple" | "id"
> {
  items: readonly ComboboxOptionItem[];
  placeholder?: string;
  emptyText?: string;
  /** Id of the text input, for `<Label for>`. */
  id?: string;
  "aria-label"?: string;
  class?: string;
  inputClass?: string;
  mix?: MixinInput;
}

export function Combobox({
  items,
  placeholder = "Search...",
  emptyText = "No results found.",
  id,
  "aria-label": ariaLabel,
  class: className,
  inputClass,
  mix,
  name,
  disabled,
  value: controlledValue,
  defaultValue,
  onValueChange,
  inputValue: controlledInput,
  defaultInputValue,
  onInputValueChange,
  onOpenChange,
  ...options
}: ComboboxProps): FigNode {
  const labelOf = (value: string | null): string =>
    value === null
      ? ""
      : (items.find((item) => item.value === value)?.label ?? value);

  const [localValue, setLocalValue] = useState<string | null>(
    defaultValue ?? null,
  );
  const value = controlledValue !== undefined ? controlledValue : localValue;

  // `null` means the input mirrors the selected item's label and the list is
  // unfiltered; a string is what the user typed and filters the list.
  const [query, setQuery] = useState<string | null>(() =>
    defaultInputValue === undefined ||
    defaultInputValue === labelOf(controlledValue ?? defaultValue ?? null)
      ? null
      : defaultInputValue,
  );

  const selectedLabel = labelOf(value);
  const displayed = controlledInput ?? query ?? selectedLabel;
  const filterText =
    controlledInput !== undefined
      ? controlledInput === selectedLabel
        ? ""
        : controlledInput
      : (query ?? "");

  const { bind: bindInput, handle } = useInputHandle();

  const combobox = useCombobox<string>({
    ...options,
    disabled,
    inputValue: displayed,
    name,
    onInputValueChange: (next, details, signal) => {
      setQuery(isTyping(details.event) ? next : null);
      onInputValueChange?.(next, details, signal);
    },
    onOpenChange: (open, details, signal) => {
      // Escape, blur, and selection all close: drop stray filter text and
      // show the committed label again.
      if (!open) setQuery(null);
      onOpenChange?.(open, details, signal);
    },
    onValueChange: (next, details, signal) => {
      // Typing filters; it only clears the selection when the input is empty.
      if (
        next === null &&
        isTyping(details.event) &&
        (details.event?.target as HTMLInputElement | null)?.value !== ""
      ) {
        return;
      }
      if (controlledValue === undefined) setLocalValue(next);
      onValueChange?.(next, details, signal);
    },
    value,
  });
  const position = usePopupPosition({
    align: "start",
    collisionPadding: 8,
    open: combobox.open,
    side: "bottom",
    sideOffset: 4,
  });

  const filtered = items.filter((item) => matchesQuery(item, filterText));

  return (
    <div class={cn("relative w-full max-w-xs", className)} data-slot="combobox">
      <div class={cn(ANCHOR_CLASS, "h-9 px-2.5")} mix={position.anchor()}>
        <input
          aria-label={ariaLabel ?? (id ? undefined : "Combobox")}
          bind={bindInput}
          class={cn(
            "placeholder:text-muted-foreground h-full w-full min-w-0 bg-transparent text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50",
            inputClass,
          )}
          data-slot="combobox-input"
          id={id}
          mix={[combobox.input(), mix]}
          placeholder={placeholder}
        />
        <button
          aria-label={combobox.open ? "Close options" : "Open options"}
          class="text-muted-foreground hover:text-foreground ml-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-xs disabled:pointer-events-none disabled:opacity-50"
          data-slot="combobox-trigger"
          disabled={disabled}
          mix={[
            keepInputFocus,
            on("pointerdown", () => {
              // Light dismiss may close the popup before `click`; remember
              // the state the user saw when they pressed.
              handle.wasOpen = combobox.open;
            }),
            on("click", () => {
              const wasOpen = handle.wasOpen ?? combobox.open;
              handle.wasOpen = null;
              handle.el?.focus({ preventScroll: true });
              combobox.setOpen(!wasOpen);
            }),
          ]}
          tabindex={-1}
          type="button"
        >
          <ChevronDownIcon class="size-4 opacity-50" />
        </button>
      </div>

      <div
        class="fig-popup z-50"
        data-slot="combobox-positioner"
        mix={[combobox.popup(), position.popup()]}
      >
        <div
          class={cn(CONTENT_CLASS, "min-w-[var(--anchor-width,12rem)]")}
          data-slot="combobox-content"
        >
          {filtered.length === 0 ? (
            <div
              class="text-muted-foreground py-6 text-center text-sm"
              data-slot="combobox-empty"
            >
              {emptyText}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                class={ITEM_CLASS}
                data-slot="combobox-item"
                key={item.value}
                mix={combobox.option(item.value, {
                  disabled: item.disabled,
                  textValue: item.label,
                })}
              >
                <span class="truncate">{item.label}</span>
                <span class="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
                  {value === item.value ? <CheckIcon class="size-4" /> : null}
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      {name ? <input mix={combobox.hiddenInput()} /> : null}
    </div>
  );
}

export interface MultiComboboxProps extends Omit<
  MultipleComboboxOptions<string>,
  "multiple" | "id"
> {
  items: readonly ComboboxOptionItem[];
  placeholder?: string;
  emptyText?: string;
  /** Id of the text input, for `<Label for>`. */
  id?: string;
  "aria-label"?: string;
  class?: string;
  mix?: MixinInput;
}

export function MultiCombobox({
  items,
  placeholder = "Add items...",
  emptyText = "No matching items.",
  id,
  "aria-label": ariaLabel,
  class: className,
  mix,
  name,
  disabled,
  ...options
}: MultiComboboxProps): FigNode {
  const combobox = useCombobox<string>({
    ...options,
    disabled,
    multiple: true,
    name,
  });
  const position = usePopupPosition({
    align: "start",
    collisionPadding: 8,
    open: combobox.open,
    side: "bottom",
    sideOffset: 4,
  });
  const { bind: bindInput, handle } = useInputHandle();

  const labelMap = new Map(items.map((item) => [item.value, item.label]));
  const filtered = items.filter((item) =>
    matchesQuery(item, combobox.inputValue),
  );
  const focusInput = (): void => {
    handle.el?.focus({ preventScroll: true });
  };

  return (
    <div
      class={cn("relative w-full max-w-md", className)}
      data-slot="multi-combobox"
    >
      <div
        class={cn(
          ANCHOR_CLASS,
          "min-h-9 cursor-text flex-wrap gap-1.5 px-2.5 py-1.5",
        )}
        data-slot="combobox-chips"
        mix={[
          position.anchor(),
          on("mousedown", (event) => {
            // Clicking the field's padding or gaps focuses the input.
            if (event.target !== event.currentTarget || disabled) return;
            event.preventDefault();
            focusInput();
            combobox.setOpen(true);
          }),
        ]}
      >
        {combobox.value.map((val) => {
          const label = labelMap.get(val) ?? val;
          return (
            <span
              class="inline-flex items-center gap-1 rounded-sm bg-secondary py-0.5 pr-0.5 pl-1.5 text-xs font-medium text-secondary-foreground"
              data-slot="combobox-chip"
              key={val}
            >
              {label}
              <button
                aria-label={`Remove ${label}`}
                class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-4 cursor-pointer items-center justify-center rounded-xs outline-none focus-visible:ring-2"
                data-slot="combobox-chip-remove"
                disabled={disabled}
                mix={[
                  keepInputFocus,
                  on("click", () => {
                    combobox.remove(val);
                    focusInput();
                  }),
                ]}
                type="button"
              >
                <XIcon class="size-3" />
              </button>
            </span>
          );
        })}
        <input
          aria-label={ariaLabel ?? (id ? undefined : "Multi combobox")}
          bind={bindInput}
          class="placeholder:text-muted-foreground min-w-24 flex-1 bg-transparent text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50"
          data-slot="combobox-input"
          id={id}
          mix={[
            on("keydown", (event) => {
              const input = event.currentTarget as HTMLInputElement;
              const last = combobox.value[combobox.value.length - 1];
              if (
                event.key === "Backspace" &&
                !event.defaultPrevented &&
                input.value === "" &&
                input.selectionStart === 0 &&
                last !== undefined
              ) {
                event.preventDefault();
                combobox.remove(last);
              }
            }),
            combobox.input(),
            mix,
          ]}
          placeholder={combobox.value.length === 0 ? placeholder : ""}
        />
      </div>

      <div
        class="fig-popup z-50"
        data-slot="combobox-positioner"
        mix={[combobox.popup(), position.popup()]}
      >
        <div
          class={cn(CONTENT_CLASS, "min-w-[var(--anchor-width,14rem)]")}
          data-slot="combobox-content"
        >
          {filtered.length === 0 ? (
            <div
              class="text-muted-foreground py-6 text-center text-sm"
              data-slot="combobox-empty"
            >
              {emptyText}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                class={ITEM_CLASS}
                data-slot="combobox-item"
                key={item.value}
                mix={combobox.option(item.value, {
                  disabled: item.disabled,
                  textValue: item.label,
                })}
              >
                <span class="truncate">{item.label}</span>
                <span class="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
                  {combobox.value.includes(item.value) ? (
                    <CheckIcon class="size-4" />
                  ) : null}
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      {name
        ? combobox.value.map((val) => (
            <input key={val} mix={combobox.hiddenInput(val)} />
          ))
        : null}
    </div>
  );
}
