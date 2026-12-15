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
import { createAnchoredPopup } from "../internal/anchored-popup.ts";
import {
  type ChangeDetails,
  createChangeDetails,
} from "../internal/changes.ts";
import {
  requestChanges,
  useControllableValue,
} from "../internal/controllable-value.ts";
import {
  assertControlLabel,
  expectHost,
  expectPopupId,
} from "../internal/diagnostics.ts";
import { usePartIds } from "../internal/ids.ts";
import {
  createListbox,
  type ListboxOption,
  listboxOptionMixin,
  type ListboxRegistry,
} from "../internal/listbox.ts";
import type {
  OpenChangeDetails,
  OpenChangeHandler,
} from "../internal/open-state.ts";
import { usePopupState } from "../internal/popup-state.ts";
import { bindPart, sameValue, setIdReference } from "../internal/parts.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type ComboboxOpenChangeDetails = OpenChangeDetails;
export type ComboboxOpenChangeHandler = OpenChangeHandler;
export type ComboboxInputValueChangeDetails = ChangeDetails;
export type ComboboxValueChangeDetails = ChangeDetails;

export type ComboboxInputValueChangeHandler = (
  value: string,
  details: ComboboxInputValueChangeDetails,
  signal: AbortSignal,
) => void;

export type ComboboxValueChangeHandler<Value = unknown> = (
  value: Value | null,
  details: ComboboxValueChangeDetails,
  signal: AbortSignal,
) => void;

export interface ComboboxOptionOptions {
  disabled?: boolean;
  /** Text written to the input when this option is selected. */
  textValue?: string;
}

export interface ComboboxOptions<Value = unknown> {
  multiple?: false;
  /** Render the list in document flow instead of the native top layer. */
  inline?: boolean;
  defaultInputValue?: string;
  defaultOpen?: boolean;
  defaultValue?: Value | null;
  disabled?: boolean;
  /** Converts the selected identity to its submitted value. Defaults to String. */
  getFormValue?: (value: Value) => string;
  id?: string;
  inputValue?: string;
  name?: string;
  onInputValueChange?: ComboboxInputValueChangeHandler;
  onOpenChange?: ComboboxOpenChangeHandler;
  onValueChange?: ComboboxValueChangeHandler<Value>;
  open?: boolean;
  readOnly?: boolean;
  value?: Value | null;
}

export interface ComboboxParts<Value = unknown> {
  readonly inputValue: string;
  readonly open: boolean;
  readonly value: Value | null;
  hiddenInput(): MixinDescriptor;
  input(): MixinDescriptor;
  option(value: Value, options?: ComboboxOptionOptions): MixinDescriptor;
  popup(): MixinDescriptor;
  setOpen(open: boolean): void;
}

export interface ComboboxProps<Value = unknown> extends ComboboxOptions<Value> {
  children: (combobox: ComboboxParts<Value>) => FigNode;
}

export interface MultipleComboboxOptions<Value = unknown>
  extends
    Omit<
      ComboboxOptions<Value>,
      "value" | "defaultValue" | "onValueChange" | "multiple"
    >,
    MultipleSelection<Value> {}
export interface MultipleComboboxParts<Value = unknown> extends Omit<
  ComboboxParts<Value>,
  "value" | "hiddenInput"
> {
  readonly value: readonly Value[];
  hiddenInput(value: Value): MixinDescriptor;
  remove(value: Value): void;
}
export interface MultipleComboboxProps<
  Value = unknown,
> extends MultipleComboboxOptions<Value> {
  children: (parts: MultipleComboboxParts<Value>) => FigNode;
}

interface ComboboxState {
  readonly inline: boolean;
  readonly labels: WeakMap<HTMLElement, PartReference>;
  readonly bindForm: (
    node: HTMLElement,
    signal: AbortSignal,
    hasItem?: boolean,
    item?: unknown,
  ) => void;
  readonly bindInput: (node: HTMLElement, signal: AbortSignal) => void;
  readonly bindPopup: (node: HTMLElement, signal: AbortSignal) => void;
  readonly disabled: boolean;
  readonly multiple: boolean;
  readonly highlighted: unknown;
  readonly idFor: (value: unknown, part: string) => string;
  readonly input: (event: Event, node: HTMLInputElement) => void;
  readonly inputValue: string;
  readonly name: string | undefined;
  readonly popup: ReturnType<typeof usePopupState>;
  readonly popupId: string;
  readonly readOnly: boolean;
  readonly registry: ListboxRegistry;
  readonly select: (option: ListboxOption, event: Event) => void;
  readonly setHighlighted: (value: unknown, scroll?: boolean) => void;
}

const comboboxInputMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: ComboboxState) => {
    if (__DEV__) expectHost(context, "combobox input", "input");
    const { popup, registry } = state;
    const disabled = state.disabled || context.props.disabled === true;
    const readOnly = state.readOnly || context.props.readonly === true;
    const setOpen = (open: boolean, event: Event) =>
      popup.requestOpen(open, event, event.currentTarget as Element);
    return {
      "aria-activedescendant":
        popup.open && state.highlighted !== null
          ? (registry.option(state.highlighted)?.node.id ??
            state.idFor(state.highlighted, "option"))
          : undefined,
      "aria-autocomplete": "list",
      "aria-controls": state.popupId,
      "aria-expanded": popup.open ? "true" : "false",
      "aria-haspopup": "listbox",
      "aria-readonly": readOnly ? "true" : undefined,
      bind: bindPart(context, registry, state.bindInput),
      "data-open": popup.open ? "" : undefined,
      "data-readonly": readOnly ? "" : undefined,
      disabled: disabled || undefined,
      mix: [
        on("click", (event) => {
          if (!event.defaultPrevented && !disabled) setOpen(true, event);
        }),
        on("focusout", (event) => {
          const next = event.relatedTarget;
          if (
            !(next instanceof Node && registry.containerNode()?.contains(next))
          )
            setOpen(false, event);
        }),
        on("input", (event) => {
          const node = event.currentTarget;
          if (node instanceof HTMLInputElement) state.input(event, node);
        }),
        on("keydown", (event) => {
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
          const { key } = event;
          if (key === "Escape" && popup.open && !state.inline) {
            event.preventDefault();
            setOpen(false, event);
            return;
          }
          const moved =
            key === "ArrowDown" || key === "ArrowUp"
              ? registry.move(state.highlighted, key)
              : undefined;
          if (moved) {
            event.preventDefault();
            state.setHighlighted(moved.value, true);
            setOpen(true, event);
            return;
          }
          if (key === "Enter" && popup.open) {
            const option = registry.option(state.highlighted);
            // Enter means accepting the highlighted option, even when readonly
            // refuses that action. Do not turn it into an implicit form submit.
            if (option) {
              event.preventDefault();
              if (!readOnly) state.select(option, event);
            }
          }
        }),
      ],
      readonly: readOnly || undefined,
      role: "combobox",
      value: state.inputValue,
    };
  },
);

const comboboxPopupMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: ComboboxState) => {
    if (__DEV__) expectPopupId(context, state.popupId, "combobox popup");
    const { popup, registry } = state;
    const label = createPartReference(context, "aria-labelledby");
    const onToggle = (event: Event) => {
      if (!state.inline) popup.nativeToggle(event);
    };
    return {
      ...label.props,
      bind: bindPart(context, registry, (node, signal) => {
        state.labels.set(node, label);
        // Clear a previously inherited literal name when the caller switches
        // to a reference. Authored literal names remain the caller's property.
        if (context.props["aria-label"] === undefined)
          node.removeAttribute("aria-label");
        state.bindPopup(node, signal);
        registry.bindContainer(node, signal);
      }),
      "data-open": popup.open ? "" : undefined,
      id: state.popupId,
      hidden: state.inline ? !popup.open : undefined,
      mix: [
        on("beforetoggle", onToggle),
        on("toggle", onToggle),
        on("pointerdown", (event) => {
          if (registry.optionAt(event.target)) event.preventDefault();
        }),
        on("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          const option = registry.optionAt(event.target);
          if (option && !option.disabled) {
            state.setHighlighted(option.value, false);
          }
        }),
        on("click", (event) => {
          if (event.defaultPrevented) return;
          const option = registry.optionAt(event.target);
          if (!option) return;
          if (option.disabled) event.preventDefault();
          else if (event.button === 0) state.select(option, event);
        }),
      ],
      popover: state.inline ? undefined : (context.props.popover ?? "auto"),
      "aria-multiselectable": state.multiple ? "true" : undefined,
      role: "listbox",
    };
  },
);

const comboboxHiddenInputMixin = /* @__PURE__ */ createMixin(
  (
    context: MixinContext,
    state: ComboboxState,
    formValue: string,
    item?: unknown,
  ) => {
    if (__DEV__) expectHost(context, "combobox hidden input", "input");
    return {
      bind: bindPart(context, state.registry, (node, signal) =>
        state.bindForm(node, signal, state.multiple || item !== null, item),
      ),
      disabled: state.disabled || undefined,
      name: context.props.name ?? state.name,
      type: "hidden",
      value: context.props.value ?? formValue,
    };
  },
);

/** Coordinates an editable input with a caller-filtered listbox popup. */
export function useCombobox<Value = unknown>(
  options: MultipleComboboxOptions<Value>,
): MultipleComboboxParts<Value>;
export function useCombobox<Value = unknown>(
  options?: ComboboxOptions<Value>,
): ComboboxParts<Value>;
export function useCombobox<Value = unknown>(
  options: ComboboxOptions<Value> | MultipleComboboxOptions<Value> = {},
): ComboboxParts<Value> | MultipleComboboxParts<Value> {
  const {
    disabled = false,
    inline = false,
    multiple = false,
    readOnly = false,
  } = options;
  const requestReconcile = useRegistrationReconcile();
  const selection = usePopupSelection<Value>(options, requestReconcile);
  const query = useControllableValue({
    value: options.inputValue,
    defaultValue: options.defaultInputValue ?? "",
    onChange: options.onInputValueChange,
    reconcile: requestReconcile,
  });
  const values = selection.value;
  const value = values[0] ?? null;
  const inputValue = query.value;
  const [highlighted, setHighlightedState] = useState<{
    readonly value: unknown;
  }>(() => ({ value }));
  const registry = useMemo(
    () => createListbox("combobox", requestReconcile),
    [],
  );
  const popup = useMemo(
    () => createAnchoredPopup(requestReconcile, "combobox"),
    [],
  );
  const popupState = usePopupState({
    ...options,
    requestReconcile,
  });
  const { open } = popupState;
  const id = useId();
  const popupId = options.id ?? `${id}-popup`;
  const anchorName = `--fig-combobox-${id.replace(/[^\w-]/g, "-")}`;
  const idFor = usePartIds();
  const labels = useMemo(() => new WeakMap<HTMLElement, PartReference>(), []);
  const trackers = useMemo<{
    anchored: boolean;
    scrollTo?: { value: unknown };
  }>(() => ({ anchored: false }), []);
  const formReset = useMemo(
    () =>
      createSelectionForm(
        values,
        () => {
          selection.reset();
          query.reset();
        },
        selection.defaults,
      ),
    [],
  );
  const setHighlighted = useStableEvent(
    (next: unknown, scroll: boolean | undefined) => {
      if (scroll !== undefined)
        trackers.scrollTo = scroll ? { value: next } : undefined;
      if (!sameValue(highlighted.value, next))
        setHighlightedState({ value: next });
      else if (scroll) requestReconcile();
    },
  );
  const unavailable = (node = popup.anchor()) =>
    disabled ||
    readOnly ||
    (node instanceof HTMLInputElement &&
      (node.readOnly || node.matches(":disabled")));
  const changeInput = useStableEvent((event: Event, node: HTMLInputElement) => {
    const next = node.value;
    const flushed = formReset.flush(false);
    const previous = selection.current();
    const nextSelection = multiple ? previous : [];
    if (
      !formReset.run(
        previous,
        nextSelection,
        () => {
          if (event.defaultPrevented || unavailable(node)) {
            node.value = query.current();
            if (!flushed) requestReconcile();
            return false;
          }
          if (next === query.current()) {
            formReset.edited();
            return false;
          }
          return requestChanges(
            createChangeDetails(event, node),
            query.propose(() => next),
            selection.propose(() => nextSelection),
          );
        },
        flushed || (!multiple && previous.length > 0),
      )
    )
      return;
    popupState.requestOpen(true, event, node);
  });
  const select = useStableEvent((option: ListboxOption, event: Event) => {
    if (option.disabled || unavailable()) return;
    formReset.flush();
    const previous = selection.current();
    const nextSelection = choose(previous, option.value as Value, multiple);
    if (
      !formReset.run(previous, nextSelection, () =>
        requestChanges(
          createChangeDetails(event, option.node),
          selection.propose(() => nextSelection),
          query.propose(() =>
            multiple
              ? ""
              : (option.textValue ?? option.node.textContent?.trim() ?? ""),
          ),
        ),
      )
    )
      return;
    if (!multiple) popupState.setOpen(false);
  });
  const remove = useStableEvent((item: Value, _signal: AbortSignal) => {
    if (unavailable()) return;
    formReset.flush();
    const previous = selection.current();
    const nextSelection = exclude(previous, item);
    formReset.run(previous, nextSelection, () =>
      selection.request(() => nextSelection, createChangeDetails(null)),
    );
  });

  useBeforePaint((signal) => {
    formReset.commit(values);
    const input = popup.anchor();
    if (inline) {
      if (trackers.anchored) {
        input?.style.removeProperty("anchor-name");
        popup.popup()?.style.removeProperty("position-anchor");
      }
    } else popup.sync(popupState.getOpen(), anchorName);
    trackers.anchored = !inline;
    // Read live DOM order once per reconciliation rather than scanning it for
    // each selected/highlighted lookup. Large inline lists reconcile on edits.
    const scrollTo = trackers.scrollTo;
    let highlightedOption: ListboxOption | undefined;
    trackers.scrollTo = undefined;
    if (open) {
      const mounted = registry.options();
      highlightedOption = registry.option(highlighted.value, mounted);
      setHighlighted(
        highlightedOption?.disabled === false
          ? highlighted.value
          : registry.option(value, mounted)?.disabled === false
            ? value
            : (mounted.find((entry) => !entry.disabled)?.value ?? null),
        undefined,
      );
      // Keyboard navigation keeps virtual focus on the input, so it must scroll
      // the active option explicitly after the popup becomes visible. Pointer
      // highlights never scroll, avoiding hover/scroll feedback.
      if (
        scrollTo &&
        sameValue(scrollTo.value, highlighted.value) &&
        highlightedOption?.disabled === false
      ) {
        trackers.scrollTo = scrollTo;
        // Positioning hooks may constrain the popup later in this commit.
        queueMicrotask(() => {
          if (signal.aborted || trackers.scrollTo !== scrollTo) return;
          trackers.scrollTo = undefined;
          highlightedOption!.node.scrollIntoView?.({
            block: "nearest",
            inline: "nearest",
          });
        });
      }
    }
    if (input) {
      if (__DEV__) assertControlLabel(input);
      const popupNode = registry.containerNode();
      if (popupNode) {
        const labelledBy = input.getAttribute("aria-labelledby") ?? undefined;
        // Referencing a textbox itself can name the listbox after its current
        // value. Reuse its label sources instead of referencing the control.
        if (labels.get(popupNode)?.sync(popupNode, labelledBy)) {
          setIdReference(
            popupNode,
            "aria-label",
            labelledBy
              ? undefined
              : (input.getAttribute("aria-label") ??
                  (input instanceof HTMLInputElement
                    ? [...(input.labels ?? [])]
                        .map((label) => label.textContent?.trim())
                        .filter(Boolean)
                        .join(" ")
                    : undefined)),
          );
        }
      }
      setIdReference(
        input,
        "aria-activedescendant",
        open && highlighted.value !== null
          ? (highlightedOption?.node.id ?? idFor(highlighted.value, "option"))
          : undefined,
      );
    }
  });

  const getFormValue = options.getFormValue ?? String;
  const state: ComboboxState = {
    inline,
    labels,
    bindForm: formReset.bind as ComboboxState["bindForm"],
    bindInput: (node, signal) => {
      popup.bindAnchor(node, signal);
      formReset.bind(node, signal);
    },
    bindPopup: popup.bindPopup,
    disabled,
    multiple,
    highlighted: highlighted.value,
    idFor,
    input: changeInput,
    inputValue,
    name: options.name,
    popup: popupState,
    popupId,
    readOnly,
    registry,
    select,
    setHighlighted,
  };

  const parts = {
    input: () => comboboxInputMixin(state),
    inputValue,
    open,
    option: (optionValue: Value, optionOptions: ComboboxOptionOptions = {}) =>
      listboxOptionMixin(state, {
        disabled: !!optionOptions.disabled,
        selected: values.includes(optionValue),
        textValue: optionOptions.textValue,
        value: optionValue,
      }),
    popup: () => comboboxPopupMixin(state),
    setOpen: popupState.setOpen,
    value: multiple ? values : value,
    hiddenInput: (item?: Value) => {
      const current = multiple ? item : value;
      return comboboxHiddenInputMixin(
        state,
        !multiple && current === null ? "" : getFormValue(current as Value),
        current,
      );
    },
  };
  if (multiple) (parts as { remove?: typeof remove }).remove = remove;
  return parts as ComboboxParts<Value> | MultipleComboboxParts<Value>;
}

/** {@link useCombobox} as a render-callback component. */
export function Combobox<Value = unknown>(
  props: ComboboxProps<Value> | MultipleComboboxProps<Value>,
): FigNode {
  return (
    props.children as (
      parts: ComboboxParts<Value> | MultipleComboboxParts<Value>,
    ) => FigNode
  )(useCombobox(props as ComboboxOptions<Value>));
}
