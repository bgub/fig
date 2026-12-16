import { createContext, type FigNode, readContext } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type DialogOptions,
  type DialogParts,
  useDialog,
} from "@bgub/fig-headless/dialog";
import { XIcon } from "../icons.tsx";
import { buttonVariants } from "./button.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

const DialogContext = createContext<DialogParts | null>(null);

export function useDialogContext(): DialogParts {
  const ctx = readContext(DialogContext);
  if (!ctx) {
    throw new Error("Dialog parts must be rendered inside <Dialog>.");
  }
  return ctx;
}

export interface DialogProps extends DialogOptions {
  children?: FigNode;
}

export function Dialog({ children, ...options }: DialogProps): FigNode {
  const dialog = useDialog(options);
  return <DialogContext value={dialog}>{children}</DialogContext>;
}

export type DialogTriggerProps = HostIntrinsicElements["button"];

export function DialogTrigger({ mix, ...props }: DialogTriggerProps): FigNode {
  const dialog = useDialogContext();
  return (
    <button
      data-slot="dialog-trigger"
      mix={[dialog.trigger(), mix]}
      {...props}
    />
  );
}

export type DialogCloseProps = HostIntrinsicElements["button"];

export function DialogClose({ mix, ...props }: DialogCloseProps): FigNode {
  const dialog = useDialogContext();
  return (
    <button data-slot="dialog-close" mix={[dialog.dismiss(), mix]} {...props} />
  );
}

export interface DialogContentProps extends ElementProps<"dialog"> {
  showCloseButton?: boolean;
}

export function DialogContent({
  class: className,
  showCloseButton = true,
  mix,
  children,
  ...props
}: DialogContentProps): FigNode {
  const dialog = useDialogContext();

  return (
    <dialog
      class={cn(
        "fig-dialog w-full max-w-[calc(100%-2rem)] rounded-xl bg-background p-0 text-foreground shadow-lg ring-1 ring-foreground/10 sm:max-w-lg",
        className,
      )}
      data-slot="dialog-content"
      data-state={dialog.open ? "open" : "closed"}
      mix={[dialog.dialog(), mix]}
      {...props}
    >
      <div class="relative grid gap-4 p-6">
        {children}
        {showCloseButton ? (
          <button
            aria-label="Close"
            class="ring-offset-background focus-visible:ring-ring absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:pointer-events-none cursor-pointer [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            data-slot="dialog-close"
            mix={dialog.dismiss()}
          >
            <XIcon />
            <span class="sr-only">Close</span>
          </button>
        ) : null}
      </div>
    </dialog>
  );
}

export function DialogHeader({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      data-slot="dialog-header"
      {...props}
    />
  );
}

export interface DialogFooterProps extends ElementProps<"div"> {
  showCloseButton?: boolean;
}

export function DialogFooter({
  class: className,
  showCloseButton = false,
  children,
  ...props
}: DialogFooterProps): FigNode {
  return (
    <div
      class={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      data-slot="dialog-footer"
      {...props}
    >
      {children}
      {showCloseButton ? (
        <DialogClose class={buttonVariants({ variant: "outline" })}>
          Close
        </DialogClose>
      ) : null}
    </div>
  );
}

export function DialogTitle({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["h2"]): FigNode {
  const dialog = useDialogContext();
  return (
    <h2
      class={cn("text-lg leading-none font-semibold", className)}
      data-slot="dialog-title"
      mix={[dialog.title(), mix]}
      {...props}
    />
  );
}

export function DialogDescription({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["p"]): FigNode {
  const dialog = useDialogContext();
  return (
    <p
      class={cn("text-muted-foreground text-sm", className)}
      data-slot="dialog-description"
      mix={[dialog.description(), mix]}
      {...props}
    />
  );
}
