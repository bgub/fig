import {
  createMixin,
  type MixinContext,
  type MixinDescriptor,
} from "@bgub/fig";
import { markClientOnlyHostBehavior, mixinSlot } from "@bgub/fig/internal";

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

const NativeEventDescriptorsSymbol = Symbol.for("fig.native-event-descriptors");

let eventMixin:
  | ((
      type: string,
      callback: EventCallback,
      options?: EventOptions,
    ) => MixinDescriptor)
  | null = null;

function getEventMixin() {
  return (eventMixin ??= createMixin(
    (
      context: MixinContext,
      type: string,
      callback: EventCallback,
      options?: EventOptions,
    ) => {
      markClientOnlyHostBehavior(context, "on()");
      const props = context.props as EventDescriptorProps;
      let descriptors = props[NativeEventDescriptorsSymbol];
      if (descriptors === undefined) {
        descriptors = [];
        // Non-enumerable: a spread copy of resolved host props must not share
        // this array — the copied `mix` re-resolves into a fresh one.
        Object.defineProperty(props, NativeEventDescriptorsSymbol, {
          configurable: true,
          value: descriptors,
        });
      }
      descriptors.push({
        callback,
        capture: options?.capture === true,
        passive: options?.passive === true,
        slot: mixinSlot(context),
        type,
      });
    },
  ));
}

interface EventDescriptorProps {
  [NativeEventDescriptorsSymbol]?: NativeEventDescriptor[];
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
  return getEventMixin()(type, callback, options);
}

const emptyEventDescriptors: readonly never[] = [];

export function eventDescriptorsFromProps(
  props: object,
): readonly NativeEventDescriptor[] {
  return (
    (props as EventDescriptorProps)[NativeEventDescriptorsSymbol] ??
    emptyEventDescriptors
  );
}
