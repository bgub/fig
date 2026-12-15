import {
  choose,
  createSelectionForm,
  exclude,
  type MultipleSelection,
  usePopupSelection,
} from "../internal/selection.ts";
import {
  createPartReference,
  type PartReference,
} from "../internal/part-reference.ts";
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
import { expectHost } from "../internal/diagnostics.ts";
import { usePartIds } from "../internal/ids.ts";
import {
  createListbox,
  type ListboxOption,
  listboxOptionMixin,
  type ListboxRegistry,
} from "../internal/listbox.ts";
import {
  bindPart,
  sameValue,
  setIdReference,
  triggerProps,
} from "../internal/parts.ts";
import { createPartSlot } from "../internal/registration.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";
import type {
  PopoverOpenChangeDetails,
  PopoverOpenChangeHandler,
} from "../popover/popover.tsx";
import { usePopupParts } from "../popover/registry.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type SelectOpenChangeDetails = PopoverOpenChangeDetails;
export type SelectOpenChangeHandler = PopoverOpenChangeHandler;
export type SelectValueChangeDetails = ChangeDetails;

export type SelectValueChangeHandler<Value = unknown> = (
  value: Value | null,
  details: SelectValueChangeDetails,
  signal: AbortSignal,
) => void;

export interface SelectOptionOptions {
  disabled?: boolean;
  /** Text used for typeahead when it differs from the host's text content. */
  textValue?: string;
}

export interface SelectOptions<Value = unknown> {
  multiple?: false;
  defaultOpen?: boolean;
  defaultValue?: Value | null;
  disabled?: boolean;
  /** Converts the selected identity to its submitted value. Defaults to String. */
  getFormValue?: (value: Value) => string;
  id?: string;
  name?: string;
  onOpenChange?: SelectOpenChangeHandler;
  onValueChange?: SelectValueChangeHandler<Value>;
  open?: boolean;
  readOnly?: boolean;
  value?: Value | null;
}

export interface SelectParts<Value = unknown> {
  readonly open: boolean;
  readonly value: Value | null;
  hiddenInput(): MixinDescriptor;
  option(value: Value, options?: SelectOptionOptions): MixinDescriptor;
  popup(): MixinDescriptor;
  setOpen(open: boolean): void;
  trigger(): MixinDescriptor;
}

export interface SelectProps<Value = unknown> extends SelectOptions<Value> {
  children: (select: SelectParts<Value>) => FigNode;
}

export interface MultipleSelectOptions<Value = unknown>
  extends
    Omit<
      SelectOptions<Value>,
      "value" | "defaultValue" | "onValueChange" | "multiple"
    >,
    MultipleSelection<Value> {}
export interface MultipleSelectParts<Value = unknown> extends Omit<
  SelectParts<Value>,
  "value" | "hiddenInput"
> {
  readonly value: readonly Value[];
  hiddenInput(value: Value): MixinDescriptor;
  remove(value: Value): void;
}
export interface MultipleSelectProps<
  Value = unknown,
> extends MultipleSelectOptions<Value> {
  children: (parts: MultipleSelectParts<Value>) => FigNode;
}

interface SelectState {
  readonly labels: WeakMap<HTMLElement, PartReference>;
  readonly bindForm: (node: HTMLElement, signal: AbortSignal) => void;
  readonly bindTrigger: (node: HTMLElement, signal: AbortSignal) => void;
  readonly disabled: boolean;
  readonly multiple: boolean;
  readonly highlighted: unknown;
  readonly idFor: (value: unknown, part: string) => string;
  readonly name: string | undefined;
  readonly open: boolean;
  readonly popover: ReturnType<typeof usePopupParts>;
  readonly empty: boolean;
  readonly triggerDisabled: boolean;
  readonly readOnly: boolean;
  readonly registry: ListboxRegistry;
  readonly select: (option: ListboxOption, event: Event) => void;
  readonly setHighlighted: (value: unknown, scroll: boolean) => void;
  readonly triggerId: string;
}

const selectTriggerBehavior = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: SelectState) => {
    const disabled = state.disabled || context.props.disabled === true;
    return {
      ...triggerProps(context, { disabled, id: state.triggerId }),
      "aria-activedescendant":
        state.open && state.highlighted !== null
          ? (state.registry.option(state.highlighted)?.node.id ??
            state.idFor(state.highlighted, "option"))
          : undefined,
      "aria-haspopup": "listbox",
      "data-placeholder": state.empty ? "" : undefined,
      "aria-readonly": state.readOnly ? "true" : undefined,
      "data-readonly": state.readOnly ? "" : undefined,
      disabled: disabled || undefined,
      bind: bindPart(context, state.registry, state.bindTrigger),
      mix: on("keydown", (event) => {
        if (
          event.defaultPrevented ||
          disabled ||
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        const open = state.popover.requested();
        const moved = state.registry.move(state.registry.cursor, event.key);
        if (moved) {
          event.preventDefault();
          state.setHighlighted(moved.value, true);
          if (!open) state.popover.setOpen(true);
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!open) {
            state.popover.setOpen(true);
            return;
          }
          const highlighted =
            state.registry.option(state.registry.cursor) ??
            state.registry.move(null, "Home");
          if (highlighted && !state.readOnly) state.select(highlighted, event);
          return;
        }
        const match = state.registry.typeahead(
          state.registry.cursor,
          event.key,
        );
        if (!match) return;
        state.setHighlighted(match.value, true);
        if (!open) {
          if (state.multiple) state.popover.setOpen(true);
          else if (!state.readOnly) state.select(match, event);
        }
      }),
      role: "combobox",
    };
  },
);

const selectTriggerMixin = /* @__PURE__ */ createMixin(
  (
    _context: MixinContext,
    state: SelectState,
    popoverTrigger: MixinDescriptor,
  ) => [popoverTrigger, selectTriggerBehavior(state)],
);

const selectPopupBehavior = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: SelectState) => {
    const label = createPartReference(
      context,
      "aria-labelledby",
      state.triggerId,
    );
    return {
      ...label.props,
      bind: bindPart(context, state.registry, (node, signal) => {
        state.labels.set(node, label);
        state.registry.bindContainer(node, signal);
      }),
      mix: [
        on("pointerdown", (event) => {
          if (state.registry.optionAt(event.target)) event.preventDefault();
        }),
        on("click", (event) => {
          if (event.defaultPrevented) return;
          const option = state.registry.optionAt(event.target);
          if (!option) return;
          if (option.disabled) event.preventDefault();
          else if (event.button === 0) state.select(option, event);
        }),
        on("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          const option = state.registry.optionAt(event.target);
          if (option && !option.disabled) {
            state.setHighlighted(option.value, false);
          }
        }),
      ],
      "aria-multiselectable": state.multiple ? "true" : undefined,
      role: "listbox",
    };
  },
);

const selectPopupMixin = /* @__PURE__ */ createMixin(
  (
    _context: MixinContext,
    state: SelectState,
    popoverPopup: MixinDescriptor,
  ) => [popoverPopup, selectPopupBehavior(state)],
);

const selectHiddenInputMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: SelectState, formValue: string) => {
    if (__DEV__) expectHost(context, "select hidden input", "input");
    return {
      disabled:
        state.disabled || state.triggerDisabled || context.props.disabled,
      name: context.props.name ?? state.name,
      type: "hidden",
      value: context.props.value ?? formValue,
      bind: bindPart(context, state.registry, state.bindForm),
    };
  },
);

/** Coordinates a custom select whose trigger, popup, and options are authored. */
export function useSelect<Value = unknown>(
  options: MultipleSelectOptions<Value>,
): MultipleSelectParts<Value>;
export function useSelect<Value = unknown>(
  options?: SelectOptions<Value>,
): SelectParts<Value>;
export function useSelect<Value = unknown>(
  options: SelectOptions<Value> | MultipleSelectOptions<Value> = {},
): SelectParts<Value> | MultipleSelectParts<Value> {
  const { disabled = false, multiple = false, readOnly = false } = options;
  const controlled = options.value !== undefined;
  const explicitDefault = options.defaultValue !== undefined;
  const registrationChanged = useRegistrationReconcile();
  const selection = usePopupSelection<Value>(options, registrationChanged);
  const values = selection.value;
  const value = values[0] ?? null;
  const [highlighted, setHighlightedState] = useState<{
    readonly value: unknown;
  }>(() => ({ value }));
  const [registry, labels, trigger, navigation, formReset] = useMemo(
    () =>
      [
        createListbox("select", registrationChanged, value),
        new WeakMap<HTMLElement, PartReference>(),
        createPartSlot(registrationChanged),
        { open: false } as { open: boolean; scrollTo?: { value: unknown } },
        createSelectionForm(values, selection.reset),
      ] as const,
    [],
  );
  const popup = usePopupParts(options, true);
  // A controlled opening can be accepted before the owner renders. Compose
  // keys against that request until the next render reasserts the prop.
  let pending: boolean | undefined;
  const popover = {
    ...popup,
    requested: () => pending ?? popup.requested(),
    setOpen(open: boolean) {
      const accepted = popup.setOpen(open);
      if (accepted && options.open !== undefined) pending = open;
      return accepted;
    },
  };
  const [triggerDisabled, setTriggerDisabled] = useState(false);
  const unavailable = () =>
    disabled || readOnly || !!trigger.node()?.matches(":disabled");
  const select = useStableEvent((option: ListboxOption, event: Event) => {
    if (option.disabled || unavailable()) return;
    formReset.flush();
    const previous = selection.current();
    const next = choose(previous, option.value as Value, multiple);
    if (
      !formReset.run(previous, next, () =>
        selection.request(() => next, createChangeDetails(event, option.node)),
      )
    )
      return;
    if (!multiple) popover.setOpen(false);
  });
  const remove = useStableEvent((item: Value, _signal: AbortSignal) => {
    if (unavailable()) return;
    formReset.flush();
    const previous = selection.current();
    const next = exclude(previous, item);
    formReset.run(previous, next, () =>
      selection.request(() => next, createChangeDetails(null)),
    );
  });
  const setHighlighted = useStableEvent(
    (next: unknown, scroll: boolean | undefined) => {
      if (scroll !== undefined)
        navigation.scrollTo = scroll ? { value: next } : undefined;
      if (!sameValue(registry.cursor, next)) {
        registry.cursor = next;
        setHighlightedState({ value: next });
      } else if (scroll) registrationChanged();
    },
  );

  useBeforePaint((signal) => {
    formReset.commit(values);
    const opening = popover.open && !navigation.open;
    navigation.open = popover.open;
    const mounted = registry.options();
    if (!multiple && !controlled && mounted.length) {
      if (
        value === null ? !explicitDefault : !registry.option(value, mounted)
      ) {
        const next = mounted.find((entry) => !entry.disabled)?.value ?? null;
        if (
          !sameValue(next, value) &&
          selection.request(
            () => (next === null ? [] : [next as Value]),
            createChangeDetails(null),
          )
        )
          setHighlighted(next, undefined);
      }
    }
    if (popover.open) {
      const next =
        registry.option(highlighted.value, mounted)?.disabled === false
          ? highlighted.value
          : registry.option(value, mounted)?.disabled === false
            ? value
            : (mounted.find((entry) => !entry.disabled)?.value ?? null);
      setHighlighted(next, undefined);
      // Wait until every layout hook (including optional positioning) has
      // applied its size constraints. Keep intent across interrupted commits.
      if (opening && !navigation.scrollTo)
        navigation.scrollTo = { value: next };
      const scrollTo = navigation.scrollTo;
      if (scrollTo && sameValue(scrollTo.value, next)) {
        queueMicrotask(() => {
          if (signal.aborted || navigation.scrollTo !== scrollTo) return;
          navigation.scrollTo = undefined;
          registry
            .option(next)
            ?.node.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        });
      } else navigation.scrollTo = undefined;
    } else {
      navigation.scrollTo = undefined;
      setHighlighted(value, undefined);
    }
    const triggerNode = trigger.node();
    const popupNode = registry.containerNode();
    const blocked = !!triggerNode?.matches(":disabled");
    if (blocked !== triggerDisabled) setTriggerDisabled(blocked);
    if (triggerNode && popupNode) {
      labels.get(popupNode)?.sync(popupNode, triggerNode.id);
      setIdReference(
        triggerNode,
        "aria-activedescendant",
        popover.open && highlighted.value !== null
          ? (registry.option(highlighted.value, mounted)?.node.id ??
              idFor(highlighted.value, "option"))
          : undefined,
      );
    }
  });

  const id = useId();
  const triggerId = `${id}-trigger`;
  const idFor = usePartIds();
  const getFormValue = options.getFormValue ?? String;
  const state: SelectState = {
    labels,
    bindForm: formReset.bind,
    bindTrigger: (node, signal) => {
      trigger.bind(node, signal);
      formReset.bind(node, signal);
    },
    disabled,
    multiple,
    empty: values.length === 0,
    triggerDisabled,
    highlighted: highlighted.value,
    idFor,
    name: options.name,
    open: popover.open,
    popover,
    readOnly,
    registry,
    select,
    setHighlighted,
    triggerId,
  };

  const parts = {
    open: popover.open,
    option: (optionValue: Value, optionOptions: SelectOptionOptions = {}) =>
      listboxOptionMixin(state, {
        disabled: !!optionOptions.disabled,
        selected: values.includes(optionValue),
        textValue: optionOptions.textValue,
        value: optionValue,
      }),
    popup: () => selectPopupMixin(state, popover.popover()),
    setOpen: (open: boolean) => popover.setOpen(open),
    trigger: () => selectTriggerMixin(state, popover.trigger()),
    value: multiple ? values : value,
    hiddenInput: (item?: Value) => {
      const current = multiple ? item : value;
      return selectHiddenInputMixin(
        state,
        !multiple && current === null ? "" : getFormValue(current as Value),
      );
    },
  };
  if (multiple) (parts as { remove?: typeof remove }).remove = remove;
  return parts as SelectParts<Value> | MultipleSelectParts<Value>;
}

/** {@link useSelect} as a render-callback component. */
export function Select<Value = unknown>(
  props: SelectProps<Value> | MultipleSelectProps<Value>,
): FigNode {
  return (
    props.children as (
      parts: SelectParts<Value> | MultipleSelectParts<Value>,
    ) => FigNode
  )(useSelect(props as SelectOptions<Value>));
}
