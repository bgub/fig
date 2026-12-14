import {
  choose,
  createSelectionForm,
  type MultipleSelection,
  sameValues,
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
  PopoverParts,
} from "../popover/popover.tsx";
import { usePopover } from "../popover/popover.tsx";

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
  readonly bindHiddenInput: (node: HTMLElement, signal: AbortSignal) => void;
  readonly bindTrigger: (node: HTMLElement, signal: AbortSignal) => void;
  readonly disabled: boolean;
  readonly multiple: boolean;
  readonly highlighted: unknown;
  readonly idFor: (value: unknown, part: string) => string;
  readonly name: string | undefined;
  readonly open: boolean;
  readonly popover: PopoverParts;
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
      "aria-readonly": state.readOnly ? "true" : undefined,
      "data-readonly": state.readOnly ? "" : undefined,
      disabled: disabled ? true : undefined,
      bind: bindPart(context, state.registry, state.bindTrigger),
      mix: on("keydown", (event) => {
        if (event.defaultPrevented) return;
        if (
          disabled ||
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        ) {
          return;
        }
        const moved = state.registry.move(state.highlighted, event.key);
        if (moved !== undefined) {
          event.preventDefault();
          state.setHighlighted(moved.value, true);
          if (!state.open) state.popover.setOpen(true);
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!state.open) {
            state.popover.setOpen(true);
            return;
          }
          const highlighted = state.registry.option(state.highlighted);
          if (highlighted !== undefined && !state.readOnly) {
            state.select(highlighted, event);
          }
          return;
        }
        const match = state.registry.typeahead(state.highlighted, event.key);
        if (match === undefined) return;
        state.setHighlighted(match.value, true);
        if (!state.open && state.multiple) state.popover.setOpen(true);
        else if (!state.open && !state.readOnly) state.select(match, event);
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
          if (state.registry.optionAt(event.target) !== undefined) {
            event.preventDefault();
          }
        }),
        on("click", (event) => {
          if (event.defaultPrevented) return;
          const option = state.registry.optionAt(event.target);
          if (option === undefined) return;
          if (option.disabled) event.preventDefault();
          else if (event.button === 0) state.select(option, event);
        }),
        on("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          const option = state.registry.optionAt(event.target);
          if (option !== undefined && !option.disabled) {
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
      disabled: state.disabled ? true : undefined,
      name: context.props.name ?? state.name,
      type: "hidden",
      value: context.props.value ?? formValue,
      bind: bindPart(context, state.registry, state.bindHiddenInput),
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
  const multiple = options.multiple === true;
  const { disabled = false, readOnly = false } = options;
  const controlled = options.value !== undefined;
  const explicitDefault = options.defaultValue !== undefined;
  const registrationChanged = useRegistrationReconcile();
  const selection = usePopupSelection<Value>(options, registrationChanged);
  const values = selection.value;
  const value = values[0] ?? null;
  const [highlighted, setHighlightedState] = useState<{
    readonly value: unknown;
  }>(() => ({ value }));
  const registry = useMemo(
    () => createListbox("select", registrationChanged),
    [],
  );
  const popover = usePopover({
    defaultOpen: options.defaultOpen,
    id: options.id,
    onOpenChange: options.onOpenChange,
    open: options.open,
  });
  const labels = useMemo(() => new WeakMap<HTMLElement, PartReference>(), []);
  const trigger = useMemo(() => createPartSlot(registrationChanged), []);
  const navigation = useMemo<{
    committed: readonly Value[];
    editToken: number;
    notified: readonly Value[] | undefined;
    open: boolean;
    resetting: boolean;
    scrollTo?: { value: unknown };
  }>(
    () => ({
      committed: values,
      editToken: 0,
      notified: undefined,
      open: false,
      resetting: false,
    }),
    [],
  );
  const formReset = useMemo(
    () =>
      createSelectionForm(
        () => {
          navigation.resetting = true;
          selection.reset();
        },
        () => {
          const token = navigation.editToken;
          return () => navigation.editToken === token;
        },
      ),
    [],
  );
  const select = useStableEvent((option: ListboxOption, event: Event) => {
    if (
      disabled ||
      readOnly ||
      option.disabled ||
      trigger.node()?.matches(":disabled")
    )
      return;
    const before = navigation.committed;
    const previous = selection.current();
    const next = choose(previous, option.value as Value, multiple);
    if (!selection.request(() => next, createChangeDetails(event, option.node)))
      return;
    navigation.editToken++;
    if (!sameValues(previous, next) && navigation.committed === before) {
      if (formReset.notify()) navigation.notified = next;
    }
    if (!multiple) popover.setOpen(false);
  });
  const remove = useStableEvent((item: Value, _signal: AbortSignal) => {
    if (disabled || readOnly || trigger.node()?.matches(":disabled")) return;
    const before = navigation.committed;
    const previous = selection.current();
    const next = previous.filter((value) => !sameValue(item, value));
    if (selection.request(() => next, createChangeDetails(null))) {
      navigation.editToken++;
      if (!sameValues(previous, next) && navigation.committed === before) {
        if (formReset.notify()) navigation.notified = next;
      }
    }
  });
  const setHighlighted = useStableEvent(
    (next: unknown, scroll: boolean | undefined) => {
      if (scroll !== undefined)
        navigation.scrollTo = scroll ? { value: next } : undefined;
      if (!sameValue(highlighted.value, next)) {
        setHighlightedState({ value: next });
      } else if (scroll) registrationChanged();
    },
  );

  useBeforePaint((signal) => {
    if (!sameValues(navigation.committed, values)) {
      navigation.committed = values;
      if (
        !navigation.resetting &&
        (navigation.notified === undefined ||
          !sameValues(navigation.notified, values))
      ) {
        formReset.notify();
      }
    }
    navigation.notified = undefined;
    navigation.resetting = false;
    formReset.sync();
    const opening = popover.open && !navigation.open;
    navigation.open = popover.open;
    const mounted = registry.options();
    if (!multiple && !controlled && mounted.length > 0) {
      const selected =
        value === null ? undefined : registry.option(value, mounted);
      const shouldRepair =
        (value !== null && selected === undefined) ||
        (value === null && !explicitDefault);
      if (shouldRepair) {
        const fallback = mounted.find((entry) => !entry.disabled);
        const next = fallback === undefined ? null : fallback.value;
        if (!sameValue(next, value)) {
          const details = createChangeDetails(null);
          if (
            selection.request(
              () => (next === null ? [] : [next as Value]),
              details,
            )
          ) {
            setHighlighted(next, undefined);
          }
        }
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
      if (opening && navigation.scrollTo === undefined)
        navigation.scrollTo = { value: next };
      const scrollTo = navigation.scrollTo;
      if (scrollTo !== undefined && sameValue(scrollTo.value, next)) {
        queueMicrotask(() => {
          if (signal.aborted || navigation.scrollTo !== scrollTo) return;
          navigation.scrollTo = undefined;
          registry
            .option(next)
            ?.node.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        });
      } else navigation.scrollTo = undefined;
    } else navigation.scrollTo = undefined;
    const triggerNode = trigger.node();
    const popupNode = registry.containerNode();
    if (triggerNode !== null && popupNode !== null) {
      labels.get(popupNode)?.sync(popupNode, triggerNode.id);
      const optionId =
        popover.open && highlighted.value !== null
          ? (registry.option(highlighted.value, mounted)?.node.id ??
            idFor(highlighted.value, "option"))
          : undefined;
      setIdReference(triggerNode, "aria-activedescendant", optionId);
    }
  });

  const id = useId();
  const triggerId = `${id}-trigger`;
  const idFor = usePartIds();
  const getFormValue = options.getFormValue ?? String;
  const state: SelectState = {
    labels,
    bindHiddenInput: formReset.bind,
    bindTrigger: (node, signal) => {
      trigger.bind(node, signal);
      formReset.bind(node, signal);
    },
    disabled,
    multiple,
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

  const parts: Omit<SelectParts<Value>, "value" | "hiddenInput"> = {
    open: popover.open,
    option: (optionValue, optionOptions = {}) =>
      listboxOptionMixin(state, {
        disabled: optionOptions.disabled === true,
        selected: values.includes(optionValue),
        textValue: optionOptions.textValue,
        value: optionValue,
      }),
    popup: () => selectPopupMixin(state, popover.popover()),
    setOpen: (open) => popover.setOpen(open),
    trigger: () => selectTriggerMixin(state, popover.trigger()),
  };
  if (multiple)
    return {
      ...parts,
      value: values,
      hiddenInput: (item) => selectHiddenInputMixin(state, getFormValue(item)),
      remove,
    };
  return {
    ...parts,
    value,
    hiddenInput: () =>
      selectHiddenInputMixin(state, value === null ? "" : getFormValue(value)),
  };
}

/** {@link useSelect} as a render-callback component. */
export function Select<Value = unknown>(
  props: SelectProps<Value> | MultipleSelectProps<Value>,
): FigNode {
  return props.multiple
    ? props.children(useSelect(props))
    : props.children(useSelect(props));
}
