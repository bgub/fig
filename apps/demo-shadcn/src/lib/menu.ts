import type { MixinDescriptor } from "@bgub/fig";
import { on } from "@bgub/fig-dom";

/**
 * Shared pointer behavior and Vega class recipes for DropdownMenu,
 * ContextMenu, and Menubar. Item actions use headless per-item `onSelect`.
 */

function isPointer(event: PointerEvent): boolean {
  return event.pointerType !== "touch";
}

/**
 * Headless menus keep pointer hover separate from DOM focus. These menus opt
 * into Base UI's single highlight: moving the pointer over an item focuses it,
 * so keyboard and pointer share one highlight and only one row is lit.
 */
const focusOnPointerMove = on("pointermove", (event) => {
  if (!isPointer(event)) return;
  const item = event.currentTarget as HTMLElement;
  if (item.hasAttribute("data-disabled")) return;
  if (item.ownerDocument.activeElement !== item) {
    item.focus({ preventScroll: true });
  }
});

/** Leaving an item hands focus back to its menu so no row stays lit. */
const blurOnPointerLeave = on("pointerleave", (event) => {
  if (!isPointer(event)) return;
  const item = event.currentTarget as HTMLElement;
  if (item.ownerDocument.activeElement !== item) return;
  item.closest<HTMLElement>("[role=menu]")?.focus({ preventScroll: true });
});

export const menuItemPointer: readonly MixinDescriptor[] = [
  focusOnPointerMove,
  blurOnPointerLeave,
];

/**
 * Submenu triggers keep focus when the pointer leaves toward their submenu;
 * moving focus to the parent menu would close the submenu.
 */
export const menuSubTriggerPointer: readonly MixinDescriptor[] = [
  focusOnPointerMove,
];

export const MENU_CONTENT_CLASS =
  "fig-popup-surface min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md";

export const MENU_SUB_CONTENT_CLASS =
  "fig-popup-surface min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg";

export const MENU_ITEM_CLASS =
  "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm whitespace-nowrap outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground";

export const MENU_ITEM_DESTRUCTIVE_CLASS =
  "text-destructive focus:bg-destructive/10 focus:text-destructive dark:focus:bg-destructive/20 [&_svg]:!text-destructive";

/** Checkbox and radio rows: the indicator sits on the right (Vega). */
export const MENU_CHECKABLE_ITEM_CLASS = `${MENU_ITEM_CLASS} pr-8`;

export const MENU_INDICATOR_CLASS =
  "pointer-events-none absolute right-2 flex size-3.5 items-center justify-center";

export const MENU_SUB_TRIGGER_CLASS = `${MENU_ITEM_CLASS} aria-expanded:bg-accent aria-expanded:text-accent-foreground`;

export const MENU_LABEL_CLASS =
  "text-muted-foreground px-2 py-1.5 text-xs font-medium data-[inset]:pl-8";

export const MENU_SEPARATOR_CLASS = "bg-border -mx-1 my-1 h-px";

export const MENU_SHORTCUT_CLASS =
  "text-muted-foreground ml-auto pl-4 text-xs tracking-widest";
