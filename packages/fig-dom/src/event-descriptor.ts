import type { MixinDescriptor } from "@bgub/fig";
import { eventMixin, hostEvents } from "@bgub/fig/internal";

/** Describes event options. */
export type EventOptions = Pick<AddEventListenerOptions, "capture" | "passive">;

/** Describes event callback. */
export type EventCallback<E extends Event = Event> = (
  event: E,
  signal: AbortSignal,
) => void;

/** Which listener an event needs. */
export interface ListenerKind {
  readonly type: string;
  readonly capture: boolean;
  readonly passive: boolean;
}

export interface NativeEventDescriptor<
  E extends Event = Event,
> extends ListenerKind {
  readonly slot: string;
  readonly callback: EventCallback<E>;
  readonly restore?: undefined;
}

/** Resets a controlled element after its handlers have seen an edit. */
export interface RestoreDescriptor extends ListenerKind {
  readonly slot: string;
  readonly callback?: undefined;
  readonly restore: (element: Element) => void;
}

/**
 * Declares one native listener for an element's `mix` prop. Bubbling
 * events follow the logical Fig tree through portals; non-bubbling events,
 * including `focus` and `blur`, attach directly with native semantics.
 */
export function on<K extends keyof HTMLElementEventMap>(
  type: K,
  callback: EventCallback<HTMLElementEventMap[K]>,
  options?: EventOptions,
): MixinDescriptor;
/** On. */
export function on<E extends Event = Event>(
  type: string,
  callback: EventCallback<E>,
  options?: EventOptions,
): MixinDescriptor;
/** On. */
export function on(
  type: string,
  callback: EventCallback,
  options?: EventOptions,
): MixinDescriptor {
  const event: NativeEventDescriptor = {
    slot: "0",
    type,
    callback,
    capture: options?.capture === true,
    passive: options?.passive === true,
  };
  return eventMixin(event);
}

export function eventDescriptorsFromProps(
  props: object,
): readonly NativeEventDescriptor[] {
  return hostEvents(props) as readonly NativeEventDescriptor[];
}
