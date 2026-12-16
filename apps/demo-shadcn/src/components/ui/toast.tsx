import { type FigNode, useSyncExternalStore } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useToastRegion } from "@bgub/fig-headless/toast";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  XIcon,
} from "../icons.tsx";
import { cn } from "../../lib/utils.ts";

export type ToastVariant = "default" | "success" | "info" | "warning" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly variant: ToastVariant;
  readonly duration?: number | null;
  readonly action?: ToastAction;
}

export interface ToastInputOptions {
  description?: string;
  variant?: ToastVariant;
  duration?: number | null;
  action?: ToastAction;
}

export interface ToastStore {
  getSnapshot: () => readonly ToastItem[];
  subscribe: (listener: () => void) => () => void;
  push: (title: string, options?: ToastInputOptions) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const EMPTY_TOASTS: readonly ToastItem[] = [];

export function createToastStore(): ToastStore {
  let items = EMPTY_TOASTS;
  let seq = 0;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const push = (title: string, options: ToastInputOptions = {}): string => {
    const id = `toast-${++seq}`;
    items = [
      ...items,
      {
        action: options.action,
        description: options.description,
        // `null` keeps the toast until dismissed; only omission defaults.
        duration: options.duration === undefined ? 4500 : options.duration,
        id,
        title,
        variant: options.variant ?? "default",
      },
    ];
    emit();
    return id;
  };

  const dismiss = (id: string): void => {
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return;
    items = next;
    emit();
  };

  const dismissAll = (): void => {
    if (items.length === 0) return;
    items = EMPTY_TOASTS;
    emit();
  };

  return {
    dismiss,
    dismissAll,
    getSnapshot: () => items,
    push,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const defaultToastStore = createToastStore();

export interface ToastFunction {
  (title: string, options?: ToastInputOptions): string;
  success: (
    title: string,
    options?: Omit<ToastInputOptions, "variant">,
  ) => string;
  error: (
    title: string,
    options?: Omit<ToastInputOptions, "variant">,
  ) => string;
  info: (title: string, options?: Omit<ToastInputOptions, "variant">) => string;
  warning: (
    title: string,
    options?: Omit<ToastInputOptions, "variant">,
  ) => string;
  dismiss: (id?: string) => void;
}

export const toast: ToastFunction = Object.assign(
  (title: string, options?: ToastInputOptions) =>
    defaultToastStore.push(title, options),
  {
    dismiss: (id?: string) => {
      if (id === undefined) defaultToastStore.dismissAll();
      else defaultToastStore.dismiss(id);
    },
    error: (title: string, options?: Omit<ToastInputOptions, "variant">) =>
      defaultToastStore.push(title, { ...options, variant: "error" }),
    info: (title: string, options?: Omit<ToastInputOptions, "variant">) =>
      defaultToastStore.push(title, { ...options, variant: "info" }),
    success: (title: string, options?: Omit<ToastInputOptions, "variant">) =>
      defaultToastStore.push(title, { ...options, variant: "success" }),
    warning: (title: string, options?: Omit<ToastInputOptions, "variant">) =>
      defaultToastStore.push(title, { ...options, variant: "warning" }),
  },
);

function variantIcon(variant: ToastVariant): FigNode {
  switch (variant) {
    case "success":
      return (
        <CheckCircle2Icon class="size-4 text-emerald-600 dark:text-emerald-400" />
      );
    case "error":
      return <AlertCircleIcon class="size-4 text-destructive" />;
    case "warning":
      return (
        <AlertTriangleIcon class="size-4 text-amber-600 dark:text-amber-400" />
      );
    case "info":
      return <InfoIcon class="size-4 text-sky-600 dark:text-sky-400" />;
    default:
      return null;
  }
}

export interface ToasterProps {
  store?: ToastStore;
  label?: string;
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  class?: string;
}

// Phones get a full-width stack inset from both edges; wider screens pin a
// 356px column to the chosen corner.
const POSITION_CLASSES = {
  "bottom-left": "bottom-4 sm:right-auto sm:left-4",
  "bottom-right": "bottom-4 sm:right-4 sm:left-auto",
  "top-left": "top-4 sm:right-auto sm:left-4",
  "top-right": "top-4 sm:right-4 sm:left-auto",
} as const;

export function Toaster({
  store = defaultToastStore,
  label = "Notifications",
  position = "bottom-right",
  class: className,
}: ToasterProps): FigNode {
  // Never render notifications from the shared store into another request.
  const items = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => EMPTY_TOASTS,
  );
  const region = useToastRegion<string>({
    label,
    onDismiss: (id) => store.dismiss(id),
  });

  return (
    <div
      class={cn(
        "pointer-events-none fixed inset-x-4 z-[100] flex w-auto flex-col gap-2 sm:inset-x-auto sm:w-[356px]",
        POSITION_CLASSES[position],
        className,
      )}
      data-slot="toaster"
      mix={region.region()}
    >
      {items.map((item) => {
        const icon = variantIcon(item.variant);
        return (
          <div
            class={cn(
              "fig-toast-item pointer-events-auto relative flex w-full items-start gap-3 rounded-lg border bg-popover p-4 pr-8 text-popover-foreground shadow-lg",
              item.variant === "error" && "border-destructive/40",
            )}
            data-slot="toast"
            data-variant={item.variant}
            key={item.id}
            mix={region.toast(item.id, { duration: item.duration })}
          >
            {icon ? <div class="mt-0.5 shrink-0">{icon}</div> : null}
            <div class="flex flex-1 flex-col gap-1">
              <div class="text-sm font-medium leading-tight">{item.title}</div>
              {item.description ? (
                <div class="text-muted-foreground text-xs leading-normal">
                  {item.description}
                </div>
              ) : null}
            </div>
            {item.action ? (
              <button
                class="bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 self-center rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer"
                mix={on("click", () => {
                  item.action?.onClick();
                  store.dismiss(item.id);
                })}
                type="button"
              >
                {item.action.label}
              </button>
            ) : null}
            <button
              aria-label="Dismiss notification"
              class="text-muted-foreground hover:text-foreground absolute top-2.5 right-2.5 rounded-xs p-0.5 opacity-70 transition-opacity hover:opacity-100 cursor-pointer"
              data-slot="toast-dismiss"
              mix={region.dismiss(item.id)}
            >
              <XIcon class="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
