import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  useMemo,
  useStableEvent,
  useState,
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
  step?: number | "any";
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
  readonly initialValue: number | null;
  readonly bind: (node: HTMLElement, signal: AbortSignal) => void;
  readonly edit: (event: Event) => void;
  readonly blur: (event: Event) => void;
}

interface HostConstraints {
  readonly locked: boolean;
  readonly anyStep: boolean;
  readonly min: number | undefined;
  readonly max: number | undefined;
}

const numberInput = /* @__PURE__ */ createMixin(
  (context, state: InputState) => {
    if (__DEV__) expectHost(context, "number field input", "input");
    const { options } = state;
    return {
      bind: bindPart(context, state.bind, state.bind),
      type: "number",
      name: context.props.name ?? options.name,
      min: context.props.min ?? options.min,
      max: context.props.max ?? options.max,
      step: context.props.step ?? options.step ?? 1,
      required: options.required ? true : context.props.required,
      readonly: options.readOnly ? true : context.props.readonly,
      disabled: options.disabled ? true : context.props.disabled,
      defaultValue: state.initialValue ?? "",
      mix: [on("input", state.edit), on("blur", state.blur)],
    };
  },
);

interface StepButtonOptions {
  readonly disabled: boolean;
  readonly atBound: boolean;
  readonly step: (event: Event) => void;
}

const stepButton = /* @__PURE__ */ createMixin(
  (context, options: StepButtonOptions) => {
    if (__DEV__) expectHost(context, "number field step button", "button");
    const nativeDisabled = options.disabled || context.props.disabled === true;
    const blocked = nativeDisabled || options.atBound;
    return {
      type: "button",
      disabled: nativeDisabled ? true : context.props.disabled,
      "aria-disabled":
        !nativeDisabled && options.atBound
          ? "true"
          : context.props["aria-disabled"],
      "data-disabled": blocked ? "" : undefined,
      mix: on("click", (event) => {
        if (nativeDisabled) {
          event.preventDefault();
          return;
        }
        if (!event.defaultPrevented) options.step(event);
      }),
    };
  },
);

function finite(value: number | null | undefined) {
  return value != null && Number.isFinite(value)
    ? value === 0
      ? 0
      : value
    : null;
}

function finiteBound(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function parseBound(raw: string): number | undefined {
  if (raw === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isAnyStep(step: number | string | undefined): boolean {
  return typeof step === "string" && step.toLowerCase() === "any";
}

function writeValue(node: HTMLInputElement, value: number | null): void {
  const next = value === null ? "" : String(value);
  if (node.value !== next || node.validity.badInput) node.value = next;
}

function domMatches(node: HTMLInputElement, value: number | null): boolean {
  return (
    !node.validity.badInput &&
    (node.value === "" ? value === null : finite(node.valueAsNumber) === value)
  );
}

function readHostConstraints(node: HTMLInputElement): HostConstraints {
  return {
    locked: node.readOnly || node.matches(":disabled"),
    anyStep: isAnyStep(node.step),
    min: parseBound(node.min),
    max: parseBound(node.max),
  };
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
  const value = owner.value;
  const initialValue = useMemo(() => value, []);
  const [host, setHost] = useState<HostConstraints | null>(null);
  const locked =
    options.disabled === true ||
    options.readOnly === true ||
    (host?.locked ?? false);
  const anyStep = host !== null ? host.anyStep : isAnyStep(options.step);
  const min = host !== null ? host.min : finiteBound(options.min);
  const max = host !== null ? host.max : finiteBound(options.max);
  const stepDisabled = locked || anyStep;
  const tracker = useMemo(
    () => ({
      editToken: 0,
      forceSync: false,
      lastEdited: undefined as number | null | undefined,
      node: null as HTMLInputElement | null,
      value,
    }),
    [],
  );
  const input = useMemo(() => createPartSlot(reconcile), []);
  const reset = useMemo(
    () =>
      createFormReset(
        () => {
          tracker.forceSync = true;
          tracker.lastEdited = undefined;
          owner.reset();
        },
        () => {
          const token = tracker.editToken;
          return () => tracker.editToken === token;
        },
      ),
    [],
  );
  const bind = useMemo(
    () => (node: HTMLElement, signal: AbortSignal) => {
      input.bind(node, signal);
      reset.bind(node, signal);
    },
    [],
  );
  useBeforePaint(() => {
    const raw = input.node();
    const node = raw instanceof HTMLInputElement ? raw : null;
    if (node) {
      if (__DEV__) assertControlLabel(node);
      const synced = options.value === undefined ? owner.current() : value;
      const changed = !Object.is(tracker.value, synced);
      const externalChange = changed && !Object.is(tracker.lastEdited, synced);
      const replaced = tracker.node !== null && tracker.node !== node;
      const focused = node.ownerDocument.activeElement === node;
      if (
        tracker.forceSync ||
        replaced ||
        (externalChange
          ? !focused || !domMatches(node, synced)
          : !node.validity.badInput && (!focused || !domMatches(node, synced)))
      ) {
        writeValue(node, synced);
      }
      tracker.value = synced;
      tracker.forceSync = false;
      tracker.lastEdited = undefined;
      const nextHost = readHostConstraints(node);
      if (
        nextHost.locked !== locked ||
        nextHost.anyStep !== anyStep ||
        nextHost.min !== min ||
        nextHost.max !== max
      ) {
        setHost(nextHost);
      }
    } else if (host !== null) {
      setHost(null);
    }
    tracker.node = node;
  });
  const edit = useStableEvent((event: Event) => {
    const node = event.currentTarget;
    if (!(node instanceof HTMLInputElement)) return;
    reset.flush(false);
    if (event.defaultPrevented || node.readOnly || node.matches(":disabled")) {
      writeValue(node, owner.current());
      return;
    }
    if (node.validity.badInput) {
      tracker.editToken++;
      tracker.forceSync = false;
      tracker.lastEdited = owner.current();
      return;
    }
    const next = node.value === "" ? null : finite(node.valueAsNumber);
    if (owner.request(() => next, createChangeDetails(event, node))) {
      tracker.editToken++;
      tracker.forceSync = false;
      tracker.lastEdited = next;
    } else {
      writeValue(node, owner.current());
    }
  });
  const blur = useStableEvent((event: Event) => {
    const node = event.currentTarget;
    if (!(node instanceof HTMLInputElement) || node.validity.badInput) return;
    writeValue(node, owner.current());
  });
  const step = useStableEvent((direction: number, event: Event) => {
    const node = input.node();
    if (
      !(node instanceof HTMLInputElement) ||
      node.readOnly ||
      node.matches(":disabled") ||
      isAnyStep(node.step)
    )
      return;
    reset.flush();
    const current = node.valueAsNumber;
    if (
      direction > 0
        ? node.max !== "" && current >= Number(node.max)
        : node.min !== "" && current <= Number(node.min)
    ) {
      event.preventDefault();
      return;
    }
    const previous = node.value;
    // Native stepping handles decimal precision, step base and range limits.
    if (direction < 0) node.stepDown(-direction);
    else node.stepUp(direction);
    if (node.value !== previous)
      node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const setValue = useStableEvent((next: number | null) => {
    reset.flush();
    const normalized = finite(next);
    const current = owner.current();
    const accepted = owner.request(() => normalized, createChangeDetails(null));
    if (!accepted) return;
    tracker.editToken++;
    tracker.lastEdited = undefined;
    const node = input.node();
    if (normalized === current) {
      if (node instanceof HTMLInputElement) writeValue(node, current);
    } else if (options.value === undefined) {
      if (node instanceof HTMLInputElement) writeValue(node, normalized);
      tracker.forceSync = true;
    }
  });
  return {
    value,
    setValue,
    input: () => numberInput({ options, initialValue, bind, edit, blur }),
    increment: () =>
      stepButton({
        disabled: stepDisabled,
        atBound: value !== null && max !== undefined && value >= max,
        step: (event) => step(1, event),
      }),
    decrement: () =>
      stepButton({
        disabled: stepDisabled,
        atBound: value !== null && min !== undefined && value <= min,
        step: (event) => step(-1, event),
      }),
  };
}

export function NumberField(props: NumberFieldProps): FigNode {
  return props.children(useNumberField(props));
}
