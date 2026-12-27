import {
  createElement,
  type ElementType,
  type FigNode,
  type Props,
} from "./element.ts";
import { readPromise } from "./hooks.ts";
import { deliveredAssets, type FigAssetResource } from "./resource.ts";
import { isThenable, trackThenable } from "./thenables.ts";

/** Describes payload client reference. */
export interface PayloadClientReference {
  assets?: readonly FigAssetResource[];
  exportName?: string;
  id: string;
  ssr?: boolean;
}

/** Describes resolve client reference. */
export type ResolveClientReference = (
  reference: PayloadClientReference,
) => ElementType<any> | PromiseLike<ElementType<any>> | undefined;

/**
 * A caller-owned stateful resolver: a `ResolveClientReference` that also
 * owns component identity. Decodes given one (as `resolveClientReference`)
 * resolve every client reference to a single resolver-owned wrapper per
 * reference id, so re-decoding a payload updates islands in place instead
 * of remounting them. The caller owns the lifetime: drop entries when their
 * modules change (HMR) or the manifest swaps.
 */
export interface PayloadClientReferenceResolver {
  (
    reference: PayloadClientReference,
  ): ElementType<any> | PromiseLike<ElementType<any>> | undefined;
  clear(): void;
  delete(id: string): boolean;
}

const resolverEntries = new WeakMap<
  ResolveClientReference,
  Map<string, ElementType<any>>
>();

/** Creates payload client reference resolver. */
export function createPayloadClientReferenceResolver(
  resolve: ResolveClientReference,
): PayloadClientReferenceResolver {
  const entries = new Map<string, ElementType<any>>();
  const resolver = Object.assign(
    (reference: PayloadClientReference) => resolve(reference),
    {
      clear: (): void => entries.clear(),
      delete: (id: string): boolean => entries.delete(id),
    },
  );
  resolverEntries.set(resolver, entries);
  return resolver;
}

export interface ElementDelivery {
  assets: readonly FigAssetResource[];
  gate: Promise<void> | undefined;
}

// Delivery belongs to the decoded element, not its stable component type. A
// newer decode therefore cannot re-suspend an already-mounted island.
export const elementDelivery = new WeakMap<Props, ElementDelivery>();

export function resolveClientComponent(
  resolve: ResolveClientReference | undefined,
  reference: PayloadClientReference,
  hasAssets: boolean,
): ElementType<any> {
  const entries = resolve && resolverEntries.get(resolve);
  const existing = entries?.get(reference.id);
  if (existing !== undefined) return existing;

  let resolved: ReturnType<ResolveClientReference>;
  try {
    resolved = resolve?.(reference);
  } catch (error) {
    resolved = Promise.reject(error);
  }

  if (resolved === undefined) {
    // Never cache a missing manifest entry: a later decode may resolve it.
    return function PayloadUnresolvedClientComponent(): never {
      throw new Error(
        `Cannot render client reference "${reference.id}" because decodePayloadStream was not configured with a matching resolveClientReference.`,
      );
    };
  }

  // A direct synchronous component needs no wrapper when identity does not
  // need resolver ownership and the reference has no assets. Whether this decode
  // gates or retains them must not matter: useId would differ between decodes.
  const direct = entries === undefined && !isThenable(resolved);
  if (direct && !hasAssets) return resolved as ElementType<any>;

  const owner = direct && typeof resolved === "function" ? resolved : undefined;
  const component =
    (owner && componentWrappers.get(owner)) ??
    clientReferenceWrapper(resolved, reference.id);
  if (owner !== undefined) componentWrappers.set(owner, component);
  entries?.set(reference.id, component);
  return component;
}

// Keeps the identity of a wrapped component stable across decodes.
const componentWrappers = new WeakMap<object, ElementType<any>>();

function clientReferenceWrapper(
  resolved: ElementType<any> | PromiseLike<ElementType<any>>,
  referenceId: string,
): ElementType<any> {
  let render: (props: Props) => FigNode;
  if (isThenable(resolved)) {
    const pending = Promise.resolve(resolved as PromiseLike<ElementType<any>>);
    trackThenable(pending);
    let type: ElementType<any> | null = null;
    render = (props) => {
      type ??= clientReferenceType(readPromise(pending), referenceId);
      return createElement(type, props);
    };
  } else {
    const component = resolved as ElementType<any>;
    render = (props) => createElement(component, props);
  }

  function PayloadClientContent(content: {
    gate?: Promise<void>;
    props: Props;
  }): FigNode {
    if (content.gate !== undefined) readPromise(content.gate);
    return render(content.props);
  }

  return function PayloadClientComponent(props: Props): FigNode {
    const delivery = elementDelivery.get(props);
    const content = createElement(PayloadClientContent, {
      gate: delivery?.gate,
      props,
    });
    return delivery?.assets.length
      ? deliveredAssets(delivery.assets, content)
      : content;
  };
}

function clientReferenceType(value: unknown, id: string): ElementType<any> {
  if (typeof value === "function") return value as ElementType<any>;
  throw new Error(`Client reference "${id}" did not resolve to a component.`);
}
