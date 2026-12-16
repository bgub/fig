import { createContext, type FigNode, readContext, useId } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import type { MenuParts, MenuSelectDetails } from "@bgub/fig-headless/menu";
import {
  type ContextMenuOptions,
  useContextMenu,
} from "@bgub/fig-headless/menu/context-menu";
import {
  type MenuSubmenuOptions,
  useMenuSubmenu,
} from "@bgub/fig-headless/menu/submenu";
import {
  type PopupPositionParts,
  usePopupPosition,
} from "@bgub/fig-headless/popup/position";
import { CheckIcon, ChevronRightIcon, DotFilledIcon } from "../icons.tsx";
import {
  MENU_CHECKABLE_ITEM_CLASS,
  MENU_CONTENT_CLASS,
  MENU_INDICATOR_CLASS,
  MENU_ITEM_CLASS,
  MENU_ITEM_DESTRUCTIVE_CLASS,
  MENU_LABEL_CLASS,
  MENU_SEPARATOR_CLASS,
  MENU_SHORTCUT_CLASS,
  MENU_SUB_CONTENT_CLASS,
  MENU_SUB_TRIGGER_CLASS,
  menuItemPointer,
  menuSubTriggerPointer,
} from "../../lib/menu.ts";
import { cn, type ElementProps } from "../../lib/utils.ts";

interface ContextMenuSurfaceValue {
  menu: MenuParts<string>;
  position: PopupPositionParts | null;
}

const ContextMenuContext = createContext<ContextMenuSurfaceValue | null>(null);
const RadioGroupContext = createContext<{
  value?: string;
  onValueChange?: (value: string) => void;
} | null>(null);

function useContextMenuContext(): ContextMenuSurfaceValue {
  const ctx = readContext(ContextMenuContext);
  if (!ctx) {
    throw new Error("ContextMenu parts must be rendered inside <ContextMenu>.");
  }
  return ctx;
}

export interface ContextMenuProps extends ContextMenuOptions<string> {
  children?: FigNode;
}

export function ContextMenu({
  children,
  ...options
}: ContextMenuProps): FigNode {
  const menu = useContextMenu<string>(options);

  return (
    <ContextMenuContext value={{ menu, position: null }}>
      {children}
    </ContextMenuContext>
  );
}

export type ContextMenuTriggerProps = HostIntrinsicElements["div"];

export function ContextMenuTrigger({
  class: className,
  mix,
  ...props
}: ContextMenuTriggerProps): FigNode {
  const { menu } = useContextMenuContext();
  return (
    <div
      class={className}
      data-slot="context-menu-trigger"
      mix={[menu.trigger(), mix]}
      {...props}
    />
  );
}

export type ContextMenuContentProps = HostIntrinsicElements["div"];

export function ContextMenuContent({
  class: className,
  mix,
  children,
  ...props
}: ContextMenuContentProps): FigNode {
  const { menu } = useContextMenuContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="context-menu-positioner"
      data-state={menu.open ? "open" : "closed"}
      mix={[menu.menu(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_CONTENT_CLASS, className)}
        data-slot="context-menu-content"
      >
        {children}
      </div>
    </div>
  );
}

export function ContextMenuGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={className}
      data-slot="context-menu-group"
      role="group"
      {...props}
    />
  );
}

export interface ContextMenuLabelProps extends ElementProps<"div"> {
  inset?: boolean;
}

export function ContextMenuLabel({
  inset,
  class: className,
  ...props
}: ContextMenuLabelProps): FigNode {
  return (
    <div
      class={cn(MENU_LABEL_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="context-menu-label"
      {...props}
    />
  );
}

export interface ContextMenuItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  inset?: boolean;
  variant?: "default" | "destructive";
  closeOnSelect?: boolean;
  onSelect?: (details: MenuSelectDetails) => void;
}

export function ContextMenuItem({
  value,
  inset,
  variant = "default",
  disabled,
  closeOnSelect,
  onSelect,
  class: className,
  mix,
  children,
  ...props
}: ContextMenuItemProps): FigNode {
  const { menu } = useContextMenuContext();
  const autoId = useId();
  const itemValue = value ?? autoId;

  return (
    <button
      class={cn(
        MENU_ITEM_CLASS,
        variant === "destructive" && MENU_ITEM_DESTRUCTIVE_CLASS,
        className,
      )}
      data-inset={inset ? "" : undefined}
      data-slot="context-menu-item"
      data-variant={variant}
      mix={[
        menu.item(itemValue, {
          closeOnSelect,
          disabled: Boolean(disabled),
          onSelect: onSelect && ((_value, details) => onSelect(details)),
        }),
        menuItemPointer,
        mix,
      ]}
      {...props}
    >
      {children}
    </button>
  );
}

export interface ContextMenuCheckboxItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  checked: boolean;
  closeOnSelect?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function ContextMenuCheckboxItem({
  value,
  checked,
  disabled,
  closeOnSelect = false,
  onCheckedChange,
  class: className,
  mix,
  children,
  ...props
}: ContextMenuCheckboxItemProps): FigNode {
  const { menu } = useContextMenuContext();
  const autoId = useId();
  const itemValue = value ?? autoId;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="context-menu-checkbox-item"
      mix={[
        menu.checkboxItem(itemValue, {
          checked,
          closeOnSelect,
          disabled: Boolean(disabled),
          onSelect: onCheckedChange && (() => onCheckedChange(!checked)),
        }),
        menuItemPointer,
        mix,
      ]}
      {...props}
    >
      <span class={MENU_INDICATOR_CLASS}>
        {checked ? <CheckIcon class="size-4" /> : null}
      </span>
      {children}
    </button>
  );
}

export interface ContextMenuRadioGroupProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: FigNode;
}

export function ContextMenuRadioGroup({
  value,
  onValueChange,
  children,
}: ContextMenuRadioGroupProps): FigNode {
  return (
    <RadioGroupContext value={{ onValueChange, value }}>
      <div data-slot="context-menu-radio-group" role="group">
        {children}
      </div>
    </RadioGroupContext>
  );
}

export interface ContextMenuRadioItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value: string;
  closeOnSelect?: boolean;
}

export function ContextMenuRadioItem({
  value,
  disabled,
  closeOnSelect = false,
  class: className,
  mix,
  children,
  ...props
}: ContextMenuRadioItemProps): FigNode {
  const { menu } = useContextMenuContext();
  const radio = readContext(RadioGroupContext);
  const checked = radio?.value === value;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="context-menu-radio-item"
      mix={[
        menu.radioItem(value, {
          checked,
          closeOnSelect,
          disabled: Boolean(disabled),
          onSelect: () => radio?.onValueChange?.(value),
        }),
        menuItemPointer,
        mix,
      ]}
      {...props}
    >
      <span class={MENU_INDICATOR_CLASS}>
        {checked ? <DotFilledIcon class="size-2.5" /> : null}
      </span>
      {children}
    </button>
  );
}

export function ContextMenuSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(MENU_SEPARATOR_CLASS, className)}
      data-slot="context-menu-separator"
      role="separator"
      {...props}
    />
  );
}

export function ContextMenuShortcut({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      class={cn(MENU_SHORTCUT_CLASS, className)}
      data-slot="context-menu-shortcut"
      {...props}
    />
  );
}

export interface ContextMenuSubProps extends MenuSubmenuOptions<string> {
  value?: string;
  children?: FigNode;
}

export function ContextMenuSub({
  value,
  children,
  ...options
}: ContextMenuSubProps): FigNode {
  const parent = useContextMenuContext();
  const autoId = useId();
  const sub = useMenuSubmenu<string, string>(
    parent.menu,
    value ?? autoId,
    options,
  );
  // Align the submenu's first item with its trigger (p-1 + 1px border).
  const position = usePopupPosition({
    align: "start",
    alignOffset: -5,
    collisionPadding: 8,
    open: sub.open,
    side: "inline-end",
    sideOffset: 0,
  });

  return (
    <ContextMenuContext value={{ menu: sub, position }}>
      {children}
    </ContextMenuContext>
  );
}

export interface ContextMenuSubTriggerProps extends ElementProps<"button"> {
  inset?: boolean;
}

export function ContextMenuSubTrigger({
  inset,
  class: className,
  mix,
  children,
  ...props
}: ContextMenuSubTriggerProps): FigNode {
  const { menu, position } = useContextMenuContext();
  return (
    <button
      class={cn(MENU_SUB_TRIGGER_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="context-menu-sub-trigger"
      mix={[menu.trigger(), position?.anchor(), menuSubTriggerPointer, mix]}
      {...props}
    >
      {children}
      <ChevronRightIcon class="ml-auto size-4" />
    </button>
  );
}

export type ContextMenuSubContentProps = HostIntrinsicElements["div"];

export function ContextMenuSubContent({
  class: className,
  mix,
  children,
  ...props
}: ContextMenuSubContentProps): FigNode {
  const { menu, position } = useContextMenuContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="context-menu-sub-positioner"
      mix={[menu.menu(), position?.popup(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_SUB_CONTENT_CLASS, className)}
        data-slot="context-menu-sub-content"
      >
        {children}
      </div>
    </div>
  );
}
