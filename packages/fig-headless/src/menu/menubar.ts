import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  useMemo,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { createComposite, isNativeEnabled } from "../internal/composite.ts";
import { bindPart } from "../internal/parts.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";
import type { MenuParts } from "./menu.tsx";

export interface MenubarParts {
  root(): MixinDescriptor;
  trigger<Value>(menu: MenuParts<Value>): MixinDescriptor;
}

export interface MenubarProps {
  children: (bar: MenubarParts) => FigNode;
}

type BarMenu = Pick<MenuParts, "open" | "setOpen" | "trigger">;
type Bar = ReturnType<typeof createBar>;

function createBar(changed: () => void) {
  const registry = createComposite<{
    node: HTMLElement;
    disabled: boolean;
    value: BarMenu;
  }>({
    container: '[role="menubar"]',
    item: '[role="menuitem"][aria-haspopup="menu"]',
    name: "menubar",
    registrationChanged: changed,
  });
  let current: HTMLElement | undefined;
  let previouslyOpen: HTMLElement[] = [];
  function rove(node?: HTMLElement) {
    current = node;
    const items = registry.items();
    if (!items.some((item) => item.node === current && isNativeEnabled(item)))
      current = items.find(isNativeEnabled)?.node;
    for (const item of items)
      item.node.tabIndex = item.node === current ? 0 : -1;
  }
  let active: ReturnType<typeof registry.itemAt>;
  function switchTo(node: HTMLElement) {
    const next = registry.itemAt(node);
    const previous = active;
    if (!previous || !next || previous === next || !isNativeEnabled(next))
      return;
    active = next;
    previous.value.setOpen(false);
    next.node.focus();
    next.value.setOpen(true);
  }
  return {
    registry,
    switchTo,
    sync() {
      // Native auto popovers already exclude peers. Reconcile explicit opens
      // as well, including the hidden fallback without a native top layer.
      const open = registry.items().filter((item) => item.value.open);
      // Only a new opening supersedes a peer. Controlled menus can refuse
      // to close, and reconciliation must not retry that request forever.
      const next = open.find((item) => !previouslyOpen.includes(item.node));
      active = next ?? open[0];
      previouslyOpen = open.map((item) => item.node);
      if (next)
        for (const item of open) if (item !== next) item.value.setOpen(false);
      rove(next?.node ?? current);
    },
    events: [
      on("focusin", (event) => {
        const item = registry.itemAt(event.target);
        if (item) rove(item.node);
      }),
      on("keydown", (event) => {
        if (event.defaultPrevented || event.isComposing) return;
        const trigger = registry.itemAt(event.target);
        if (event.key === "Tab") {
          // Events from inside a menu already run Menu's dismissal policy.
          if (trigger) active?.value.setOpen(false);
          return;
        }
        const moved = registry.moveFocus(
          event,
          { orientation: "horizontal", loop: true },
          active ?? trigger,
        );
        if (moved) switchTo(moved.node);
      }),
    ],
  };
}

const root = /* @__PURE__ */ createMixin((context, bar: Bar) => ({
  role: "menubar",
  bind: bindPart(context, bar, bar.registry.bindContainer),
  mix: bar.events,
}));

const trigger = /* @__PURE__ */ createMixin(
  (context, bar: Bar, menu: BarMenu) => ({
    role: "menuitem",
    bind: bindPart(context, bar, (node, signal) =>
      bar.registry.bindEntry(node, signal, {
        node,
        value: menu,
        disabled: false,
      }),
    ),
    mix: on("pointerenter", (event) => {
      if (event.pointerType !== "touch")
        bar.switchTo(event.currentTarget as HTMLElement);
    }),
  }),
);

const barTrigger = /* @__PURE__ */ createMixin(
  (_context, bar: Bar, menu: BarMenu) => [menu.trigger(), trigger(bar, menu)],
);

/** Compose ordinary Menu roots under one roving tab stop. */
export function useMenubar(): MenubarParts {
  const changed = useRegistrationReconcile();
  const bar = useMemo(() => createBar(changed), []);
  useBeforePaint(() => {
    bar.sync();
  });
  // Both methods close over the stable registry. A registration-only render
  // must not invalidate context consumers and rebind the menu's trigger.
  return useMemo<MenubarParts>(
    () => ({
      root: () => root(bar),
      trigger: (menu) => barTrigger(bar, menu),
    }),
    [],
  );
}

export function Menubar(props: MenubarProps): FigNode {
  return props.children(useMenubar());
}
