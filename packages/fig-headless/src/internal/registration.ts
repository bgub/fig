import { assertUniqueValues } from "./diagnostics.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export interface PartRegistration<Value> {
  readonly node: HTMLElement;
  readonly value: Value;
}

/** Registration data changes without ending the committed host lifetime. */
export function createPartCollection<Value>(changed: () => void = () => {}) {
  const entries = new Map<
    HTMLElement,
    { node: HTMLElement; value: Value; signal: AbortSignal }
  >();
  function bind(node: HTMLElement, signal: AbortSignal, value: Value): boolean {
    const previous = entries.get(node);
    if (previous?.signal === signal) {
      previous.value = value;
      // Host props such as id/form can change even when metadata is equal.
      changed();
      return false;
    }
    const entry = { node, signal, value };
    entries.set(node, entry);
    changed();
    signal.addEventListener(
      "abort",
      () => {
        if (entries.get(node) !== entry) return;
        entries.delete(node);
        changed();
      },
      { once: true },
    );
    return true;
  }
  return {
    bind,
    get: (node: HTMLElement): Value | undefined => entries.get(node)?.value,
    items: (): readonly PartRegistration<Value>[] => [...entries.values()],
  };
}

/** One role, with cleanup guarded by lifetime identity, not node identity. */
export function createPartSlot(changed: () => void = () => {}) {
  let current: { node: HTMLElement; signal: AbortSignal } | null = null;
  function bind(node: HTMLElement, signal: AbortSignal): boolean {
    if (current?.node === node && current.signal === signal) {
      changed();
      return false;
    }
    const registration = { node, signal };
    current = registration;
    changed();
    signal.addEventListener(
      "abort",
      () => {
        if (current !== registration) return;
        current = null;
        changed();
      },
      { once: true },
    );
    return true;
  }
  return { bind, node: () => current?.node ?? null };
}

export interface DomRegistryOptions {
  /** Selector for the owning container, such as `[role="tablist"]`. */
  readonly container: string;
  /** Selector for items inside it, such as `[role="tab"]`. */
  readonly item: string;
  /** Pattern name used by development diagnostics. */
  readonly name: string;
  /**
   * Runs whenever the mounted set changes, including binds that belong to the
   * root's own render. Roots use it to reconcile against the committed DOM.
   * A widget that renders nothing from registration can leave it out.
   */
  readonly registrationChanged?: () => void;
}

/**
 * DOM-ordered item registration inside a single owning container. The live DOM
 * is the source of truth for order and membership; the registry only tracks
 * per-host metadata keyed by element lifetime.
 */
export function createDomRegistry<
  Item extends { readonly node: HTMLElement; readonly value: unknown },
>(options: DomRegistryOptions) {
  const { container: containerSelector, item: itemSelector } = options;
  const container = createPartSlot(options.registrationChanged);
  const registrations = createPartCollection<Item>(options.registrationChanged);

  function bindContainer(node: HTMLElement, signal: AbortSignal): boolean {
    const attached = container.bind(node, signal);
    if (__DEV__) items();
    return attached;
  }

  function bindEntry(
    node: HTMLElement,
    signal: AbortSignal,
    entry: Item,
  ): void {
    registrations.bind(node, signal, entry);
    if (__DEV__) items();
  }

  function containerNode(): HTMLElement | null {
    return container.node();
  }

  /** Every mounted item this container owns, in DOM order. */
  function items(): readonly Item[] {
    const owner = container.node();
    if (owner === null) return [];
    const ordered: Item[] = [];
    for (const node of owner.querySelectorAll<HTMLElement>(itemSelector)) {
      const registration = registrations.get(node);
      if (
        registration !== undefined &&
        node.closest(containerSelector) === owner
      ) {
        ordered.push(registration);
      }
    }
    if (__DEV__) assertUniqueValues(ordered, `${options.name} item`);
    return ordered;
  }

  /** The registered item an event happened inside, when this container owns it. */
  function itemAt(target: EventTarget | null): Item | undefined {
    if (!(target instanceof Element)) return undefined;
    const owner = container.node();
    if (owner === null) return undefined;
    const node = target.closest<HTMLElement>(itemSelector);
    if (node === null || node.closest(containerSelector) !== owner) {
      return undefined;
    }
    return registrations.get(node);
  }

  return {
    bindContainer,
    bindEntry,
    containerNode,
    itemAt,
    items,
  };
}
