import {
  type FigNode,
  type MixinInput,
  useBeforeLayout,
  useCallback,
  useMemo,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { type SliderOptions, useSlider } from "@bgub/fig-headless/slider";
import { cn } from "../../lib/utils.ts";
import { useFieldContext } from "./field.tsx";

export interface SliderProps extends SliderOptions {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  connectField?: boolean;
  class?: string;
  mix?: MixinInput;
}

export function Slider({
  min = 0,
  max = 100,
  step = 1,
  value,
  defaultValue,
  disabled,
  readOnly,
  name,
  onValueChange,
  onValueCommit,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  connectField = true,
  class: className,
  mix,
}: SliderProps): FigNode {
  const field = connectField ? useFieldContext() : null;
  const slider = useSlider({
    defaultValue,
    disabled,
    max,
    min,
    name,
    onValueChange,
    onValueCommit,
    readOnly,
    step,
    value,
  });

  const span = max - min;
  const pct =
    span > 0
      ? Math.min(100, Math.max(0, ((slider.value - min) / span) * 100))
      : 0;

  return (
    <div
      class={cn(
        "relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50",
        className,
      )}
      data-disabled={disabled ? "" : undefined}
      data-slot="slider"
    >
      <div
        class="bg-muted relative h-1.5 w-full grow overflow-hidden rounded-full"
        data-slot="slider-track"
      >
        <div
          class="bg-primary absolute inset-y-0 left-0"
          data-slot="slider-range"
          style={{ width: `calc(${pct}% + ${8 * (1 - (2 * pct) / 100)}px)` }}
        />
      </div>
      <input
        aria-label={
          ariaLabel ?? (ariaLabelledBy || field ? undefined : "Slider")
        }
        aria-labelledby={ariaLabelledBy}
        class="fig-slider-input absolute inset-0 m-0 h-full w-full focus-visible:outline-none"
        data-slot="slider-input"
        mix={[field?.control(), slider.control(), mix]}
      />
    </div>
  );
}

export interface RangeSliderProps {
  min?: number;
  max?: number;
  step?: number;
  value?: readonly [number, number];
  defaultValue?: readonly [number, number];
  disabled?: boolean;
  onValueChange?: (value: readonly [number, number]) => void;
  "aria-label"?: string;
  class?: string;
}

type Range = readonly [number, number];

/** Native range thumbs are 1rem wide; their centers travel inset by 8px. */
const THUMB_RADIUS = 8;

/** Offset of a thumb center along the track, as a CSS length. */
function thumbCenter(pct: number): string {
  return `calc(${pct}% + ${THUMB_RADIUS * (1 - (2 * pct) / 100)}px)`;
}

export function RangeSlider({
  min = 0,
  max = 100,
  step = 1,
  value,
  defaultValue = [25, 75],
  disabled,
  onValueChange,
  "aria-label": ariaLabel = "Range slider",
  class: className,
}: RangeSliderProps): FigNode {
  const snap = (n: number): number => {
    const stepped = Math.round((n - min) / step) * step + min;
    return Math.min(max, Math.max(min, Number(stepped.toFixed(10))));
  };
  const normalize = (range: Range): Range => {
    const a = snap(range[0]);
    const b = snap(range[1]);
    return a <= b ? [a, b] : [b, a];
  };

  const [local, setLocal] = useState<Range>(() => normalize(defaultValue));
  const current = value !== undefined ? normalize(value) : local;
  const [lo, hi] = current;

  // The tuple is owned here as one value, so both thumbs read and write the
  // latest pair even when several input events land before a re-render.
  const tracker = useMemo(
    () => ({
      drag: null as "low" | "high" | null,
      high: null as HTMLInputElement | null,
      low: null as HTMLInputElement | null,
      value: current,
    }),
    [],
  );
  useBeforeLayout(() => {
    tracker.value = current;
    return undefined;
  });

  const commit = useStableEvent((next: Range) => {
    const previous = tracker.value;
    if (next[0] === previous[0] && next[1] === previous[1]) return;
    tracker.value = next;
    if (value === undefined) setLocal(next);
    onValueChange?.(next);
  });

  const setThumb = (thumb: "low" | "high", raw: number): void => {
    const [a, b] = tracker.value;
    const n = snap(raw);
    commit(thumb === "low" ? [Math.min(n, b), b] : [a, Math.max(n, a)]);
  };

  const lowSlider = useSlider({
    disabled,
    max,
    min,
    onValueChange: (next) => setThumb("low", next),
    step,
    value: lo,
  });
  const highSlider = useSlider({
    disabled,
    max,
    min,
    onValueChange: (next) => setThumb("high", next),
    step,
    value: hi,
  });

  const bindLow = useCallback(
    (el: HTMLInputElement, signal: AbortSignal): undefined => {
      tracker.low = el;
      signal.addEventListener("abort", () => {
        if (tracker.low === el) tracker.low = null;
      });
      return undefined;
    },
    [tracker],
  );
  const bindHigh = useCallback(
    (el: HTMLInputElement, signal: AbortSignal): undefined => {
      tracker.high = el;
      signal.addEventListener("abort", () => {
        if (tracker.high === el) tracker.high = null;
      });
      return undefined;
    },
    [tracker],
  );

  const valueAt = (el: HTMLElement, clientX: number): number => {
    const rect = el.getBoundingClientRect();
    const travel = rect.width - THUMB_RADIUS * 2;
    if (travel <= 0) return min;
    const ratio = (clientX - rect.left - THUMB_RADIUS) / travel;
    return min + Math.min(1, Math.max(0, ratio)) * (max - min);
  };

  const span = max - min;
  const pct = (n: number): number =>
    span > 0 ? Math.min(100, Math.max(0, ((n - min) / span) * 100)) : 0;
  const lowPct = pct(lo);
  const highPct = pct(hi);
  // When both thumbs meet near the top, the low thumb must stay grabbable.
  const lowOnTop = lo === hi && lo > min + span / 2;

  const inputClass =
    "fig-slider-input pointer-events-none absolute inset-0 m-0 h-full w-full focus-visible:outline-none [&::-moz-range-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:pointer-events-auto";

  return (
    <div
      class={cn(
        "relative flex h-5 w-full touch-none items-center select-none data-[disabled]:opacity-50",
        className,
      )}
      data-disabled={disabled ? "" : undefined}
      data-slot="range-slider"
      mix={[
        // Pressing the track (not a thumb) moves the nearest thumb there and
        // keeps dragging it until release.
        on("pointerdown", (event) => {
          if (disabled || event.button !== 0) return;
          if (event.target instanceof HTMLInputElement) return;
          const container = event.currentTarget as HTMLElement;
          event.preventDefault();
          const raw = valueAt(container, event.clientX);
          const [a, b] = tracker.value;
          const thumb =
            Math.abs(raw - a) < Math.abs(raw - b) ||
            (Math.abs(raw - a) === Math.abs(raw - b) && raw < a)
              ? "low"
              : "high";
          tracker.drag = thumb;
          container.setPointerCapture?.(event.pointerId);
          setThumb(thumb, raw);
          tracker[thumb]?.focus({ preventScroll: true });
        }),
        on("pointermove", (event) => {
          if (tracker.drag === null) return;
          setThumb(
            tracker.drag,
            valueAt(event.currentTarget as HTMLElement, event.clientX),
          );
        }),
        on("pointerup", () => {
          tracker.drag = null;
        }),
        on("pointercancel", () => {
          tracker.drag = null;
        }),
      ]}
    >
      <div
        class="bg-muted relative h-1.5 w-full grow overflow-hidden rounded-full"
        data-slot="slider-track"
      >
        <div
          class="bg-primary absolute inset-y-0"
          data-slot="slider-range"
          style={{
            left: thumbCenter(lowPct),
            right: `calc(100% - ${thumbCenter(highPct)})`,
          }}
        />
      </div>
      <input
        aria-label={`${ariaLabel} minimum`}
        bind={bindLow}
        class={cn(inputClass, lowOnTop && "z-10")}
        data-slot="slider-input"
        mix={lowSlider.control()}
      />
      <input
        aria-label={`${ariaLabel} maximum`}
        bind={bindHigh}
        class={inputClass}
        data-slot="slider-input"
        mix={highSlider.control()}
      />
    </div>
  );
}
