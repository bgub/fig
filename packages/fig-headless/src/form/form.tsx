import {
  createMixin,
  type FigNode,
  type MixinDescriptor,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import type { FieldParts } from "../field/field.tsx";
import { bindPart } from "../internal/parts.ts";
import { expectHost } from "../internal/diagnostics.ts";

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

const formRoot = /* @__PURE__ */ createMixin(
  (context, run: (event: SubmitEvent | null) => Promise<void>) => {
    if (__DEV__) expectHost(context, "form root", "form");
    return {
      novalidate: true,
      bind: bindPart(context, run, (node, signal) => {
        node.addEventListener("input", () => void run(null), {
          capture: true,
          signal,
        });
      }),
      mix: [
        on("submit", (event) => {
          if (event.defaultPrevented) return;
          event.preventDefault();
          void run(event);
        }),
        on("reset", (event) => {
          queueMicrotask(() => {
            if (!event.defaultPrevented) void run(null);
          });
        }),
      ],
    };
  },
);

export function useForm(options: FormOptions): FormParts {
  const [submitting, setSubmitting] = useState(false);
  const [validationMessage, setMessage] = useState<string | null>(null);
  const run = useStableEvent(
    async (event: SubmitEvent | null, signal: AbortSignal) => {
      if (signal.aborted) return;
      setMessage(null);
      const form = event?.currentTarget;
      if (!(form instanceof HTMLFormElement)) {
        setSubmitting(false);
        return;
      }
      setSubmitting(true);
      try {
        // Capture the submitter before a pending render disables its button.
        const data = new FormData(form, event?.submitter ?? undefined);
        const fields = options.fields ?? [];
        const valid = await Promise.all(
          fields.map((field) => field.validate()),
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
        if (message) setMessage(message);
        else await options.onSubmit(data, signal);
      } catch (error) {
        if (!signal.aborted)
          setMessage(
            error instanceof Error
              ? error.message || "Submission failed"
              : "Submission failed",
          );
      } finally {
        if (!signal.aborted) setSubmitting(false);
      }
    },
  );
  return { submitting, validationMessage, root: () => formRoot(run) };
}

export function Form(props: FormProps): FigNode {
  return props.children(useForm(props));
}
