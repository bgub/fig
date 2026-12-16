import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type DialogOptions,
  type DialogParts,
  useDialog,
} from "@bgub/fig-headless/dialog";
import { XIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

const SheetContext = createContext<DialogParts | null>(null);

function useSheetContext(): DialogParts {
  const ctx = readContext(SheetContext);
  if (!ctx) {
    throw new Error("Sheet parts must be rendered inside <Sheet>.");
  }
  return ctx;
}

export interface SheetProps extends DialogOptions {
  children?: FigNode;
}

export function Sheet({ children, ...options }: SheetProps): FigNode {
  const dialog = useDialog(options);
  return <SheetContext value={dialog}>{children}</SheetContext>;
}

export type SheetTriggerProps = HostIntrinsicElements["button"];

export function SheetTrigger({ mix, ...props }: SheetTriggerProps): FigNode {
  const dialog = useSheetContext();
  return (
    <button
      data-slot="sheet-trigger"
      mix={[dialog.trigger(), mix]}
      {...props}
    />
  );
}

export type SheetCloseProps = HostIntrinsicElements["button"];

export function SheetClose({ mix, ...props }: SheetCloseProps): FigNode {
  const dialog = useSheetContext();
  return (
    <button data-slot="sheet-close" mix={[dialog.dismiss(), mix]} {...props} />
  );
}

export type SheetSide = "top" | "right" | "bottom" | "left";

const SIDE_CLASSES: Record<SheetSide, string> = {
  right: "w-3/4 border-l sm:max-w-sm",
  left: "w-3/4 border-r sm:max-w-sm",
  top: "h-auto border-b",
  bottom: "h-auto border-t",
};

export interface SheetContentProps extends ElementProps<"dialog"> {
  side?: SheetSide;
  showCloseButton?: boolean;
}

export function SheetContent({
  side = "right",
  showCloseButton = true,
  class: className,
  mix,
  children,
  ...props
}: SheetContentProps): FigNode {
  const dialog = useSheetContext();

  return (
    <dialog
      class={cn(
        "fig-sheet bg-background text-foreground p-0 shadow-lg",
        SIDE_CLASSES[side],
        className,
      )}
      data-side={side}
      data-slot="sheet-content"
      data-state={dialog.open ? "open" : "closed"}
      mix={[dialog.dialog(), mix]}
      {...props}
    >
      <div class="relative flex h-full flex-col gap-4">
        {children}
        {showCloseButton ? (
          <button
            aria-label="Close"
            class="ring-offset-background focus-visible:ring-ring absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:pointer-events-none cursor-pointer"
            data-slot="sheet-close"
            mix={dialog.dismiss()}
          >
            <XIcon class="size-4" />
            <span class="sr-only">Close</span>
          </button>
        ) : null}
      </div>
    </dialog>
  );
}

export function SheetHeader({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-col gap-1.5 p-4", className)}
      data-slot="sheet-header"
      {...props}
    />
  );
}

export function SheetFooter({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("mt-auto flex flex-col gap-2 p-4", className)}
      data-slot="sheet-footer"
      {...props}
    />
  );
}

export function SheetTitle({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["h2"]): FigNode {
  const dialog = useSheetContext();
  return (
    <h2
      class={cn("text-foreground font-semibold", className)}
      data-slot="sheet-title"
      mix={[dialog.title(), mix]}
      {...props}
    />
  );
}

export function SheetDescription({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["p"]): FigNode {
  const dialog = useSheetContext();
  return (
    <p
      class={cn("text-muted-foreground text-sm", className)}
      data-slot="sheet-description"
      mix={[dialog.description(), mix]}
      {...props}
    />
  );
}
