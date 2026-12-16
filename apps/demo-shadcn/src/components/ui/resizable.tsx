import {
  createContext,
  type FigNode,
  readContext,
  useCallback,
  useMemo,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { GripVerticalIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

export type ResizableDirection = "horizontal" | "vertical";

interface ResizableGroupContextValue {
  direction: ResizableDirection;
  split: number;
  setSplit: (next: number) => void;
  minSplit: number;
  maxSplit: number;
  getContainerRect: () => DOMRect | null;
}

const ResizableGroupContext = createContext<ResizableGroupContextValue | null>(
  null,
);

function useResizableGroupContext(): ResizableGroupContextValue {
  const ctx = readContext(ResizableGroupContext);
  if (!ctx) {
    throw new Error(
      "ResizablePanel and ResizableHandle must be rendered inside <ResizablePanelGroup>.",
    );
  }
  return ctx;
}

export interface ResizablePanelGroupProps extends ElementProps<"div"> {
  direction?: ResizableDirection;
  defaultSplit?: number;
  minSplit?: number;
  maxSplit?: number;
  onSplitChange?: (split: number) => void;
}

export function ResizablePanelGroup({
  direction = "horizontal",
  defaultSplit = 50,
  minSplit = 15,
  maxSplit = 85,
  onSplitChange,
  class: className,
  bind,
  style,
  children,
  ...props
}: ResizablePanelGroupProps): FigNode {
  const clampSplit = (next: number): number =>
    Math.min(maxSplit, Math.max(minSplit, Math.round(next * 10) / 10));
  const [split, setSplitState] = useState(() => clampSplit(defaultSplit));
  const containerRef = useMemo(
    () => ({ el: null as HTMLDivElement | null }),
    [],
  );

  const bindContainer = useCallback(
    (el: HTMLDivElement, signal: AbortSignal): undefined => {
      containerRef.el = el;
      signal.addEventListener(
        "abort",
        () => {
          if (containerRef.el === el) containerRef.el = null;
        },
        { once: true },
      );
      return undefined;
    },
    [containerRef],
  );

  const setSplit = useStableEvent((next: number) => {
    const clamped = clampSplit(next);
    if (clamped === split) return;
    setSplitState(clamped);
    onSplitChange?.(clamped);
  });

  const getContainerRect = useStableEvent(
    () => containerRef.el?.getBoundingClientRect() ?? null,
  );

  return (
    <ResizableGroupContext
      value={{
        direction,
        getContainerRect,
        maxSplit,
        minSplit,
        setSplit,
        split,
      }}
    >
      <div
        bind={[bindContainer, bind]}
        class={cn(
          // Panels without an explicit slot split in document order: the
          // first takes the split, the rest fill what remains.
          "flex h-full w-full *:data-[slot=resizable-panel]:not-data-[panel-slot]:flex-1 *:data-[slot=resizable-panel]:not-data-[panel-slot]:first:flex-[0_0_var(--resizable-split)]",
          direction === "vertical" ? "flex-col" : "flex-row",
          className,
        )}
        data-panel-group-direction={direction}
        data-slot="resizable-panel-group"
        style={{
          "--resizable-split": `${split}%`,
          ...(typeof style === "object" && style !== null ? style : {}),
        }}
        {...props}
      >
        {children}
      </div>
    </ResizableGroupContext>
  );
}

export interface ResizablePanelProps extends ElementProps<"div"> {
  /**
   * Which side of the split this panel is. Defaults to document order: the
   * first panel is `start`, the next `end`.
   */
  slot?: "start" | "end";
}

export function ResizablePanel({
  slot,
  class: className,
  style,
  ...props
}: ResizablePanelProps): FigNode {
  const { split } = useResizableGroupContext();
  const explicit =
    slot === undefined
      ? {}
      : {
          flexBasis: slot === "start" ? `${split}%` : `${100 - split}%`,
          flexGrow: "0",
          flexShrink: "0",
        };

  return (
    <div
      class={cn("min-h-0 min-w-0 overflow-hidden", className)}
      data-panel-slot={slot}
      data-slot="resizable-panel"
      style={{
        ...explicit,
        ...(typeof style === "object" && style !== null ? style : {}),
      }}
      {...props}
    />
  );
}

export interface ResizableHandleProps extends ElementProps<"div"> {
  withHandle?: boolean;
}

export function ResizableHandle({
  withHandle = false,
  class: className,
  mix,
  ...props
}: ResizableHandleProps): FigNode {
  const { direction, split, setSplit, minSplit, maxSplit, getContainerRect } =
    useResizableGroupContext();
  const [dragging, setDragging] = useState(false);

  const updateFromPointer = useStableEvent(
    (clientX: number, clientY: number) => {
      const rect = getContainerRect();
      if (!rect) return;
      if (direction === "horizontal" && rect.width > 0) {
        setSplit(((clientX - rect.left) / rect.width) * 100);
      } else if (direction === "vertical" && rect.height > 0) {
        setSplit(((clientY - rect.top) / rect.height) * 100);
      }
    },
  );

  return (
    <div
      aria-label="Resize panels"
      // A horizontal group is split by a vertical divider, and vice versa.
      aria-orientation={direction === "horizontal" ? "vertical" : "horizontal"}
      aria-valuemax={maxSplit}
      aria-valuemin={minSplit}
      aria-valuenow={Math.round(split)}
      class={cn(
        "bg-border focus-visible:ring-ring relative flex items-center justify-center focus-visible:ring-1 focus-visible:ring-offset-1 focus-visible:outline-hidden select-none touch-none",
        direction === "horizontal"
          ? "w-px cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2"
          : "h-px w-full cursor-row-resize after:absolute after:inset-x-0 after:top-1/2 after:h-2 after:-translate-y-1/2",
        dragging && "bg-ring",
        className,
      )}
      data-dragging={dragging ? "" : undefined}
      data-panel-group-direction={direction}
      data-slot="resizable-handle"
      mix={[
        on("pointerdown", (event) => {
          const el = event.currentTarget as HTMLElement;
          el.setPointerCapture?.(event.pointerId);
          setDragging(true);
          updateFromPointer(event.clientX, event.clientY);
        }),
        on("pointermove", (event) => {
          if (!dragging) return;
          updateFromPointer(event.clientX, event.clientY);
        }),
        on("pointerup", (event) => {
          const el = event.currentTarget as HTMLElement;
          if (el.hasPointerCapture?.(event.pointerId)) {
            el.releasePointerCapture(event.pointerId);
          }
          setDragging(false);
        }),
        on("pointercancel", () => setDragging(false)),
        on("keydown", (event) => {
          const step = event.shiftKey ? 10 : 2;
          if (
            (direction === "horizontal" && event.key === "ArrowLeft") ||
            (direction === "vertical" && event.key === "ArrowUp")
          ) {
            event.preventDefault();
            setSplit(split - step);
          } else if (
            (direction === "horizontal" && event.key === "ArrowRight") ||
            (direction === "vertical" && event.key === "ArrowDown")
          ) {
            event.preventDefault();
            setSplit(split + step);
          } else if (event.key === "Home") {
            event.preventDefault();
            setSplit(minSplit);
          } else if (event.key === "End") {
            event.preventDefault();
            setSplit(maxSplit);
          }
        }),
        mix,
      ]}
      role="separator"
      tabindex={0}
      {...props}
    >
      {withHandle ? (
        <div
          class={cn(
            "bg-border z-10 flex h-4 w-3 items-center justify-center rounded-xs border",
            direction === "vertical" && "rotate-90",
          )}
        >
          <GripVerticalIcon class="size-2.5" />
        </div>
      ) : null}
    </div>
  );
}
