import { createContext, type FigNode, readContext } from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import {
  type DialogOptions,
  type DialogParts,
  useDialog,
} from "@bgub/fig-headless/dialog";
import { cn, type ElementProps } from "../../lib/utils.ts";
import {
  type ButtonSize,
  type ButtonVariant,
  buttonVariants,
} from "./button.tsx";

const AlertDialogContext = createContext<DialogParts | null>(null);

function useAlertDialogContext(): DialogParts {
  const ctx = readContext(AlertDialogContext);
  if (!ctx) {
    throw new Error("AlertDialog parts must be rendered inside <AlertDialog>.");
  }
  return ctx;
}

export interface AlertDialogProps extends Omit<
  DialogOptions,
  "closeOnBackdrop" | "closeOnEscape"
> {
  /**
   * Escape dismisses by default, matching Base UI's AlertDialog. Pass `false`
   * to require an explicit choice. Outside clicks never dismiss.
   */
  closeOnEscape?: boolean;
  children?: FigNode;
}

export function AlertDialog({
  closeOnEscape = true,
  children,
  ...options
}: AlertDialogProps): FigNode {
  const dialog = useDialog({
    ...options,
    closeOnBackdrop: false,
    closeOnEscape,
  });
  return <AlertDialogContext value={dialog}>{children}</AlertDialogContext>;
}

export type AlertDialogTriggerProps = HostIntrinsicElements["button"];

export function AlertDialogTrigger({
  mix,
  ...props
}: AlertDialogTriggerProps): FigNode {
  const dialog = useAlertDialogContext();
  return (
    <button
      data-slot="alert-dialog-trigger"
      mix={[dialog.trigger(), mix]}
      {...props}
    />
  );
}

export interface AlertDialogContentProps extends ElementProps<"dialog"> {
  size?: "default" | "sm";
}

export function AlertDialogContent({
  size = "default",
  class: className,
  mix,
  children,
  ...props
}: AlertDialogContentProps): FigNode {
  const dialog = useAlertDialogContext();

  return (
    <dialog
      class={cn(
        "fig-dialog w-full max-w-[calc(100%-2rem)] rounded-xl bg-background p-0 text-foreground shadow-lg ring-1 ring-foreground/10",
        size === "sm" ? "sm:max-w-xs" : "sm:max-w-lg",
        className,
      )}
      data-size={size}
      data-slot="alert-dialog-content"
      data-state={dialog.open ? "open" : "closed"}
      mix={[dialog.dialog(), mix]}
      role="alertdialog"
      {...props}
    >
      <div class="grid gap-4 p-6">{children}</div>
    </dialog>
  );
}

export function AlertDialogHeader({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      data-slot="alert-dialog-header"
      {...props}
    />
  );
}

export function AlertDialogFooter({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      data-slot="alert-dialog-footer"
      {...props}
    />
  );
}

export function AlertDialogTitle({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["h2"]): FigNode {
  const dialog = useAlertDialogContext();
  return (
    <h2
      class={cn("text-lg font-semibold", className)}
      data-slot="alert-dialog-title"
      mix={[dialog.title(), mix]}
      {...props}
    />
  );
}

export function AlertDialogDescription({
  class: className,
  mix,
  ...props
}: HostIntrinsicElements["p"]): FigNode {
  const dialog = useAlertDialogContext();
  return (
    <p
      class={cn("text-muted-foreground text-sm", className)}
      data-slot="alert-dialog-description"
      mix={[dialog.description(), mix]}
      {...props}
    />
  );
}

export interface AlertDialogActionProps extends ElementProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Runs on click; call `event.preventDefault()` to keep the dialog open. */
  onAction?: (event: MouseEvent) => void;
}

export function AlertDialogAction({
  class: className,
  variant = "default",
  size = "default",
  onAction,
  mix,
  type = "button",
  ...props
}: AlertDialogActionProps): FigNode {
  const dialog = useAlertDialogContext();
  return (
    <button
      class={buttonVariants({ variant, size, class: className })}
      data-slot="alert-dialog-action"
      mix={[
        mix,
        on("click", (event) => {
          // A caller `mix` handler runs first and may veto the action.
          if (event.defaultPrevented) return;
          onAction?.(event);
          if (!event.defaultPrevented) dialog.setOpen(false);
        }),
      ]}
      type={type}
      {...props}
    />
  );
}

export interface AlertDialogCancelProps extends ElementProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function AlertDialogCancel({
  class: className,
  variant = "outline",
  size = "default",
  mix,
  ...props
}: AlertDialogCancelProps): FigNode {
  const dialog = useAlertDialogContext();
  return (
    <button
      class={buttonVariants({ variant, size, class: className })}
      data-slot="alert-dialog-cancel"
      mix={[dialog.dismiss(), mix]}
      {...props}
    />
  );
}
