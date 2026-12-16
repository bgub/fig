import { createContext, type FigNode, readContext, useId } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import {
  type MenuOptions,
  type MenuParts,
  type MenuSelectDetails,
  useMenu,
} from "@bgub/fig-headless/menu";
import {
  type MenuSubmenuOptions,
  useMenuSubmenu,
} from "@bgub/fig-headless/menu/submenu";
import {
  type PopupPositionOptions,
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

export interface MenuSurfaceContextValue {
  menu: MenuParts<string>;
  position: PopupPositionParts | null;
}

const DropdownMenuContext = createContext<MenuSurfaceContextValue | null>(null);
const RadioGroupContext = createContext<{
  value?: string;
  onValueChange?: (value: string) => void;
} | null>(null);

function useDropdownMenuContext(): MenuSurfaceContextValue {
  const ctx = readContext(DropdownMenuContext);
  if (!ctx) {
    throw new Error(
      "DropdownMenu parts must be rendered inside <DropdownMenu>.",
    );
  }
  return ctx;
}

export interface DropdownMenuProps
  extends MenuOptions<string>, Omit<PopupPositionOptions, "open"> {
  children?: FigNode;
}

export function DropdownMenu({
  side = "bottom",
  align = "start",
  sideOffset = 4,
  alignOffset = 0,
  collisionPadding = 8,
  trackAnchorAnimation,
  children,
  ...options
}: DropdownMenuProps): FigNode {
  const menu = useMenu<string>(options);
  const position = usePopupPosition({
    align,
    alignOffset,
    collisionPadding,
    open: menu.open,
    side,
    sideOffset,
    trackAnchorAnimation,
  });

  return (
    <DropdownMenuContext value={{ menu, position }}>
      {children}
    </DropdownMenuContext>
  );
}

export type DropdownMenuTriggerProps = HostIntrinsicElements["button"];

export function DropdownMenuTrigger({
  mix,
  ...props
}: DropdownMenuTriggerProps): FigNode {
  const { menu, position } = useDropdownMenuContext();
  return (
    <button
      data-slot="dropdown-menu-trigger"
      data-state={menu.open ? "open" : "closed"}
      mix={[menu.trigger(), position?.anchor(), mix]}
      {...props}
    />
  );
}

export type DropdownMenuContentProps = HostIntrinsicElements["div"];

export function DropdownMenuContent({
  class: className,
  mix,
  children,
  ...props
}: DropdownMenuContentProps): FigNode {
  const { menu, position } = useDropdownMenuContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="dropdown-menu-positioner"
      data-state={menu.open ? "open" : "closed"}
      mix={[menu.menu(), position?.popup(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_CONTENT_CLASS, className)}
        data-slot="dropdown-menu-content"
      >
        {children}
      </div>
    </div>
  );
}

export function DropdownMenuGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={className}
      data-slot="dropdown-menu-group"
      role="group"
      {...props}
    />
  );
}

export interface DropdownMenuLabelProps extends ElementProps<"div"> {
  inset?: boolean;
}

export function DropdownMenuLabel({
  inset,
  class: className,
  ...props
}: DropdownMenuLabelProps): FigNode {
  return (
    <div
      class={cn(MENU_LABEL_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="dropdown-menu-label"
      {...props}
    />
  );
}

export interface DropdownMenuItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  inset?: boolean;
  variant?: "default" | "destructive";
  closeOnSelect?: boolean;
  onSelect?: (details: MenuSelectDetails) => void;
}

export function DropdownMenuItem({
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
}: DropdownMenuItemProps): FigNode {
  const { menu } = useDropdownMenuContext();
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
      data-slot="dropdown-menu-item"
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

export interface DropdownMenuCheckboxItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value?: string;
  checked: boolean;
  closeOnSelect?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function DropdownMenuCheckboxItem({
  value,
  checked,
  disabled,
  closeOnSelect = false,
  onCheckedChange,
  class: className,
  mix,
  children,
  ...props
}: DropdownMenuCheckboxItemProps): FigNode {
  const { menu } = useDropdownMenuContext();
  const autoId = useId();
  const itemValue = value ?? autoId;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="dropdown-menu-checkbox-item"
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

export interface DropdownMenuRadioGroupProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: FigNode;
}

export function DropdownMenuRadioGroup({
  value,
  onValueChange,
  children,
}: DropdownMenuRadioGroupProps): FigNode {
  return (
    <RadioGroupContext value={{ onValueChange, value }}>
      <div data-slot="dropdown-menu-radio-group" role="group">
        {children}
      </div>
    </RadioGroupContext>
  );
}

export interface DropdownMenuRadioItemProps extends Omit<
  ElementProps<"button">,
  "value"
> {
  value: string;
  closeOnSelect?: boolean;
}

export function DropdownMenuRadioItem({
  value,
  disabled,
  closeOnSelect = false,
  class: className,
  mix,
  children,
  ...props
}: DropdownMenuRadioItemProps): FigNode {
  const { menu } = useDropdownMenuContext();
  const radio = readContext(RadioGroupContext);
  const checked = radio?.value === value;

  return (
    <button
      class={cn(MENU_CHECKABLE_ITEM_CLASS, className)}
      data-slot="dropdown-menu-radio-item"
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

export function DropdownMenuSeparator({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(MENU_SEPARATOR_CLASS, className)}
      data-slot="dropdown-menu-separator"
      role="separator"
      {...props}
    />
  );
}

export function DropdownMenuShortcut({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  return (
    <span
      class={cn(MENU_SHORTCUT_CLASS, className)}
      data-slot="dropdown-menu-shortcut"
      {...props}
    />
  );
}

export interface DropdownMenuSubProps extends MenuSubmenuOptions<string> {
  value?: string;
  children?: FigNode;
}

export function DropdownMenuSub({
  value,
  children,
  ...options
}: DropdownMenuSubProps): FigNode {
  const parent = useDropdownMenuContext();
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
    <DropdownMenuContext value={{ menu: sub, position }}>
      {children}
    </DropdownMenuContext>
  );
}

export interface DropdownMenuSubTriggerProps extends ElementProps<"button"> {
  inset?: boolean;
}

export function DropdownMenuSubTrigger({
  inset,
  class: className,
  mix,
  children,
  ...props
}: DropdownMenuSubTriggerProps): FigNode {
  const { menu, position } = useDropdownMenuContext();
  return (
    <button
      class={cn(MENU_SUB_TRIGGER_CLASS, className)}
      data-inset={inset ? "" : undefined}
      data-slot="dropdown-menu-sub-trigger"
      mix={[menu.trigger(), position?.anchor(), menuSubTriggerPointer, mix]}
      {...props}
    >
      {children}
      <ChevronRightIcon class="ml-auto size-4" />
    </button>
  );
}

export type DropdownMenuSubContentProps = HostIntrinsicElements["div"];

export function DropdownMenuSubContent({
  class: className,
  mix,
  children,
  ...props
}: DropdownMenuSubContentProps): FigNode {
  const { menu, position } = useDropdownMenuContext();
  return (
    <div
      class="fig-popup z-50"
      data-slot="dropdown-menu-sub-positioner"
      mix={[menu.menu(), position?.popup(), mix]}
      {...props}
    >
      <div
        class={cn(MENU_SUB_CONTENT_CLASS, className)}
        data-slot="dropdown-menu-sub-content"
      >
        {children}
      </div>
    </div>
  );
}
