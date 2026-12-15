import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  useMemo,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type ChangeDetails,
  createChangeDetails,
} from "../internal/changes.ts";
import { useValueOwner } from "../internal/controllable-value.ts";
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
  largeStep?: number;
  allowOutOfRange?: boolean;
  snapOnStep?: boolean;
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
  readonly commit: (event: Event) => void;
  readonly keydown: (event: KeyboardEvent) => void;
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
      required: options.required || context.props.required,
      readonly: options.readOnly || context.props.readonly,
      disabled: options.disabled || context.props.disabled,
      defaultValue: state.initialValue ?? "",
      mix: [
        on("input", state.edit),
        on("change", state.commit),
        on("blur", state.commit, { capture: true }),
        on("keydown", state.keydown),
      ],
    };
  },
);

function stepEvents(step: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  let repeated = false;
  const stop = () => clearTimeout(timer);
  return [
    on("click", (event) => {
      if (!event.defaultPrevented && (!repeated || !event.detail)) step();
      repeated = false;
    }),
    on("pointerdown", (event, signal) => {
      if (event.defaultPrevented || event.button !== 0) return;
      stop();
      repeated = false;
      const button = event.currentTarget as HTMLButtonElement;
      function repeat() {
        if (button.matches(":disabled")) return;
        repeated = true;
        timer = setTimeout(repeat, 60);
        step();
      }
      timer = setTimeout(repeat, 400);
      signal.addEventListener("abort", stop, { once: true });
    }),
    on("pointerup", stop),
    on("pointerleave", stop),
    on("pointercancel", stop),
    on("blur", stop),
  ];
}

const stepButton = /* @__PURE__ */ createMixin(
  (
    context,
    events: ReturnType<typeof stepEvents>,
    locked: boolean,
    atBound: boolean,
  ) => {
    if (__DEV__) expectHost(context, "number field step button", "button");
    const disabled = locked || context.props.disabled;
    return {
      type: "button",
      disabled,
      "aria-disabled":
        !disabled && atBound ? "true" : context.props["aria-disabled"],
      "data-disabled": disabled || atBound ? "" : undefined,
      mix: disabled ? undefined : events,
    };
  },
);

function finite(value?: number | null) {
  return Number.isFinite(value) ? value || 0 : null;
}

function bounds(
  min?: number,
  max?: number,
  step?: number | string,
  locked?: boolean,
) {
  return {
    min: finite(min) ?? -Infinity,
    max: finite(max) ?? Infinity,
    disabled: !!locked || String(step).toLowerCase() === "any",
  };
}

function locked(node: HTMLInputElement) {
  return node.readOnly || node.matches(":disabled");
}

function writeValue(node: HTMLInputElement, value: number | null) {
  const next = String(value ?? "");
  if (node.value !== next || node.validity.badInput) node.value = next;
}

function change(node: HTMLInputElement, next: number) {
  if (!Number.isFinite(next) || next === node.valueAsNumber) return;
  node.valueAsNumber = next;
  node.dispatchEvent(new Event("input", { bubbles: true }));
}

export function useNumberField(
  options: NumberFieldOptions = {},
): NumberFieldParts {
  const reconcile = useRegistrationReconcile();
  const owner = useValueOwner({
    value: options.value === undefined ? undefined : finite(options.value),
    defaultValue: finite(options.defaultValue),
    onChange: options.onValueChange,
    reconcile,
  });
  const value = owner.value;

  const [host, setHost] = useState(() =>
    bounds(
      options.min,
      options.max,
      options.step,
      options.disabled || options.readOnly,
    ),
  );
  const tracker = useMemo(
    () => ({
      initialValue: value,
      editToken: 0,
      lastEdited: undefined as number | null | undefined,
      node: null as HTMLInputElement | null,
    }),
    [],
  );
  const input = useMemo(() => createPartSlot(reconcile), []);
  const reset = useMemo(
    () =>
      createFormReset(
        () => {
          tracker.node = null;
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
  const inputNode = () => input.node() as HTMLInputElement | null;
  useBeforePaint(() => {
    const node = inputNode();
    if (node) {
      if (__DEV__) assertControlLabel(node);
      const synced = owner.current();
      // Keep an edit through its own render, but retire it on replacement,
      // a controlled refusal, or an external value change.
      if (tracker.node !== node || tracker.lastEdited !== synced)
        tracker.lastEdited = undefined;
      if (
        tracker.lastEdited === undefined ||
        (!node.validity.badInput && node.ownerDocument.activeElement !== node)
      )
        writeValue(node, synced);
      const next = bounds(
        parseFloat(node.min),
        parseFloat(node.max),
        node.step,
        locked(node),
      );
      if (
        next.disabled !== host.disabled ||
        next.min !== host.min ||
        next.max !== host.max
      )
        setHost(next);
    }
    tracker.node = node;
  });

  const edit = (event: Event) => {
    const node = event.currentTarget as HTMLInputElement;
    reset.flush(false);
    const bad = node.validity.badInput;
    const next = bad ? owner.current() : finite(node.valueAsNumber);
    if (
      event.defaultPrevented ||
      locked(node) ||
      // Normalization may undo a same-task edit back to the controlled prop.
      (!bad &&
        !owner.change(
          next,
          createChangeDetails(event, node),
          tracker.lastEdited,
        ))
    ) {
      writeValue(node, owner.current());
      return;
    }
    tracker.editToken++;
    tracker.lastEdited = next;
  };

  const commit = (event: Event) => {
    const node = event.currentTarget as HTMLInputElement;
    if (node.validity.badInput || locked(node)) return;
    // A controlled edit can reach change or blur before its prop commits.
    let next = tracker.lastEdited;
    if (next != null && next === node.valueAsNumber) {
      const step = Number(node.step);
      if (options.snapOnStep !== false && step > 0) {
        // defaultValue reflects the value attribute used by native stepping.
        const base =
          finite(parseFloat(node.min)) ??
          finite(parseFloat(node.defaultValue)) ??
          0;
        const units = Number(((next - base) / step).toPrecision(15));
        next = Number((base + Math.round(units) * step).toPrecision(15));
      }
      if (!options.allowOutOfRange)
        next = Math.max(host.min, Math.min(host.max, next));
      change(node, next);
    }
    tracker.lastEdited = undefined;
    if (event.type === "blur") writeValue(node, finite(node.valueAsNumber));
  };
  const keydown = (event: KeyboardEvent) => {
    const node = event.currentTarget as HTMLInputElement;
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      locked(node)
    )
      return;
    const { key } = event;
    const large = options.largeStep ?? Number(node.step) * 10;
    const next =
      key === "Home"
        ? host.min
        : key === "End"
          ? host.max
          : key === "PageUp" || key === "PageDown"
            ? (node.valueAsNumber || 0) + (key === "PageUp" ? large : -large)
            : NaN;
    if (!Number.isFinite(next)) return;
    event.preventDefault();
    change(
      node,
      Math.max(host.min, Math.min(host.max, Number(next.toPrecision(15)))),
    );
  };
  const buttons = useMemo(
    () =>
      [1, -1].map((direction) =>
        stepEvents(() => {
          const node = inputNode();
          if (!node || locked(node) || node.step.toLowerCase() === "any")
            return;
          reset.flush();
          const previous = node.value;
          if (direction > 0) node.stepUp();
          else node.stepDown();
          if (node.value !== previous)
            node.dispatchEvent(new Event("input", { bubbles: true }));
        }),
      ),
    [],
  );
  const setValue = (next: number | null) => {
    reset.flush();
    const normalized = finite(next);
    if (!owner.change(normalized, createChangeDetails(null))) return;
    tracker.editToken++;
    tracker.lastEdited = undefined;
    const node = inputNode();
    if (node && normalized === owner.current()) writeValue(node, normalized);
  };
  return {
    value,
    setValue,
    input: () =>
      numberInput({
        options,
        initialValue: tracker.initialValue,
        bind,
        edit,
        commit,
        keydown,
      }),
    increment: () =>
      stepButton(
        buttons[0]!,
        host.disabled,
        value !== null && value >= host.max,
      ),
    decrement: () =>
      stepButton(
        buttons[1]!,
        host.disabled,
        value !== null && value <= host.min,
      ),
  };
}

export function NumberField(props: NumberFieldProps): FigNode {
  return props.children(useNumberField(props));
}
