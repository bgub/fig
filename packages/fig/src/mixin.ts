import type { Props } from "./element.ts";
import { type RenderDispatcher, setCurrentDispatcher } from "./hooks.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** Describes mixin context. */
export interface MixinContext {
  /** The intrinsic host name receiving this mixin. */
  readonly type: string;
  /** Props composed by the host and every preceding mixin. */
  readonly props: Readonly<Props>;
  /** Whether this mixin is the last writer of a composed prop. Read at commit. */
  readonly owns: (prop: string) => boolean;
}

/** Describes empty mixin value. */
export type EmptyMixinValue = false | 0 | 0n | "" | null | undefined;

/** Describes mixin input. */
export type MixinInput =
  | MixinDescriptor
  | EmptyMixinValue
  | ReadonlyArray<MixinInput>;

/** Describes mixin result. */
export type MixinResult = Props | MixinInput;

/** Describes mixin type. */
export type MixinType<TArgs extends unknown[] = unknown[]> = (
  context: MixinContext,
  ...args: TArgs
) => MixinResult;

type MixinRuntimeType = (
  context: MixinContext,
  ...args: unknown[]
) => MixinResult;

/** Describes mixin descriptor. */
export interface MixinDescriptor {
  readonly $$typeof: symbol;
  readonly args: readonly unknown[];
  readonly type: MixinRuntimeType;
}

/** Describes mixin factory. */
export type MixinFactory<TArgs extends unknown[]> = (
  ...args: TArgs
) => MixinDescriptor;

// Registered symbols: descriptors and contexts must stay recognizable when
// duplicate copies of this module are live (linked source next to a
// prebundled copy).
/** The Fig mixin symbol. */
export const FigMixinSymbol = Symbol.for("fig.mixin");
const FigMixinSlotSymbol = Symbol.for("fig.mixin-slot");
const FigHostEventsSymbol = Symbol.for("fig.host-events");
const FigClientOnlyHostBehaviorSymbol = Symbol.for(
  "fig.client-only-host-behavior",
);
type HiddenHostProps = object & {
  mix?: unknown;
  [FigClientOnlyHostBehaviorSymbol]?: string;
  [FigHostEventsSymbol]?: HostEvent[];
};

/** A native listener that a renderer attaches to a host. */
export interface HostEvent {
  readonly slot: string;
}

/** Creates a render-time host behavior for the `mix` prop. */
export function createMixin<TArgs extends unknown[]>(
  type: MixinType<TArgs>,
): MixinFactory<TArgs> {
  const runtimeType = type as MixinRuntimeType;
  const descriptorType = __DEV__ ? guardMixinType(runtimeType) : runtimeType;
  return (...args) => ({
    $$typeof: FigMixinSymbol,
    args,
    type: descriptorType,
  });
}

/** Creates a mixin that only adds an event. */
export function eventMixin(event: HostEvent): MixinDescriptor {
  return { $$typeof: FigMixinSymbol, args: [event], type: addEvent };
}

const addEvent = ((context: MixinRuntimeContext, event: HostEvent) => {
  const props = context.props as HiddenHostProps;
  if (props[FigHostEventsSymbol] === undefined)
    hide(props, FigHostEventsSymbol, []);
  pushEvent(props[FigHostEventsSymbol]!, event, mixinSlot(context));
}) as MixinRuntimeType;

function pushEvent(events: HostEvent[], event: HostEvent, slot: string): void {
  events.push(slot === event.slot ? event : { ...event, slot });
}

// Most hosts with a mix only have events. Those stay in the mix until a
// renderer needs them, since resolving them is slow.
function hasOnlyEvents(mix: unknown): boolean {
  return Array.isArray(mix)
    ? mix.every(hasOnlyEvents)
    : emptyMixinValue(mix) || (isMixinDescriptor(mix) && mix.type === addEvent);
}

function collectEvents(events: HostEvent[], mix: unknown, slot: string): void {
  if (Array.isArray(mix)) {
    for (let index = 0; index < mix.length; index += 1)
      collectEvents(events, mix[index], `${slot}.${index}`);
  } else if (isMixinDescriptor(mix) && mix.type === addEvent) {
    pushEvent(events, mix.args[0] as HostEvent, slot);
  }
}

const noHostEvents: readonly HostEvent[] = [];

/** Reads the events of resolved host props. */
export function hostEvents(props: object): readonly HostEvent[] {
  const { mix, [FigHostEventsSymbol]: resolved } = props as HiddenHostProps;
  if (resolved !== undefined) return resolved;
  if (!mix) return noHostEvents;
  if (isMixinDescriptor(mix) && mix.type === addEvent)
    return mix.args as HostEvent[];
  const events: HostEvent[] = [];
  collectEvents(events, mix, "0");
  return events;
}

const maximumResolvedMixins = 1024;

/** Resolves host mix. */
export function resolveHostMix<P extends Props>(type: string, input: P): P {
  if (hasOnlyEvents(input.mix)) return input;
  // Deleting it from a copy would make the props slower to read.
  const { mix, ...rest } = input;
  const props: Props = rest;
  let resolvedMixins = 0;
  let owners: Map<string, string> | undefined;

  function resolve(value: unknown, slot: string): void {
    if (emptyMixinValue(value)) return;
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        resolve(value[index], `${slot}.${index}`);
      }
      return;
    }
    if (!isMixinDescriptor(value)) {
      throw new Error(
        `The mix prop on <${type}> must contain descriptors created by createMixin().`,
      );
    }

    resolvedMixins += 1;
    if (resolvedMixins > maximumResolvedMixins) {
      throw new Error(
        `The mix prop on <${type}> resolved more than ${maximumResolvedMixins} mixins.`,
      );
    }

    const context: MixinRuntimeContext = {
      [FigMixinSlotSymbol]: slot,
      props,
      type,
      owns: (prop) => owners?.get(prop) === slot,
    };
    const result = value.type(context, ...value.args);
    if (emptyMixinValue(result)) return;

    if (isMixinDescriptor(result) || Array.isArray(result)) {
      resolve(result, `${slot}.result`);
      return;
    }
    if (typeof result !== "object") {
      throw new Error(
        `A mixin on <${type}> must return host props, more mixins, or nothing.`,
      );
    }
    const returnedProps = result as Props;

    if (
      "children" in returnedProps ||
      "key" in returnedProps ||
      "unsafeHTML" in returnedProps
    ) {
      throw new Error(
        `A mixin on <${type}> cannot return children, key, or unsafeHTML.`,
      );
    }

    const { mix: nestedMix, ...patch } = returnedProps;
    Object.assign(props, patch);
    owners ??= new Map();
    for (const name of Object.keys(patch)) owners.set(name, slot);
    resolve(nestedMix, `${slot}.mix`);
  }

  resolve(mix, "0");
  props.mix = mix;
  return props as P;
}

interface MixinRuntimeContext extends MixinContext {
  readonly [FigMixinSlotSymbol]: string;
}

/** Mixin slot. */
export function mixinSlot(context: MixinContext): string {
  return (context as MixinRuntimeContext)[FigMixinSlotSymbol];
}

/** Marks client only host props. */
export function markClientOnlyHostProps(props: object, behavior: string): void {
  if ((props as HiddenHostProps)[FigClientOnlyHostBehaviorSymbol] === undefined)
    hide(props, FigClientOnlyHostBehaviorSymbol, behavior);
}

/** Client only host behavior. */
export function clientOnlyHostBehavior(props: object): string | undefined {
  return hostEvents(props).length > 0
    ? "on()"
    : (props as HiddenHostProps)[FigClientOnlyHostBehaviorSymbol];
}

// Not enumerable: a spread copy must not share it. The copied `mix` resolves
// again.
function hide(props: object, key: symbol, value: unknown): void {
  Object.defineProperty(props, key, { configurable: true, value });
}

function emptyMixinValue(value: unknown): value is EmptyMixinValue {
  return (
    value === false ||
    value === 0 ||
    value === 0n ||
    value === "" ||
    value === null ||
    value === undefined
  );
}

function isMixinDescriptor(value: unknown): value is MixinDescriptor {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === FigMixinSymbol
  );
}

// Dev-only: the wrapper lives in the createMixin module copy, so it guards the
// dispatcher used by hooks imported alongside that factory even when another
// linked or prebundled copy resolves the descriptor.
function guardMixinType(type: MixinRuntimeType): MixinRuntimeType {
  return (context, ...args) => {
    const previousDispatcher = setCurrentDispatcher(
      mixinDispatcher(context.type, mixinSlot(context)),
    );
    try {
      return type(context, ...args);
    } finally {
      setCurrentDispatcher(previousDispatcher);
    }
  };
}

function mixinDispatcher(type: string, slot: string): RenderDispatcher {
  return new Proxy({} as RenderDispatcher, {
    get(_target, property) {
      throw new Error(
        `A mixin on <${type}> (slot ${slot}) called ${String(property)}. ` +
          "Mixins are pure render-time code: hooks and read verbs belong to " +
          "the component; host lifetimes belong in returned on() or bind " +
          "behavior.",
      );
    },
  });
}
