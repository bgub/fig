import { createMixin, type MixinContext } from "@bgub/fig";
import { bindPart, onAbort, sameValue } from "./parts.ts";
import { createDomRegistry } from "./registration.ts";

export interface ListboxOptionConfig {
  readonly disabled: boolean;
  readonly textValue: string | undefined;
  readonly value: unknown;
}

export interface ListboxOption extends ListboxOptionConfig {
  readonly node: HTMLElement;
}

export type ListboxRegistry = ReturnType<typeof createListbox>;

export interface ListboxOptionMixinState {
  readonly highlighted: unknown;
  readonly idFor: (value: unknown, part: string) => string;
  readonly registry: ListboxRegistry;
}

export interface ListboxOptionState {
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly textValue: string | undefined;
  readonly value: unknown;
}

/** Shared option host semantics for listbox, select, and combobox. */
export const listboxOptionMixin = /* @__PURE__ */ createMixin(
  (
    context: MixinContext,
    state: ListboxOptionMixinState,
    own: ListboxOptionState,
  ) => {
    const disabled = own.disabled || context.props.disabled === true;
    return {
      "aria-disabled": disabled ? "true" : undefined,
      "aria-selected": own.selected ? "true" : "false",
      bind: bindPart(context, state.registry, (node, signal) =>
        state.registry.bindOption(node, signal, {
          disabled,
          textValue: own.textValue,
          value: own.value,
        }),
      ),
      "data-disabled": disabled ? "" : undefined,
      "data-highlighted": sameValue(state.highlighted, own.value)
        ? ""
        : undefined,
      "data-selected": own.selected ? "" : undefined,
      id: context.props.id ?? state.idFor(own.value, "option"),
      role: "option",
      type:
        context.type === "button"
          ? (context.props.type ?? "button")
          : undefined,
      tabindex: -1,
    };
  },
);

/** Ordered option registration and active-descendant movement. */
export function createListbox(
  name: string,
  registrationChanged: () => void,
  initial: unknown = null,
) {
  const registry = createDomRegistry<ListboxOption>({
    container: '[role="listbox"]',
    item: '[role="option"]',
    name,
    registrationChanged,
  });
  let search = "";
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  function bindContainer(node: HTMLElement, signal: AbortSignal): void {
    if (!registry.bindContainer(node, signal)) return;
    onAbort(signal, () => {
      clearTimeout(searchTimer);
      searchTimer = undefined;
      search = "";
    });
  }

  function bindOption(
    node: HTMLElement,
    signal: AbortSignal,
    config: ListboxOptionConfig,
  ): void {
    registry.bindEntry(node, signal, { ...config, node });
  }

  function option(
    value: unknown,
    mounted: readonly ListboxOption[] = registry.items(),
  ): ListboxOption | undefined {
    return mounted.find((entry) => sameValue(entry.value, value));
  }

  function move(current: unknown, key: string): ListboxOption | undefined {
    const enabled = registry.items().filter((entry) => !entry.disabled);
    const count = enabled.length;
    if (!count) return;
    if (key === "Home") return enabled[0];
    if (key === "End") return enabled[count - 1];
    if (key !== "ArrowDown" && key !== "ArrowUp") return;
    const currentIndex = enabled.findIndex((entry) =>
      sameValue(entry.value, current),
    );
    const delta = key === "ArrowDown" ? 1 : -1;
    return enabled[
      currentIndex === -1
        ? delta > 0
          ? 0
          : count - 1
        : (currentIndex + delta + count) % count
    ];
  }

  function typeahead(current: unknown, key: string): ListboxOption | undefined {
    if (key.length !== 1 || key === " ") return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      search = "";
    }, 500);
    const normalized = key.toLocaleLowerCase();
    const repeated = search.length === 1 && search === normalized;
    search = repeated ? search : search + normalized;
    const enabled = registry.items().filter((entry) => !entry.disabled);
    const currentIndex = enabled.findIndex((entry) =>
      sameValue(entry.value, current),
    );
    const start = currentIndex === -1 ? 0 : currentIndex + (repeated ? 1 : 0);
    for (let offset = 0; offset < enabled.length; offset += 1) {
      const candidate = enabled[(start + offset) % enabled.length]!;
      const text =
        candidate.textValue ?? candidate.node.textContent?.trim() ?? "";
      if (text.toLocaleLowerCase().startsWith(search)) return candidate;
    }
    return;
  }

  return {
    // Keyboard events can arrive before the previous highlight renders.
    cursor: initial,
    bindContainer,
    bindOption,
    containerNode: registry.containerNode,
    move,
    option,
    optionAt: registry.itemAt,
    options: registry.items,
    typeahead,
  };
}
