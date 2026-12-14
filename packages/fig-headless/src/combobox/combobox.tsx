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
  readonly bindHiddenInput: (node: HTMLElement, signal: AbortSignal) => void;
  readonly bindInput: (node: HTMLElement, signal: AbortSignal) => void;
  readonly bindPopup: (node: HTMLElement, signal: AbortSignal) => void;
  readonly disabled: boolean;
  readonly multiple: boolean;
  readonly highlighted: unknown;
  readonly idFor: (value: unknown, part: string) => string;
  readonly input: (value: string, event: Event, node: HTMLInputElement) => void;
  readonly inputValue: string;
  readonly name: string | undefined;
  readonly open: boolean;
  readonly nativeToggle: (event: Event) => void;
  readonly popupId: string;
  readonly readOnly: boolean;
  readonly registry: ListboxRegistry;
  readonly requestOpen: (
    open: boolean,
    event: Event,
    trigger: Element | undefined,
  ) => boolean;
  readonly select: (option: ListboxOption, event: Event) => void;
  readonly setHighlighted: (value: unknown, scroll: boolean) => void;
}

const comboboxInputMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: ComboboxState) => {
    if (__DEV__) expectHost(context, "combobox input", "input");
    const disabled = state.disabled || context.props.disabled === true;
    const readOnly = state.readOnly || context.props.readonly === true;
    return {
      "aria-activedescendant":
        state.open && state.highlighted !== null
          ? (state.registry.option(state.highlighted)?.node.id ??
            state.idFor(state.highlighted, "option"))
          : undefined,
      "aria-autocomplete": "list",
      "aria-controls": state.popupId,
      "aria-expanded": state.open ? "true" : "false",
      "aria-haspopup": "listbox",
      "aria-readonly": readOnly ? "true" : undefined,
      bind: bindPart(context, state.registry, state.bindInput),
      "data-open": state.open ? "" : undefined,
      "data-readonly": readOnly ? "" : undefined,
      disabled: disabled ? true : undefined,
      mix: [
        on("click", (event) => {
          if (event.defaultPrevented) return;
          if (!disabled) {
            state.requestOpen(true, event, currentElement(event));
          }
        }),
        on("focusout", (event) => {
          const next = event.relatedTarget;
          if (
            next instanceof Node &&
            state.registry.containerNode()?.contains(next)
          ) {
            return;
          }
          state.requestOpen(false, event, currentElement(event));
        }),
        on("input", (event) => {
          const node = event.currentTarget;
          if (node instanceof HTMLInputElement) {
            state.input(node.value, event, node);
          }
        }),
        on("keydown", (event) => {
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
          if (event.key === "Escape" && state.open && !state.inline) {
            event.preventDefault();
            state.requestOpen(false, event, currentElement(event));
            return;
          }
          const moved =
            event.key === "ArrowDown" || event.key === "ArrowUp"
              ? state.registry.move(state.highlighted, event.key)
              : undefined;
          if (moved !== undefined) {
            event.preventDefault();
            state.setHighlighted(moved.value, true);
            state.requestOpen(true, event, currentElement(event));
            return;
          }
          if (event.key !== "Enter" || !state.open) return;
          const option = state.registry.option(state.highlighted);
          if (option === undefined) return;
          // Enter means accepting the highlighted option, even when readonly
          // refuses that action. Do not turn it into an implicit form submit.
          event.preventDefault();
          if (!readOnly) state.select(option, event);
        }),
      ],
      readonly: readOnly ? true : undefined,
      role: "combobox",
      value: state.inputValue,
    };
  },
);

const comboboxPopupMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: ComboboxState) => {
    if (__DEV__) expectPopupId(context, state.popupId, "combobox popup");
    const label = createPartReference(context, "aria-labelledby");
    return {
      ...label.props,
      bind: bindPart(context, state.registry, (node, signal) => {
        state.labels.set(node, label);
        // Clear a previously inherited literal name when the caller switches
        // to a reference. Authored literal names remain the caller's property.
        if (context.props["aria-label"] === undefined)
          node.removeAttribute("aria-label");
        state.bindPopup(node, signal);
        state.registry.bindContainer(node, signal);
      }),
      "data-open": state.open ? "" : undefined,
      id: state.popupId,
      hidden: state.inline ? !state.open : undefined,
      mix: [
        on("beforetoggle", (event) => {
          if (!state.inline) state.nativeToggle(event);
        }),
        on("toggle", (event) => {
          if (!state.inline) state.nativeToggle(event);
        }),
        on("pointerdown", (event) => {
          if (state.registry.optionAt(event.target) !== undefined) {
            event.preventDefault();
          }
        }),
        on("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          const option = state.registry.optionAt(event.target);
          if (option !== undefined && !option.disabled) {
            state.setHighlighted(option.value, false);
          }
        }),
        on("click", (event) => {
          if (event.defaultPrevented) return;
          const option = state.registry.optionAt(event.target);
          if (option === undefined) return;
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
  (context: MixinContext, state: ComboboxState, formValue: string) => {
    if (__DEV__) expectHost(context, "combobox hidden input", "input");
    return {
      bind: bindPart(context, state.registry, state.bindHiddenInput),
      disabled: state.disabled ? true : undefined,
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
  const multiple = options.multiple === true;
  const { disabled = false, readOnly = false } = options;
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
  const { getOpen, open, requestOpen, setOpen, nativeToggle } = usePopupState({
    ...options,
    requestReconcile,
  });
  const id = useId();
  const popupId = options.id ?? `${id}-popup`;
  const anchorName = `--fig-combobox-${id.replaceAll(/[^\w-]/g, "-")}`;
  const idFor = usePartIds();
  const labels = useMemo(() => new WeakMap<HTMLElement, PartReference>(), []);
  const trackers = useMemo(
    () => ({
      anchored: false,
      committed: values,
      editToken: 0,
      notified: undefined as readonly Value[] | undefined,
      resetting: false,
      scrollTo: undefined as { value: unknown } | undefined,
    }),
    [],
  );
  const formReset = useMemo(
    () =>
      createSelectionForm(
        () => {
          trackers.resetting = true;
          selection.reset();
          query.reset();
        },
        () => {
          const token = trackers.editToken;
          return () => trackers.editToken === token;
        },
      ),
    [],
  );
  const setHighlighted = useStableEvent(
    (next: unknown, scroll: boolean | undefined) => {
      if (scroll !== undefined)
        trackers.scrollTo = scroll ? { value: next } : undefined;
      if (!sameValue(highlighted.value, next)) {
        setHighlightedState({ value: next });
      } else if (scroll) requestReconcile();
    },
  );
  const changeInput = useStableEvent(
    (next: string, event: Event, node: HTMLInputElement) => {
      if (
        event.defaultPrevented ||
        disabled ||
        readOnly ||
        inputUnavailable(node)
      ) {
        node.value = query.current();
        requestReconcile();
        return;
      }
      if (next === query.current()) {
        trackers.editToken++;
        return;
      }
      const before = trackers.committed;
      const previous = selection.current();
      const accepted = requestChanges(
        createChangeDetails(event, node),
        query.propose(() => next),
        selection.propose((current) => (multiple ? current : [])),
      );
      if (!accepted) return;
      trackers.editToken++;
      if (!multiple && previous.length > 0 && trackers.committed === before) {
        if (formReset.notify()) trackers.notified = [];
      }
      requestOpen(true, event, node);
    },
  );
  const select = useStableEvent((option: ListboxOption, event: Event) => {
    if (
      disabled ||
      readOnly ||
      option.disabled ||
      inputUnavailable(popup.anchor())
    )
      return;
    const before = trackers.committed;
    const previous = selection.current();
    const nextValue = option.value as Value;
    const nextSelection = choose(previous, nextValue, multiple);
    const nextInput = option.textValue ?? option.node.textContent?.trim() ?? "";
    const accepted = requestChanges(
      createChangeDetails(event, option.node),
      selection.propose(() => nextSelection),
      query.propose(() => (multiple ? "" : nextInput)),
    );
    if (!accepted) return;
    trackers.editToken++;
    if (!sameValues(previous, nextSelection) && trackers.committed === before) {
      if (formReset.notify()) trackers.notified = nextSelection;
    }
    if (!multiple) setOpen(false);
  });
  const remove = useStableEvent((item: Value, _signal: AbortSignal) => {
    if (disabled || readOnly || inputUnavailable(popup.anchor())) return;
    const before = trackers.committed;
    const previous = selection.current();
    const nextSelection = previous.filter((value) => !sameValue(item, value));
    if (selection.request(() => nextSelection, createChangeDetails(null))) {
      trackers.editToken++;
      if (
        !sameValues(previous, nextSelection) &&
        trackers.committed === before
      ) {
        if (formReset.notify()) trackers.notified = nextSelection;
      }
    }
  });

  useBeforePaint((signal) => {
    if (!sameValues(trackers.committed, values)) {
      trackers.committed = values;
      if (
        !trackers.resetting &&
        (trackers.notified === undefined ||
          !sameValues(trackers.notified, values))
      ) {
        formReset.notify();
      }
    }
    trackers.notified = undefined;
    trackers.resetting = false;
    formReset.sync();
    if (options.inline) {
      if (trackers.anchored) {
        popup.anchor()?.style.removeProperty("anchor-name");
        popup.popup()?.style.removeProperty("position-anchor");
        trackers.anchored = false;
      }
    } else {
      popup.sync(getOpen(), anchorName);
      trackers.anchored = true;
    }
    // Read live DOM order once per reconciliation rather than scanning it for
    // each selected/highlighted lookup. Large inline lists reconcile on edits.
    const scrollTo = trackers.scrollTo;
    const mounted = open ? registry.options() : [];
    const highlightedOption = mounted.find((entry) =>
      sameValue(entry.value, highlighted.value),
    );
    if (open) {
      const selectedOption = mounted.find((entry) =>
        sameValue(entry.value, value),
      );
      const next =
        highlightedOption?.disabled === false
          ? highlighted.value
          : selectedOption?.disabled === false
            ? value
            : (mounted.find((entry) => !entry.disabled)?.value ?? null);
      setHighlighted(next, undefined);
    }
    // Keyboard navigation keeps virtual focus on the input, so it must scroll
    // the active option explicitly after the popup becomes visible. Pointer
    // highlights never scroll, avoiding hover/scroll feedback.
    if (
      open &&
      scrollTo !== undefined &&
      sameValue(scrollTo.value, highlighted.value) &&
      highlightedOption?.disabled === false
    ) {
      // Positioning hooks may constrain the popup later in this commit.
      queueMicrotask(() => {
        if (signal.aborted || trackers.scrollTo !== scrollTo) return;
        trackers.scrollTo = undefined;
        highlightedOption.node.scrollIntoView?.({
          block: "nearest",
          inline: "nearest",
        });
      });
    } else trackers.scrollTo = undefined;
    const input = popup.anchor();
    if (input !== undefined) {
      if (__DEV__) assertControlLabel(input);
      const popupNode = registry.containerNode();
      if (popupNode !== null) {
        const labelledBy = input.getAttribute("aria-labelledby") ?? undefined;
        const label =
          input.getAttribute("aria-label") ??
          (input instanceof HTMLInputElement
            ? [...(input.labels ?? [])]
                .map((label) => label.textContent?.trim())
                .filter(Boolean)
                .join(" ")
            : undefined);
        // Referencing a textbox itself can name the listbox after its current
        // value. Reuse its label sources instead of referencing the control.
        if (labels.get(popupNode)?.sync(popupNode, labelledBy)) {
          setIdReference(
            popupNode,
            "aria-label",
            labelledBy ? undefined : label,
          );
        }
      }
      const optionId =
        open && highlighted.value !== null
          ? (highlightedOption?.node.id ?? idFor(highlighted.value, "option"))
          : undefined;
      setIdReference(input, "aria-activedescendant", optionId);
    }
  });

  const getFormValue = options.getFormValue ?? String;
  const state: ComboboxState = {
    inline: options.inline === true,
    labels,
    bindHiddenInput: formReset.bind,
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
    open,
    popupId,
    readOnly,
    registry,
    requestOpen,
    nativeToggle,
    select,
    setHighlighted,
  };

  const parts: Omit<ComboboxParts<Value>, "value" | "hiddenInput"> = {
    input: () => comboboxInputMixin(state),
    inputValue,
    open,
    option: (optionValue, optionOptions = {}) =>
      listboxOptionMixin(state, {
        disabled: optionOptions.disabled === true,
        selected: values.includes(optionValue),
        textValue: optionOptions.textValue,
        value: optionValue,
      }),
    popup: () => comboboxPopupMixin(state),
    setOpen,
  };
  if (multiple)
    return {
      ...parts,
      value: values,
      hiddenInput: (item) =>
        comboboxHiddenInputMixin(state, getFormValue(item)),
      remove,
    };
  return {
    ...parts,
    value,
    hiddenInput: () =>
      comboboxHiddenInputMixin(
        state,
        value === null ? "" : getFormValue(value),
      ),
  };
}

/** {@link useCombobox} as a render-callback component. */
export function Combobox<Value = unknown>(
  props: ComboboxProps<Value> | MultipleComboboxProps<Value>,
): FigNode {
  return props.multiple
    ? props.children(useCombobox(props))
    : props.children(useCombobox(props));
}

function currentElement(event: Event): Element | undefined {
  return event.currentTarget instanceof Element
    ? event.currentTarget
    : undefined;
}

/** Native constraints can come from later mixins or a disabled fieldset. */
function inputUnavailable(node: HTMLElement | undefined): boolean {
  return (
    node instanceof HTMLInputElement &&
    (node.readOnly || node.matches(":disabled"))
  );
}
