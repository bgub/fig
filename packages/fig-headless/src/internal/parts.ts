import type { MixinContext } from "@bgub/fig";
import { type Binding, hostBinding } from "@bgub/fig-dom";

export interface ActivatableItem {
  readonly disabled: boolean;
  readonly node: HTMLElement;
  readonly value: unknown;
}

/** Composes a widget's element binding after any the caller authored. */
export function bindPart(
  context: MixinContext,
  owner: object,
  bind: (node: HTMLElement, signal: AbortSignal) => void,
): Binding {
  return [
    context.props.bind,
    hostBinding(context, owner, (node, signal) => {
      if (node instanceof HTMLElement) bind(node, signal);
    }),
  ];
}

/**
 * How every widget reacts to a click on one of its items: targets the
 * container does not own are ignored, a disabled item cancels the default
 * action instead of activating, and only the primary button activates.
 */
export function activateOnClick<Item extends ActivatableItem>(
  registry: { itemAt(target: EventTarget | null): Item | undefined },
  activate: (item: Item, event: MouseEvent) => void,
): (event: MouseEvent) => void {
  return (event) => {
    if (event.defaultPrevented) return;
    const item = registry.itemAt(event.target);
    if (item === undefined) return;
    if (item.disabled) {
      event.preventDefault();
      return;
    }
    if (event.button === 0) activate(item, event);
  };
}

/**
 * The host props every activating item shares. Disabled items stay focusable
 * so their state stays discoverable: explicit widget disability uses ARIA
 * instead of native `disabled`. Otherwise preserve the caller's native prop.
 */
export function triggerProps(
  context: MixinContext,
  options: { readonly disabled: boolean; readonly id?: string },
) {
  return {
    "aria-disabled": options.disabled ? "true" : undefined,
    "data-disabled": options.disabled ? "" : undefined,
    disabled: context.props.disabled,
    id: context.props.id ?? options.id,
    type:
      context.type === "button" ? (context.props.type ?? "button") : undefined,
  };
}

/** Whether another handler or an input method already used a key press. */
export function isKeyTaken(event: KeyboardEvent): boolean {
  return event.defaultPrevented || event.isComposing || event.keyCode === 229;
}

/** Whether a key press is free for a widget shortcut that takes no modifier. */
export function isPlainKey(event: KeyboardEvent): boolean {
  return !(
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  );
}

/** Points an ARIA relationship at an id, or removes it when there is none. */
export function setIdReference(
  node: HTMLElement,
  name: string,
  id: string | undefined,
): void {
  if (id) node.setAttribute(name, id);
  else node.removeAttribute(name);
}

export function sameValue(left: unknown, right: unknown): boolean {
  return left === right || Object.is(left, right);
}

export function onAbort(signal: AbortSignal, callback: () => void): void {
  signal.addEventListener("abort", callback, { once: true });
}
