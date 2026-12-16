import {
  createContext,
  type FigNode,
  readContext,
  useCallback,
  useMemo,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import { MinusIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

interface InputOTPContextValue {
  value: string;
  maxLength: number;
  /** Half-open range of active slots, or `null` while unfocused. */
  active: readonly [number, number] | null;
  disabled: boolean;
  focusInput: (index?: number) => void;
}

const InputOTPContext = createContext<InputOTPContextValue | null>(null);

function useInputOTPContext(): InputOTPContextValue {
  const ctx = readContext(InputOTPContext);
  if (!ctx) {
    throw new Error("InputOTPSlot must be rendered inside <InputOTP>.");
  }
  return ctx;
}

export interface InputOTPProps extends Omit<
  ElementProps<"div">,
  "defaultValue" | "value"
> {
  maxLength: number;
  value?: string;
  defaultValue?: string;
  pattern?: RegExp;
  disabled?: boolean;
  name?: string;
  /** Id of the hidden text input, for `<Label for>`. */
  id?: string;
  "aria-label"?: string;
  onChange?: (value: string) => void;
  onComplete?: (value: string) => void;
}

type Selection = readonly [number, number];

export function InputOTP({
  maxLength,
  value: controlled,
  defaultValue = "",
  pattern = /^\d*$/,
  disabled = false,
  name,
  id,
  "aria-label": ariaLabel,
  onChange,
  onComplete,
  class: className,
  mix,
  children,
  ...props
}: InputOTPProps): FigNode {
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const [selection, setSelection] = useState<Selection | null>(null);
  const inputRef = useMemo(() => ({ el: null as HTMLInputElement | null }), []);
  // `g`/`y` regexes keep `lastIndex` between `test` calls; strip them so
  // validation is stateless.
  const matcher = useMemo(
    () => new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")),
    [pattern],
  );

  const current = (controlled !== undefined ? controlled : uncontrolled).slice(
    0,
    maxLength,
  );

  const syncSelection = useStableEvent((el: HTMLInputElement) => {
    if (el.ownerDocument.activeElement !== el) {
      setSelection(null);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    setSelection((prev) =>
      prev && prev[0] === start && prev[1] === end ? prev : [start, end],
    );
  });

  const updateValue = useStableEvent((raw: string): boolean => {
    const cleaned = raw.slice(0, maxLength);
    if (!matcher.test(cleaned)) return false;
    if (cleaned === current) return true;
    if (controlled === undefined) setUncontrolled(cleaned);
    onChange?.(cleaned);
    if (cleaned.length === maxLength) onComplete?.(cleaned);
    return true;
  });

  const bindInput = useCallback(
    (el: HTMLInputElement, signal: AbortSignal): undefined => {
      inputRef.el = el;
      // Arrow keys, clicks, and IME edits all move the caret; mirror it.
      el.ownerDocument.addEventListener(
        "selectionchange",
        () => {
          if (el.ownerDocument.activeElement === el) syncSelection(el);
        },
        { signal },
      );
      signal.addEventListener(
        "abort",
        () => {
          if (inputRef.el === el) inputRef.el = null;
        },
        { once: true },
      );
      return undefined;
    },
    [inputRef],
  );

  /** Focuses the input with the caret on a slot (default: the next empty). */
  const focusInput = useStableEvent((index?: number) => {
    if (disabled) return;
    const el = inputRef.el;
    if (!el) return;
    el.focus();
    const length = el.value.length;
    const at = Math.min(index ?? length, length);
    // A filled slot is selected so typing replaces it; at the end the last
    // character is selected once the code is complete.
    if (at < length) el.setSelectionRange(at, at + 1);
    else if (length === maxLength) el.setSelectionRange(length - 1, length);
    else el.setSelectionRange(length, length);
    syncSelection(el);
  });

  let active: Selection | null = null;
  if (selection) {
    const [start, end] = selection;
    active =
      start === end
        ? [Math.min(start, maxLength - 1), Math.min(start, maxLength - 1) + 1]
        : [start, end];
  }

  return (
    <InputOTPContext
      value={{ active, disabled, focusInput, maxLength, value: current }}
    >
      <div
        class={cn(
          "relative inline-flex items-center gap-2 has-disabled:opacity-50",
          className,
        )}
        data-slot="input-otp"
        mix={[
          on("mousedown", (event) => {
            // Slots and padding route clicks to the hidden input.
            if (event.target instanceof HTMLInputElement) return;
            event.preventDefault();
            const slot = (event.target as Element).closest<HTMLElement>(
              "[data-slot=input-otp-slot]",
            );
            const index = slot ? Number(slot.dataset.index) : undefined;
            focusInput(Number.isNaN(index) ? undefined : index);
          }),
          mix,
        ]}
        {...props}
      >
        <input
          aria-label={ariaLabel ?? (id ? undefined : "One-time passcode")}
          autocomplete="one-time-code"
          bind={bindInput}
          class="absolute inset-0 h-full w-full cursor-text opacity-0"
          data-slot="input-otp-input"
          disabled={disabled}
          id={id}
          inputmode="numeric"
          maxlength={maxLength}
          mix={[
            on("input", (event) => {
              const target = event.currentTarget as HTMLInputElement;
              if (!updateValue(target.value)) target.value = current;
              syncSelection(target);
            }),
            on("paste", (event) => {
              const target = event.currentTarget as HTMLInputElement;
              const text = (event.clipboardData?.getData("text") ?? "").replace(
                /\s+/g,
                "",
              );
              event.preventDefault();
              if (!text) return;
              // Replace the selected slots with the pasted text.
              const start = target.selectionStart ?? current.length;
              const end = target.selectionEnd ?? start;
              const next = (
                current.slice(0, start) +
                text +
                current.slice(end)
              ).slice(0, maxLength);
              if (!updateValue(next)) return;
              const caret = Math.min(start + text.length, next.length);
              target.value = next;
              target.setSelectionRange(caret, caret);
              syncSelection(target);
            }),
            on("focus", (event) => {
              const target = event.currentTarget as HTMLInputElement;
              syncSelection(target);
            }),
            on("blur", () => setSelection(null)),
            on("keyup", (event) =>
              syncSelection(event.currentTarget as HTMLInputElement),
            ),
            on("select", (event) =>
              syncSelection(event.currentTarget as HTMLInputElement),
            ),
          ]}
          name={name}
          type="text"
          value={current}
        />
        {children}
      </div>
    </InputOTPContext>
  );
}

export function InputOTPGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex items-center", className)}
      data-slot="input-otp-group"
      {...props}
    />
  );
}

export interface InputOTPSlotProps extends ElementProps<"div"> {
  index: number;
}

export function InputOTPSlot({
  index,
  class: className,
  ...props
}: InputOTPSlotProps): FigNode {
  const { value, active } = useInputOTPContext();
  const char = value[index] ?? "";
  const isActive = active !== null && index >= active[0] && index < active[1];
  const hasFakeCaret = isActive && !char;

  return (
    <div
      class={cn(
        "border-input relative flex h-9 w-9 items-center justify-center border-y border-r text-sm shadow-xs transition-all outline-none first:rounded-l-md first:border-l last:rounded-r-md dark:bg-input/30",
        isActive && "border-ring ring-ring/50 z-10 ring-[3px]",
        className,
      )}
      data-active={isActive ? "true" : undefined}
      data-index={index}
      data-slot="input-otp-slot"
      {...props}
    >
      {char}
      {hasFakeCaret ? (
        <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div class="animate-caret-blink bg-foreground h-4 w-px duration-1000" />
        </div>
      ) : null}
    </div>
  );
}

export function InputOTPSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("text-muted-foreground", className)}
      data-slot="input-otp-separator"
      role="separator"
      {...props}
    >
      <MinusIcon class="size-4" />
    </div>
  );
}
