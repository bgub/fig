import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  useMemo,
  useStableEvent,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type ChangeDetails,
  createChangeDetails,
} from "../internal/changes.ts";
import { useControllableValue } from "../internal/controllable-value.ts";
import { assertControlLabel, expectHost } from "../internal/diagnostics.ts";
import { createFormReset } from "../internal/form-reset.ts";
import { bindPart } from "../internal/parts.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";
import { createPartSlot } from "../internal/registration.ts";

declare const __FIG_DEV__: boolean | undefined;
const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export interface NumberFieldOptions {
  value?: number | null;
  defaultValue?: number | null;
  name?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  onValueChange?: (
    value: number | null,
    details: ChangeDetails,
    signal: AbortSignal,
  ) => void;
}

export interface NumberFieldParts {
  readonly value: number | null;
  input(): MixinDescriptor;
  increment(): MixinDescriptor;
  decrement(): MixinDescriptor;
  setValue(value: number | null): void;
}

export interface NumberFieldProps extends NumberFieldOptions {
  children: (field: NumberFieldParts) => FigNode;
}

interface InputState {
  readonly options: NumberFieldOptions;
  readonly value: number | null;
  readonly bind: (node: HTMLElement, signal: AbortSignal) => void;
  readonly edit: (event: Event) => void;
}

const numberInput = /* @__PURE__ */ createMixin(
  (context, state: InputState) => {
    if (__DEV__) expectHost(context, "number field input", "input");
    const { options } = state;
    return {
      bind: bindPart(context, state.bind, state.bind),
      type: "number",
      name: context.props.name ?? options.name,
      min: options.min ?? context.props.min,
      max: options.max ?? context.props.max,
      step: options.step ?? context.props.step ?? 1,
      required: options.required || context.props.required,
      readonly: options.readOnly || context.props.readonly,
      disabled: options.disabled || context.props.disabled,
      value: state.value ?? "",
      mix: on("input", state.edit),
    };
  },
);

const stepButton = /* @__PURE__ */ createMixin(
  (context, disabled: boolean, step: () => void) => {
    if (__DEV__) expectHost(context, "number field step button", "button");
    return {
      type: "button",
      disabled: disabled || context.props.disabled,
      mix: on("click", (event) => {
        if (!event.defaultPrevented) step();
      }),
    };
  },
);

function finite(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? value : null;
}

export function useNumberField(
  options: NumberFieldOptions = {},
): NumberFieldParts {
  const reconcile = useRegistrationReconcile();
  const owner = useControllableValue({
    value: options.value === undefined ? undefined : finite(options.value),
    defaultValue: finite(options.defaultValue),
    onChange: options.onValueChange,
    reconcile,
  });
  const input = useMemo(() => createPartSlot(reconcile), []);
  const reset = useMemo(() => createFormReset(owner.reset), []);
  const bind = useStableEvent((node: HTMLElement, signal: AbortSignal) => {
    input.bind(node, signal);
    reset.bind(node, signal);
  });
  if (__DEV__)
    useBeforePaint(() => {
      const node = input.node();
      if (node) assertControlLabel(node);
    });
  const edit = useStableEvent((event: Event) => {
    const node = event.currentTarget;
    if (!(node instanceof HTMLInputElement)) return;
    const next = node.value === "" ? null : finite(node.valueAsNumber);
    if (
      event.defaultPrevented ||
      node.readOnly ||
      node.matches(":disabled") ||
      !owner.request(() => next, createChangeDetails(event, node))
    ) {
      node.value = String(owner.current() ?? "");
    }
  });
  const step = useStableEvent((direction: number) => {
    const node = input.node();
    if (
      !(node instanceof HTMLInputElement) ||
      node.readOnly ||
      node.matches(":disabled") ||
      node.step === "any"
    )
      return;
    const previous = node.value;
    // Native stepping handles decimal precision, step base and range limits.
    node.stepUp(direction);
    if (node.value !== previous)
      node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const setValue = useStableEvent((next: number | null) => {
    owner.request(() => finite(next), createChangeDetails(null));
  });
  const value = owner.value;
  const locked = options.disabled === true || options.readOnly === true;
  return {
    value,
    setValue,
    input: () => numberInput({ options, value, bind, edit }),
    increment: () =>
      stepButton(
        locked ||
          (value !== null && options.max !== undefined && value >= options.max),
        () => step(1),
      ),
    decrement: () =>
      stepButton(
        locked ||
          (value !== null && options.min !== undefined && value <= options.min),
        () => step(-1),
      ),
  };
}

export function NumberField(props: NumberFieldProps): FigNode {
  return props.children(useNumberField(props));
}
