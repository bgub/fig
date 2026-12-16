import {
  createContext,
  type FigNode,
  readContext,
  useBeforePaint,
  useMemo,
  useState,
} from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type CommandItem as HeadlessCommandItem,
  type CommandOptions,
  type CommandParts,
  useCommand,
} from "@bgub/fig-headless/command";
import { type DialogOptions, useDialog } from "@bgub/fig-headless/dialog";
import { SearchIcon, XIcon } from "../icons.tsx";
import { cn, type ElementProps } from "../../lib/utils.ts";

export interface CommandItemData extends HeadlessCommandItem<string> {
  readonly icon?: FigNode;
  readonly shortcut?: string;
}

const CommandContext = createContext<CommandParts<string> | null>(null);

export function useCommandContext(): CommandParts<string> {
  const ctx = readContext(CommandContext);
  if (!ctx) {
    throw new Error("Command parts must be rendered inside <Command>.");
  }
  return ctx;
}

export interface CommandProps
  extends Omit<ElementProps<"div">, "children">, CommandOptions<string> {
  children?: FigNode | ((command: CommandParts<string>) => FigNode);
}

export function Command({
  items,
  defaultInputValue,
  disabled,
  inputValue,
  filter,
  onInputValueChange,
  onAction,
  class: className,
  children,
  ...props
}: CommandProps): FigNode {
  const command = useCommand<string>({
    defaultInputValue,
    disabled,
    filter,
    inputValue,
    items,
    onAction,
    onInputValueChange,
  });

  return (
    <CommandContext value={command}>
      <div
        class={cn(
          "bg-popover text-popover-foreground flex h-full w-full flex-col overflow-hidden rounded-md",
          className,
        )}
        data-slot="command"
        {...props}
      >
        {typeof children === "function" ? children(command) : children}
      </div>
    </CommandContext>
  );
}

export type CommandInputProps = HostIntrinsicElements["input"];

export function CommandInput({
  class: className,
  "aria-label": ariaLabel = "Search commands",
  mix,
  ...props
}: CommandInputProps): FigNode {
  const command = useCommandContext();
  return (
    <div
      class="flex h-10 items-center gap-2 border-b px-3"
      data-slot="command-input-wrapper"
    >
      <SearchIcon class="size-4 shrink-0 opacity-50" />
      <input
        aria-label={ariaLabel}
        class={cn(
          "placeholder:text-muted-foreground flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        data-slot="command-input"
        mix={[command.input(), mix]}
        {...props}
      />
    </div>
  );
}

export type CommandListProps = HostIntrinsicElements["div"];

export function CommandList({
  class: className,
  mix,
  children,
  ...props
}: CommandListProps): FigNode {
  const command = useCommandContext();
  return (
    <div
      class={cn(
        "max-h-[300px] scroll-py-1 overflow-x-hidden overflow-y-auto p-1",
        className,
      )}
      data-slot="command-list"
      mix={[command.list(), mix]}
      {...props}
    >
      {children}
    </div>
  );
}

export type CommandEmptyProps = HostIntrinsicElements["div"];

export function CommandEmpty({
  class: className,
  mix,
  children = "No results found.",
  ...props
}: CommandEmptyProps): FigNode {
  const command = useCommandContext();
  return (
    <div
      class={cn("py-6 text-center text-sm text-muted-foreground", className)}
      data-slot="command-empty"
      mix={[command.emptyMessage(), mix]}
      {...props}
    >
      {children}
    </div>
  );
}

export interface CommandGroupProps extends ElementProps<"div"> {
  heading: string;
}

export function CommandGroup({
  heading,
  class: className,
  mix,
  children,
  ...props
}: CommandGroupProps): FigNode {
  const command = useCommandContext();
  // `group()` hides the group natively when none of its items match.
  return (
    <div
      class={cn("text-foreground overflow-hidden p-1", className)}
      data-slot="command-group"
      mix={[command.group(heading), mix]}
      {...props}
    >
      <div class="text-muted-foreground px-2 py-1.5 text-xs font-medium">
        {heading}
      </div>
      {children}
    </div>
  );
}

export interface CommandItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  item: HeadlessCommandItem<string>;
}

export function CommandItem({
  item,
  class: className,
  mix,
  children,
  ...props
}: CommandItemProps): FigNode {
  const command = useCommandContext();
  // Static rows stay mounted; `item()` hides and unregisters filtered-out
  // rows so pointer, keyboard, and activation skip them.
  return (
    <button
      class={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className,
      )}
      data-slot="command-item"
      mix={[command.item(item), mix]}
      {...props}
    >
      {children ?? item.label}
    </button>
  );
}

export function CommandSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn("bg-border -mx-1 my-1 h-px", className)}
      data-slot="command-separator"
      role="separator"
      {...props}
    />
  );
}

export function CommandShortcut({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      class={cn(
        "text-muted-foreground ml-auto text-xs tracking-widest",
        className,
      )}
      data-slot="command-shortcut"
      {...props}
    />
  );
}

export interface CommandDialogProps extends DialogOptions {
  title?: string;
  description?: string;
  showCloseButton?: boolean;
  class?: string;
  children?: FigNode;
}

export function CommandDialog({
  title = "Command Palette",
  description = "Search for a command to run...",
  showCloseButton = false,
  class: className,
  children,
  ...options
}: CommandDialogProps): FigNode {
  const dialog = useDialog(options);
  // Each close remounts the palette, so a reopened dialog never shows the
  // previous query or filtered list.
  const [session, setSession] = useState(0);
  const seen = useMemo(() => ({ open: dialog.open }), []);
  useBeforePaint(() => {
    if (seen.open && !dialog.open) setSession((n) => n + 1);
    seen.open = dialog.open;
    return undefined;
  }, [dialog.open]);

  return (
    <dialog
      class={cn(
        "fig-dialog mt-[15vh] w-full max-w-[calc(100%-2rem)] overflow-hidden rounded-xl bg-popover p-0 text-popover-foreground shadow-lg ring-1 ring-foreground/10 sm:max-w-lg",
        className,
      )}
      data-slot="command-dialog"
      mix={dialog.dialog()}
    >
      <div class="relative">
        <div class="sr-only">
          <h2 mix={dialog.title()}>{title}</h2>
          <p mix={dialog.description()}>{description}</p>
        </div>
        <div class="contents" key={session}>
          {children}
        </div>
        {showCloseButton ? (
          <button
            aria-label="Close"
            class="text-muted-foreground hover:text-foreground absolute top-2.5 right-2.5 cursor-pointer rounded-xs p-1 opacity-70 transition-opacity hover:opacity-100"
            mix={dialog.dismiss()}
          >
            <XIcon class="size-4" />
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
