import { createContext, type FigNode, readContext, useId } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type MenubarParts,
  type MenuOptions,
  type MenuParts,
  type MenuSelectDetails,
  useMenu,
  useMenubar,
} from "@bgub/fig-headless/menu";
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

const MenubarContext = createContext<MenubarParts | null>(null);

interface MenubarMenuContextValue {
  menu: MenuParts<string>;
  position: PopupPositionParts;
}

const MenubarMenuContext = createContext<MenubarMenuContextValue | null>(null);
const RadioGroupContext = createContext<{
  value?: string;
  onValueChange?: (value: string) => void;
} | null>(null);

function useMenubarMenuContext(): MenubarMenuContextValue {
  const ctx = readContext(MenubarMenuContext);
  if (!ctx) {
    throw new Error(
      "Menubar menu parts must be rendered inside <MenubarMenu>.",
    );
  }
  return ctx;
}

export type MenubarProps = HostIntrinsicElements["div"];

export function Menubar({
  "aria-label": ariaLabel = "Menu bar",
  class: className,
  mix,
  children,
  ...props
}: MenubarProps): FigNode {
  const bar = useMenubar();

  return (
    <MenubarContext value={bar}>
      <div
        aria-label={ariaLabel}
        class={cn(
          "bg-background flex h-9 w-fit items-center gap-1 rounded-md border p-1 shadow-xs",
          className,
        )}
        data-slot="menubar"
        mix={[bar.root(), mix]}
        {...props}
      >
        {children}
      </div>
    </MenubarContext>
  );
}

export interface MenubarMenuProps extends MenuOptions<string> {
  children?: FigNode;
}

export function MenubarMenu({
  children,
  ...options
}: MenubarMenuProps): FigNode {
  const menu = useMenu<string>(options);
  const position = usePopupPosition({
    align: "start",
    collisionPadding: 8,
    open: menu.open,
    side: "bottom",
    sideOffset: 4,
  });

  return (
    <MenubarMenuContext value={{ menu, position }}>
      {children}
    </MenubarMenuContext>
  );
}

export type MenubarTriggerProps = HostIntrinsicElements["button"];

export function MenubarTrigger({
  class: className,
  mix,
  ...props
}: MenubarTriggerProps): FigNode {
  const bar = readContext(MenubarContext);
  const { menu, position } = useMenubarMenuContext();

  return (
    <button
      class={cn(
        "flex items-center rounded-sm px-2 py-1 text-sm font-medium outline-hidden select-none cursor-default hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground",
        className,
      )}
      data-slot="menubar-trigger"
      data-state={menu.open ? "open" : "closed"}
      mix={[bar?.trigger(menu) ?? menu.trigger(), position.anchor(), mix]}
      {...props}
    />
  );
}

export type MenubarContentProps = HostIntrinsicElements["div"];

export function MenubarContent({
  class: className,
  mix,
  children,
  ...props
}: MenubarContentProps): FigNode {
  const { menu, position } = useMenubarMenuContext();

  return (
    <div
      class="fig-popup z-50"
      data-slot="menubar-positioner"
      data-state={menu.open ? "open" : "closed"}
      mix={[menu.menu(), position.popup(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_CONTENT_CLASS, "min-w-[12rem]", className)}
        data-slot="menubar-content"
      >
        {children}
      </div>
    </div>
  );
}

export function MenubarGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div class={className} data-slot="menubar-group" role="group" {...props} />
  );
}

export interface MenubarLabelProps extends ElementProps<"div"> {
  inset?: boolean;
}

export function MenubarLabel({
  inset,
  class: className,
  ...props
}: MenubarLabelProps): FigNode {
  return (
    <div
      class={cn(MENU_LABEL_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="menubar-label"
      {...props}
    />
  );
}

export interface MenubarItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  inset?: boolean;
  variant?: "default" | "destructive";
  closeOnSelect?: boolean;
  onSelect?: (details: MenuSelectDetails) => void;
}

export function MenubarItem({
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
}: MenubarItemProps): FigNode {
  const { menu } = useMenubarMenuContext();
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
      data-slot="menubar-item"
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

export interface MenubarCheckboxItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  checked: boolean;
  closeOnSelect?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function MenubarCheckboxItem({
  value,
  checked,
  disabled,
  closeOnSelect = false,
  onCheckedChange,
  class: className,
  mix,
  children,
  ...props
}: MenubarCheckboxItemProps): FigNode {
  const { menu } = useMenubarMenuContext();
  const autoId = useId();
  const itemValue = value ?? autoId;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="menubar-checkbox-item"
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

export interface MenubarRadioGroupProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: FigNode;
}

export function MenubarRadioGroup({
  value,
  onValueChange,
  children,
}: MenubarRadioGroupProps): FigNode {
  return (
    <RadioGroupContext value={{ onValueChange, value }}>
      <div data-slot="menubar-radio-group" role="group">
        {children}
      </div>
    </RadioGroupContext>
  );
}

export interface MenubarRadioItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value: string;
  closeOnSelect?: boolean;
}

export function MenubarRadioItem({
  value,
  disabled,
  closeOnSelect = false,
  class: className,
  mix,
  children,
  ...props
}: MenubarRadioItemProps): FigNode {
  const { menu } = useMenubarMenuContext();
  const radio = readContext(RadioGroupContext);
  const checked = radio?.value === value;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="menubar-radio-item"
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

export function MenubarSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(MENU_SEPARATOR_CLASS, className)}
      data-slot="menubar-separator"
      role="separator"
      {...props}
    />
  );
}

export function MenubarShortcut({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      class={cn(MENU_SHORTCUT_CLASS, className)}
      data-slot="menubar-shortcut"
      {...props}
    />
  );
}

export interface MenubarSubProps extends MenuSubmenuOptions<string> {
  value?: string;
  children?: FigNode;
}

export function MenubarSub({
  value,
  children,
  ...options
}: MenubarSubProps): FigNode {
  const parent = useMenubarMenuContext();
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
    <MenubarMenuContext value={{ menu: sub, position }}>
      {children}
    </MenubarMenuContext>
  );
}

export interface MenubarSubTriggerProps extends ElementProps<"button"> {
  inset?: boolean;
}

export function MenubarSubTrigger({
  inset,
  class: className,
  mix,
  children,
  ...props
}: MenubarSubTriggerProps): FigNode {
  const { menu, position } = useMenubarMenuContext();
  return (
    <button
      class={cn(MENU_SUB_TRIGGER_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="menubar-sub-trigger"
      mix={[menu.trigger(), position.anchor(), menuSubTriggerPointer, mix]}
      {...props}
    >
      {children}
      <ChevronRightIcon class="ml-auto size-4" />
    </button>
  );
}

export type MenubarSubContentProps = HostIntrinsicElements["div"];

export function MenubarSubContent({
  class: className,
  mix,
  children,
  ...props
}: MenubarSubContentProps): FigNode {
  const { menu, position } = useMenubarMenuContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="menubar-sub-positioner"
      mix={[menu.menu(), position.popup(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_SUB_CONTENT_CLASS, className)}
        data-slot="menubar-sub-content"
      >
        {children}
      </div>
    </div>
  );
}
