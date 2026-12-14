import { on } from "@bgub/fig-dom";
import { createFormReset } from "../internal/form-reset.ts";
import {
  createMixin,
  type FigNode,
  type MixinContext,
  type MixinDescriptor,
  useBeforePaint,
  useId,
  useStableEvent,
  useState,
  useMemo,
} from "@bgub/fig";
import {
  assertControlLabel,
  assertSinglePart,
  assertUniqueIds,
  expectHost,
} from "../internal/diagnostics.ts";
import {
  createPartReference,
  type PartReference,
} from "../internal/part-reference.ts";
import { usePartIds } from "../internal/ids.ts";
import { bindPart, setIdReference } from "../internal/parts.ts";
import { createPartCollection } from "../internal/registration.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type FieldControl =
  | HTMLInputElement
  | HTMLTextAreaElement
  | HTMLSelectElement;
export interface FieldOptions {
  validationMode?: "onSubmit" | "onBlur" | "onChange";
  validate?: (
    value: string,
    control: FieldControl,
    signal: AbortSignal,
  ) => string | null | Promise<string | null>;
  disabled?: boolean;
  /** Marks the control invalid and points it at the error message. */
  invalid?: boolean;
  required?: boolean;
}

export interface FieldParts {
  readonly invalid: boolean;
  readonly validating: boolean;
  readonly validationMessage: string | null;
  validate(signal?: AbortSignal): Promise<boolean>;
  clearValidation(): void;
  focus(): void;
  /** Applies to the caller's own control: an input, select, or widget part. */
  control(): MixinDescriptor;
  /** A stable key is required when rendering more than one description. */
  description(key?: unknown): MixinDescriptor;
  /** A stable key is required when rendering more than one error. */
  error(key?: unknown): MixinDescriptor;
  label(): MixinDescriptor;
}

export interface FieldProps extends FieldOptions {
  children: (field: FieldParts) => FigNode;
}

interface FieldState {
  readonly validationMode: FieldOptions["validationMode"];
  readonly check: (
    validate: boolean,
    externalSignal?: AbortSignal,
  ) => Promise<boolean>;
  readonly onInput: (event: Event) => void;
  readonly controlId: string;
  readonly disabled: boolean;
  readonly invalid: boolean;
  readonly labelId: string;
  readonly bind: (
    node: HTMLElement,
    signal: AbortSignal,
    part: FieldPart,
  ) => void;
  readonly required: boolean;
}

type FieldPart =
  | {
      readonly kind: "control";
      readonly describedBy: string | undefined;
      readonly label: PartReference;
    }
  | { readonly kind: "description" }
  | { readonly kind: "error" }
  | { readonly kind: "label"; readonly control: PartReference };

interface FieldMessageOwnState {
  readonly id: string;
  readonly kind: "description" | "error";
}

const defaultDescription = Symbol("fig-headless.field.description");
const defaultError = Symbol("fig-headless.field.error");
const abortedCheck = Symbol();

const fieldLabelMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: FieldState) => {
    if (__DEV__) expectHost(context, "field label", "label");
    const control = createPartReference(context, "for", state.controlId);
    return {
      bind: bindPart(context, state.bind, (node, signal) =>
        state.bind(node, signal, {
          kind: "label",
          control,
        }),
      ),
      // A wrapping label needs no `for`, but pointing at the control also works
      // when the two are siblings, which is the arrangement that needs help.
      ...control.props,
      id: context.props.id ?? state.labelId,
    };
  },
);

const fieldControlMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: FieldState) => {
    const label = createPartReference(
      context,
      "aria-labelledby",
      state.labelId,
    );
    return {
      ...label.props,
      "aria-invalid": state.invalid ? "true" : undefined,
      mix: [
        on("input", (event) => state.onInput(event)),
        on("blur", () => {
          if (state.validationMode === "onBlur")
            void state.check(true, undefined);
        }),
      ],
      bind: bindPart(context, state.bind, (node, signal) =>
        state.bind(node, signal, {
          describedBy: context.props["aria-describedby"],
          label,
          kind: "control",
        }),
      ),
      disabled: state.disabled ? true : context.props.disabled,
      id: context.props.id ?? state.controlId,
      required: state.required ? true : context.props.required,
    };
  },
);

const fieldMessageMixin = /* @__PURE__ */ createMixin(
  (context: MixinContext, state: FieldState, own: FieldMessageOwnState) => ({
    bind: bindPart(context, state.bind, (node, signal) =>
      state.bind(node, signal, { kind: own.kind }),
    ),
    id: context.props.id ?? own.id,
  }),
);

/**
 * Ties one control to its label, description, and error message.
 *
 * Only mounted messages enter the description list. Errors participate
 * while native, custom or caller-supplied validation marks the field invalid.
 */
export function useField(options: FieldOptions = {}): FieldParts {
  const { disabled = false, required = false } = options;
  const id = useId();
  const controlId = `${id}-control`;
  const labelId = `${id}-label`;
  const idFor = usePartIds();
  const requestReconcile = useRegistrationReconcile();
  const parts = useMemo(
    () => createPartCollection<FieldPart>(requestReconcile),
    [],
  );

  const [validationMessage, setMessage] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const invalid = options.invalid === true || validationMessage !== null;
  const control = () =>
    parts.items().find((part) => part.value.kind === "control")?.node;
  const tracker = useMemo(
    () => ({
      latest: undefined as
        | { readonly promise: Promise<boolean>; readonly token: number }
        | undefined,
      pending: undefined as
        | {
            readonly event: Event;
            readonly previousSnapshot: string | null;
            readonly token: number;
            readonly validate: boolean;
          }
        | undefined,
      snapshot: null as string | null,
      token: 0,
    }),
    [],
  );
  const check = useStableEvent(
    (
      validate: boolean,
      externalSignal: AbortSignal | undefined,
      ownSignal: AbortSignal,
    ): Promise<boolean> => {
      const token = ++tracker.token;
      tracker.pending = undefined;
      const node = control();
      tracker.snapshot = controlSnapshot(node);
      if (ownSignal.aborted || externalSignal?.aborted) {
        tracker.latest = undefined;
        if (!ownSignal.aborted) setValidating(false);
        return Promise.resolve(false);
      }
      if (!validate) {
        tracker.latest = undefined;
        setValidating(false);
        setMessage(null);
        return Promise.resolve(true);
      }
      const finish = (valid: boolean, message: string | null) => {
        setValidating(false);
        setMessage(message);
        const promise = Promise.resolve(valid);
        if (tracker.token === token) tracker.latest = { token, promise };
        return promise;
      };
      if (!node || node.matches(":disabled")) return finish(true, null);
      if (options.invalid) return finish(false, null);
      if (
        !(
          node instanceof HTMLInputElement ||
          node instanceof HTMLSelectElement ||
          node instanceof HTMLTextAreaElement
        ) ||
        !node.willValidate
      ) {
        return finish(true, null);
      }
      if (!node.validity.valid) {
        return finish(false, node.validationMessage || "Invalid value");
      }
      if (!options.validate) return finish(true, null);

      const value = node.value;
      const numeric =
        node instanceof HTMLInputElement && node.type === "number"
          ? node.valueAsNumber
          : Number.NaN;
      const controller = externalSignal ? new AbortController() : undefined;
      const onOwnAbort = () => controller?.abort();
      const onExternalAbort = () => {
        controller!.abort();
        if (!ownSignal.aborted) setValidating(false);
      };
      const release = () => {
        if (!controller) return;
        ownSignal.removeEventListener("abort", onOwnAbort);
        externalSignal!.removeEventListener("abort", onExternalAbort);
      };
      if (controller) {
        ownSignal.addEventListener("abort", onOwnAbort, { once: true });
        externalSignal!.addEventListener("abort", onExternalAbort, {
          once: true,
        });
      }
      const activeSignal = controller?.signal ?? ownSignal;
      const onAborted = async (): Promise<boolean> => {
        if (externalSignal?.aborted) return false;
        // Let a superseding check() publish tracker.latest before inspecting it.
        await Promise.resolve();
        if (externalSignal?.aborted) return false;
        const latest = tracker.latest;
        return latest !== undefined && latest.token > token
          ? abortable(latest.promise, externalSignal, false)
          : false;
      };

      let result: string | null | Promise<string | null>;
      try {
        result = options.validate(value, node, activeSignal);
      } catch (error) {
        release();
        return activeSignal.aborted
          ? onAborted()
          : finish(false, validationError(error));
      }

      if (typeof result === "string" || result === null) {
        release();
        if (activeSignal.aborted) return onAborted();
        if (node !== control() || !sameValidatedValue(node, value, numeric)) {
          if (!ownSignal.aborted) setValidating(false);
          return Promise.resolve(false);
        }
        return finish(!result, result || null);
      }

      if (activeSignal.aborted) {
        release();
        Promise.resolve(result).catch(() => {});
        return onAborted();
      }

      // Keep the prior error visible while an async check is in flight.
      setValidating(true);

      const promise = (async () => {
        try {
          const message = await abortable<string | null | typeof abortedCheck>(
            result,
            activeSignal,
            abortedCheck,
          );
          if (message === abortedCheck || activeSignal.aborted) {
            return await onAborted();
          }
          if (node !== control() || !sameValidatedValue(node, value, numeric))
            return false;
          setMessage(message || null);
          return !message;
        } catch (error) {
          if (activeSignal.aborted) return await onAborted();
          setMessage(validationError(error));
          return false;
        } finally {
          release();
          if (!ownSignal.aborted) setValidating(false);
        }
      })();

      if (tracker.token === token) tracker.latest = { token, promise };
      return promise;
    },
  );
  const onInput = useStableEvent((event: Event) => {
    const previousSnapshot =
      tracker.pending !== undefined
        ? tracker.pending.previousSnapshot
        : tracker.snapshot;
    tracker.pending = {
      event,
      previousSnapshot,
      token: ++tracker.token,
      validate: options.validationMode === "onChange",
    };
    requestReconcile();
  });
  const clearValidation = () => {
    void check(false, undefined);
  };
  const reset = useMemo(
    () =>
      createFormReset(clearValidation, () => {
        const token = ++tracker.token;
        return () => tracker.token === token;
      }),
    [],
  );
  const focus = useStableEvent(() => control()?.focus());

  useBeforePaint(() => {
    const controls: {
      readonly node: HTMLElement;
      readonly value: Extract<FieldPart, { kind: "control" }>;
    }[] = [];
    const labels: {
      readonly node: HTMLElement;
      readonly value: Extract<FieldPart, { kind: "label" }>;
    }[] = [];
    const descriptions: HTMLElement[] = [];
    const errors: HTMLElement[] = [];
    for (const part of parts.items()) {
      switch (part.value.kind) {
        case "control":
          controls.push({ node: part.node, value: part.value });
          break;
        case "label":
          labels.push({ node: part.node, value: part.value });
          break;
        case "description":
          descriptions.push(part.node);
          break;
        case "error":
          errors.push(part.node);
          break;
      }
    }
    if (__DEV__) {
      assertSinglePart(controls, "field control");
      assertSinglePart(labels, "field label");
    }
    const controlEntry = controls.at(-1);
    if (controlEntry === undefined) {
      tracker.pending = undefined;
      tracker.snapshot = null;
      return;
    }
    const node = controlEntry.node;
    const pending = tracker.pending;
    if (pending !== undefined) {
      tracker.pending = undefined;
      queueMicrotask(() => {
        if (tracker.token !== pending.token) return;
        const current = control();
        const nextSnapshot = controlSnapshot(current);
        if (
          pending.event.defaultPrevented ||
          (nextSnapshot !== null && nextSnapshot === pending.previousSnapshot)
        ) {
          tracker.snapshot = nextSnapshot;
          return;
        }
        tracker.snapshot = nextSnapshot;
        void check(pending.validate, undefined);
      });
    } else {
      tracker.snapshot = controlSnapshot(node);
    }
    const label = labels.at(-1);
    label?.value.control.sync(label.node, node.id);
    controlEntry.value.label.sync(node, label?.node.id);
    if (__DEV__) assertControlLabel(node);
    descriptions.sort(compareMessageOrder);
    errors.sort(compareMessageOrder);
    if (__DEV__)
      assertUniqueIds([...descriptions, ...errors], "field messages");
    const described = uniqueReferences([
      ...(controlEntry.value.describedBy?.split(/\s+/) ?? []),
      ...descriptions.map((description) => description.id),
      ...(invalid ? errors.map((error) => error.id) : []),
    ]).join(" ");
    setIdReference(node, "aria-describedby", described);
  });

  const bind = useMemo<FieldState["bind"]>(
    () => (node, signal, part) => {
      const fresh = parts.bind(node, signal, part);
      if (part.kind === "control") {
        reset.bind(node, signal);
        if (fresh)
          signal.addEventListener("abort", clearValidation, { once: true });
      }
    },
    [],
  );
  const state: FieldState = {
    controlId,
    disabled,
    invalid,
    labelId,
    check,
    onInput,
    validationMode: options.validationMode,
    bind,
    required,
  };

  return {
    invalid,
    validating,
    validationMessage,
    validate: (signal?: AbortSignal) => check(true, signal),
    clearValidation,
    focus,
    control: () => fieldControlMixin(state),
    description: (key = defaultDescription) =>
      fieldMessageMixin(state, {
        id: idFor(key, "description"),
        kind: "description",
      }),
    error: (key = defaultError) =>
      fieldMessageMixin(state, { id: idFor(key, "error"), kind: "error" }),
    label: () => fieldLabelMixin(state),
  };
}

function validationError(error: unknown): string {
  return (error instanceof Error && error.message) || "Validation failed";
}

function abortable<T>(
  promise: PromiseLike<T>,
  signal: AbortSignal | undefined,
  onAbort: T,
): Promise<T> {
  const settled = Promise.resolve(promise);
  if (!signal) return settled;
  if (signal.aborted) {
    settled.catch(() => {});
    return Promise.resolve(onAbort);
  }
  return new Promise((resolve, reject) => {
    const stop = () => resolve(onAbort);
    signal.addEventListener("abort", stop, { once: true });
    settled.then(
      (value) => {
        signal.removeEventListener("abort", stop);
        resolve(signal.aborted ? onAbort : value);
      },
      (error) => {
        signal.removeEventListener("abort", stop);
        if (signal.aborted) resolve(onAbort);
        else reject(error);
      },
    );
  });
}

function sameValidatedValue(
  node: FieldControl,
  value: string,
  numeric: number,
): boolean {
  return (
    !node.validity.badInput &&
    (node.value === value ||
      (Number.isFinite(numeric) &&
        (node as HTMLInputElement).valueAsNumber === numeric))
  );
}

function controlSnapshot(node: HTMLElement | undefined): string | null {
  if (node instanceof HTMLInputElement)
    return `${node.value}\0${node.checked}\0${node.validity.badInput}`;
  if (node instanceof HTMLTextAreaElement)
    return `${node.value}\0${node.validity.badInput}`;
  if (node instanceof HTMLSelectElement)
    return [...node.selectedOptions].map((option) => option.index).join(",");
  return null;
}

// Stable registrations outlive keyed moves. Read order after DOM placement;
// unrelated trees have no DOM order, so retain their registration order.
function compareMessageOrder(first: HTMLElement, second: HTMLElement): number {
  const position = first.compareDocumentPosition(second);
  if (position & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
  if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
  if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  return 0;
}

function uniqueReferences(references: readonly string[]): string[] {
  return [...new Set(references.filter((reference) => reference !== ""))];
}

/**
 * {@link useField} as a component, for a field that is not already a
 * component of its own.
 */
export function Field(props: FieldProps): FigNode {
  return props.children(useField(props));
}
