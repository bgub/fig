import {
  createMixin,
  type FigNode,
  type MixinContext,
  type MixinDescriptor,
  useBeforePaint,
  useId,
  useMemo,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type ChangeDetails,
  createChangeDetails,
} from "../internal/changes.ts";
import { bindPart, onAbort } from "../internal/parts.ts";
import { menuController, registerMenuController } from "./controller.ts";
import { type MenuOptions, type MenuParts, useMenu } from "./menu.tsx";

export interface ContextMenuOptions<
  Value = unknown,
> extends MenuOptions<Value> {
  disabled?: boolean;
}

export interface ContextMenuProps<
  Value = unknown,
> extends ContextMenuOptions<Value> {
  children: (menu: MenuParts<Value>) => FigNode;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface ContextPress {
  readonly button: number;
  readonly buttons: number;
  readonly controller: AbortController;
  readonly pointerId: number;
  readonly pointerType: string;
  event?: MouseEvent;
}

function isContextPress(event: PointerEvent): boolean {
  return (
    event.pointerType !== "touch" &&
    (event.button === 2 || (event.button === 0 && event.ctrlKey))
  );
}

function matchesPress(
  press: ContextPress,
  event: MouseEvent | KeyboardEvent,
): event is MouseEvent {
  if (!(event instanceof MouseEvent)) return false;
  if (typeof PointerEvent !== "undefined" && event instanceof PointerEvent) {
    if (
      event.pointerType === "" ||
      event.pointerType === "touch" ||
      event.pointerType !== press.pointerType ||
      event.pointerId !== press.pointerId
    )
      return false;
  }
  if (press.buttons !== 0 && event.buttons === 0) return false;
  if (press.button === 2) return event.button === 2;
  return event.button === 2 || (event.button === 0 && event.ctrlKey);
}

interface TriggerState {
  readonly bind: (node: HTMLElement, signal: AbortSignal) => void;
  readonly disabled: boolean;
  readonly id: string;
  readonly open: boolean;
  readonly popupId: string;
  readonly press: (event: PointerEvent, signal: AbortSignal) => void;
  readonly show: (event: MouseEvent | KeyboardEvent) => void;
}

const contextTriggerMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: TriggerState) => {
    const disabled = state.disabled || context.props.disabled === true;
    return {
      "aria-disabled": disabled ? "true" : undefined,
      "aria-controls": state.popupId,
      "aria-expanded": state.open ? "true" : "false",
      "aria-haspopup": "menu",
      bind: bindPart(context, state.bind, state.bind),
      "data-disabled": disabled ? "" : undefined,
      "data-open": state.open ? "" : undefined,
      id: context.props.id ?? state.id,
      // A context area may be an ordinary div. It must be reachable by the
      // keyboard, and capable of receiving focus back when the menu closes.
      tabindex: context.props.tabindex ?? 0,
      type:
        context.type === "button"
          ? (context.props.type ?? "button")
          : undefined,
      mix: [
        on("pointerdown", (event, signal) => {
          if (!disabled && isContextPress(event)) state.press(event, signal);
        }),
        on("contextmenu", (event) => {
          if (disabled || event.defaultPrevented) return;
          state.show(event);
        }),
        on("keydown", (event) => {
          if (
            disabled ||
            event.defaultPrevented ||
            event.isComposing ||
            event.keyCode === 229 ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return;
          if (
            event.key === "ContextMenu" ||
            (event.key === "F10" && event.shiftKey)
          )
            state.show(event);
        }),
      ],
    };
  },
);

/** Optional point-positioned menu; ordinary clicks retain their native action. */
export function useContextMenu<Value = unknown>(
  options: ContextMenuOptions<Value> = {},
): MenuParts<Value> {
  const id = useId();
  const popupId = options.id ?? `${id}-context-menu`;
  const tracker = useMemo<{
    activation?: ChangeDetails;
    deferred?: AbortController;
    press?: ContextPress;
  }>(() => ({}), []);
  const positioner = useMemo(createContextPositioner, []);
  const [point, setPoint] = useState<Point | null>(null);
  const menu = useMenu<Value>({
    ...options,
    skipDisabled: true,
    id: popupId,
    onOpenChange: (open, details, signal) => {
      const { activation } = tracker;
      options.onOpenChange?.(open, activation ?? details, signal);
      if (activation?.isCanceled) details.cancel();
    },
  });
  const controller = menuController(menu);
  const openAt = useStableEvent((event: MouseEvent | KeyboardEvent) => {
    const trigger = controller.triggerNode();
    if (options.disabled || !trigger || trigger.matches(":disabled")) return;
    if (event instanceof KeyboardEvent) {
      // Recompute from the element on resize/scroll for keyboard invocation.
      setPoint(null);
    } else setPoint({ x: event.clientX, y: event.clientY });
    tracker.activation = createChangeDetails(event, trigger);
    try {
      menu.setOpen(true);
    } finally {
      tracker.activation = undefined;
    }
  });

  function cancelPending() {
    tracker.press?.controller.abort();
    tracker.deferred?.abort();
  }

  const setOpen = useStableEvent((next: boolean) => {
    cancelPending();
    menu.setOpen(next);
  });

  function scheduleOpen(
    event: MouseEvent,
    owner: Document,
    lifetime: AbortSignal,
  ) {
    tracker.deferred?.abort();
    if (lifetime.aborted) return;
    const deferred = new AbortController();
    tracker.deferred = deferred;
    const signal = AbortSignal.any([lifetime, deferred.signal]);
    const cancel = () => deferred.abort();
    const timer = setTimeout(() => {
      if (signal.aborted) return;
      cancel();
      openAt(event);
    }, 0);
    onAbort(signal, () => {
      clearTimeout(timer);
      if (tracker.deferred === deferred) tracker.deferred = undefined;
    });
    owner.addEventListener("pointerdown", cancel, { capture: true, signal });
    owner.defaultView?.addEventListener("blur", cancel, { signal });
  }

  // Some engines fire contextmenu before pointerup. An auto popover opened
  // mid-press or during pointerup capture can be dismissed by the very release
  // that opened it; wait for the macrotask after pointerup so native light
  // dismiss settles before opening.
  function startPress(event: PointerEvent, lifetime: AbortSignal) {
    cancelPending();
    const doc = controller.triggerNode()?.ownerDocument;
    if (!doc) return;
    const press: ContextPress = {
      button: event.button,
      buttons: event.buttons,
      controller: new AbortController(),
      pointerId: event.pointerId,
      pointerType: event.pointerType,
    };
    tracker.press = press;
    const signal = AbortSignal.any([lifetime, press.controller.signal]);
    const cancel = () => press.controller.abort();
    onAbort(signal, () => {
      if (tracker.press === press) tracker.press = undefined;
    });
    const finish = (end: PointerEvent) => {
      if (end.pointerId !== press.pointerId) return;
      const contextEvent = end.type === "pointerup" ? press.event : undefined;
      cancel();
      if (contextEvent) scheduleOpen(contextEvent, doc, lifetime);
    };
    doc.addEventListener(
      "pointerdown",
      (next) => {
        if (next !== event) cancel();
      },
      { capture: true, signal },
    );
    doc.addEventListener("pointerup", finish, { capture: true, signal });
    doc.addEventListener("pointercancel", finish, { capture: true, signal });
    doc.defaultView?.addEventListener("blur", cancel, { signal });
  }

  function show(event: MouseEvent | KeyboardEvent) {
    const trigger = controller.triggerNode();
    if (!trigger || trigger.matches(":disabled")) return;
    event.preventDefault();
    if (tracker.press && matchesPress(tracker.press, event)) {
      tracker.press.event = event;
      return;
    }
    cancelPending();
    openAt(event);
  }

  useBeforePaint((signal) => {
    onAbort(signal, () => {
      positioner.stop();
      cancelPending();
    });
  }, []);
  useBeforePaint(() => {
    positioner.sync(
      menu.open ? controller.popup() : null,
      controller.triggerNode(),
      point,
    );
  });

  const parts: MenuParts<Value> = {
    ...menu,
    setOpen,
    trigger: (): MixinDescriptor =>
      contextTriggerMixin({
        bind: controller.bindTrigger,
        disabled: options.disabled === true,
        id: `${id}-trigger`,
        open: menu.open,
        popupId,
        press: startPress,
        show,
      }),
  };
  registerMenuController(parts, controller);
  return parts;
}

/** {@link useContextMenu} as a render-callback component. */
export function ContextMenu<Value = unknown>(
  props: ContextMenuProps<Value>,
): FigNode {
  return props.children(useContextMenu(props));
}

/** Retains observation across renders; only changed hosts replace listeners. */
function createContextPositioner() {
  let currentPopup: HTMLElement | null = null;
  let currentTrigger: HTMLElement | null = null;
  let currentPoint: Point | null = null;
  let cleanup: (() => void) | undefined;
  let reposition = () => {};

  function stop() {
    cleanup?.();
    cleanup = undefined;
    currentPopup = null;
    currentTrigger = null;
    reposition = () => {};
  }

  function sync(
    popup: HTMLElement | null,
    trigger: HTMLElement | null,
    point: Point | null,
  ) {
    currentPoint = point;
    if (popup !== currentPopup || trigger !== currentTrigger) {
      stop();
      if (popup !== null && trigger !== null) {
        currentPopup = popup;
        currentTrigger = trigger;
        cleanup = observe(popup, trigger);
      }
    }
    reposition();
  }

  function observe(popup: HTMLElement, trigger: HTMLElement): () => void {
    const view = popup.ownerDocument.defaultView;
    if (view === null) return () => {};
    // Point positioning deliberately replaces CSS anchor placement only for
    // this optional widget. Keep authored inline styles intact on teardown.
    const properties = [
      "position",
      "right",
      "bottom",
      "margin",
      "position-area",
      "left",
      "top",
      "max-width",
      "max-height",
      "box-sizing",
      "overflow",
    ] as const;
    const previous = new Map<string, readonly [string, string]>();
    const applied = new Map<string, string>();
    const restore = () => {
      for (const property of properties) {
        const original = previous.get(property);
        if (
          original === undefined ||
          popup.style.getPropertyValue(property) !== applied.get(property)
        )
          continue;
        const [value, priority] = original;
        if (value) popup.style.setProperty(property, value, priority);
        else popup.style.removeProperty(property);
      }
      applied.clear();
    };
    const write = (property: string, value: string) => {
      popup.style.setProperty(property, value);
      applied.set(property, popup.style.getPropertyValue(property));
    };
    let maxWidth = "";
    let maxHeight = "";
    const position = () => {
      const triggerRect = trigger.getBoundingClientRect();
      const direction = view.getComputedStyle(trigger).direction;
      const rtl = direction
        ? direction === "rtl"
        : trigger.closest("[dir]")?.getAttribute("dir") === "rtl";
      const origin = currentPoint ?? {
        x: rtl ? triggerRect.right : triggerRect.left,
        y: triggerRect.bottom,
      };
      const viewport = view.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? view.innerWidth;
      const height = viewport?.height ?? view.innerHeight;
      const scale = effectiveZoom(popup);
      const availableWidth = `${Math.max(0, width - 16) / scale}px`;
      const availableHeight = `${Math.max(0, height - 16) / scale}px`;
      write(
        "max-width",
        !maxWidth || maxWidth === "none"
          ? availableWidth
          : `min(${maxWidth}, ${availableWidth})`,
      );
      write(
        "max-height",
        !maxHeight || maxHeight === "none"
          ? availableHeight
          : `min(${maxHeight}, ${availableHeight})`,
      );
      const rect = popup.getBoundingClientRect();
      const x = rtl ? origin.x - rect.width : origin.x;
      const y =
        origin.y + rect.height > top + height - 8
          ? origin.y - rect.height
          : origin.y;
      write(
        "left",
        `${Math.max(left + 8, Math.min(x, left + width - rect.width - 8)) / scale}px`,
      );
      write(
        "top",
        `${Math.max(top + 8, Math.min(y, top + height - rect.height - 8)) / scale}px`,
      );
    };
    reposition = () => {
      // New authored props/classes may change while open. Remove only values
      // still owned by us before reading the author's current constraints.
      restore();
      for (const property of properties)
        previous.set(property, [
          popup.style.getPropertyValue(property),
          popup.style.getPropertyPriority(property),
        ]);
      const authored = view.getComputedStyle(popup);
      maxWidth = authored.maxWidth;
      maxHeight = authored.maxHeight;
      write("position", "fixed");
      write("right", "auto");
      write("bottom", "auto");
      write("margin", "0");
      write("position-area", "none");
      write("box-sizing", "border-box");
      write("overflow", "auto");
      position();
    };
    let frame: number | undefined;
    const schedule = () => {
      if (frame !== undefined) return;
      frame = view.requestAnimationFrame(() => {
        frame = undefined;
        position();
      });
    };
    view.addEventListener("resize", schedule);
    view.addEventListener("scroll", schedule, true);
    view.visualViewport?.addEventListener("resize", schedule);
    view.visualViewport?.addEventListener("scroll", schedule);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(schedule);
    observer?.observe(popup);
    observer?.observe(trigger);
    return () => {
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      view.removeEventListener("resize", schedule);
      view.removeEventListener("scroll", schedule, true);
      view.visualViewport?.removeEventListener("resize", schedule);
      view.visualViewport?.removeEventListener("scroll", schedule);
      observer?.disconnect();
      restore();
    };
  }
  return { sync, stop };
}

/** CSS zoom changes the coordinate space of fixed top-layer descendants. */
function effectiveZoom(node: HTMLElement): number {
  const native = (node as HTMLElement & { currentCSSZoom?: number })
    .currentCSSZoom;
  if (native !== undefined && Number.isFinite(native) && native > 0)
    return native;
  const view = node.ownerDocument.defaultView;
  if (view === null) return 1;
  let zoom = 1;
  let current: Element | null = node;
  while (current !== null) {
    const value = view.getComputedStyle(current).getPropertyValue("zoom");
    const factor = parseFloat(value) / (value.endsWith("%") ? 100 : 1);
    if (Number.isFinite(factor) && factor > 0) zoom *= factor;
    if (current.parentElement !== null) current = current.parentElement;
    else {
      const root = current.getRootNode();
      current = root instanceof ShadowRoot ? root.host : null;
    }
  }
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}
