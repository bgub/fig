import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useMemo,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import type { FieldParts } from "../field/field.tsx";
import { expectHost } from "../internal/diagnostics.ts";
import { bindPart } from "../internal/parts.ts";

declare const __FIG_DEV__: boolean | undefined;
const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export interface FormOptions {
  /** Validation and focus order, including controls in child components. */
  fields?: readonly Pick<FieldParts, "validate" | "focus">[];
  validate?: (
    data: FormData,
    signal: AbortSignal,
  ) => string | null | Promise<string | null>;
  onSubmit: (data: FormData, signal: AbortSignal) => void | Promise<void>;
}

export interface FormParts {
  readonly submitting: boolean;
  readonly validationMessage: string | null;
  root(): MixinDescriptor;
}

export interface FormProps extends FormOptions {
  children: (form: FormParts) => FigNode;
}

interface FormHandlers {
  readonly bind: (node: HTMLElement, signal: AbortSignal) => void;
  readonly reset: (event: Event) => void;
  readonly submit: (event: SubmitEvent) => void;
}

const formRoot = /* @__PURE__ */ createMixin(
  (context, handlers: FormHandlers) => {
    if (__DEV__) expectHost(context, "form root", "form");
    return {
      novalidate: true,
      bind: bindPart(context, handlers.bind, handlers.bind),
      mix: [
        on("submit", (event) => {
          if (event.defaultPrevented) return;
          event.preventDefault();
          handlers.submit(event);
        }),
        on("reset", (event) => handlers.reset(event)),
      ],
    };
  },
);

export function useForm(options: FormOptions): FormParts {
  const [submitting, setSubmitting] = useState(false);
  const [validationMessage, setMessage] = useState<string | null>(null);
  const tracker = useMemo(
    () => ({
      phase: "idle" as "idle" | "validating" | "submitting",
      sequence: 0,
    }),
    [],
  );
  const run = useStableEvent(
    async (event: SubmitEvent | null, signal: AbortSignal) => {
      if (signal.aborted) return;
      setMessage(null);
      const form = event?.currentTarget;
      if (!(form instanceof HTMLFormElement)) {
        tracker.phase = "idle";
        setSubmitting(false);
        return;
      }
      setSubmitting(true);
      try {
        // Capture the submitter before a pending render disables its button.
        const submitter = event?.submitter ?? undefined;
        const data = new FormData(form, submitter);
        const skipValidation =
          (submitter instanceof HTMLButtonElement ||
            submitter instanceof HTMLInputElement) &&
          submitter.formNoValidate;
        if (!skipValidation) {
          tracker.phase = "validating";
          const fields = options.fields ?? [];
          const valid = await Promise.all(
            fields.map((field) => field.validate(signal)),
          );
          if (signal.aborted || !form.isConnected) return;
          const first = valid.indexOf(false);
          if (first !== -1) {
            fields[first]!.focus();
            return;
          }
          if (!form.reportValidity()) return;
          const message = await options.validate?.(data, signal);
          if (signal.aborted || !form.isConnected) return;
          if (message) {
            setMessage(message);
            return;
          }
        }
        tracker.phase = "submitting";
        await options.onSubmit(data, signal);
      } catch (error) {
        if (!signal.aborted)
          setMessage(
            error instanceof Error
              ? error.message || "Submission failed"
              : "Submission failed",
          );
      } finally {
        if (!signal.aborted) {
          tracker.phase = "idle";
          setSubmitting(false);
        }
      }
    },
  );
  const bind = useMemo(() => {
    const signals = new WeakSet<AbortSignal>();
    const onInput = () => {
      if (tracker.phase === "submitting") return;
      if (tracker.phase === "validating") {
        tracker.sequence++;
        void run(null);
        return;
      }
      setMessage(null);
    };
    return (node: HTMLElement, signal: AbortSignal) => {
      if (signals.has(signal)) return;
      signals.add(signal);
      node.addEventListener("input", onInput, { capture: true, signal });
    };
  }, []);
  const handlers: FormHandlers = {
    bind,
    submit(event) {
      tracker.sequence++;
      void run(event);
    },
    reset(event) {
      const token = ++tracker.sequence;
      queueMicrotask(() => {
        if (!event.defaultPrevented && tracker.sequence === token) {
          void run(null);
        }
      });
    },
  };
  return { submitting, validationMessage, root: () => formRoot(handlers) };
}

export function Form(props: FormProps): FigNode {
  return props.children(useForm(props));
}
