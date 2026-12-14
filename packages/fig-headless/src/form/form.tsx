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
import { FORM_CHANGE_EVENT } from "../internal/form-change.ts";
import { bindPart } from "../internal/parts.ts";

declare const __FIG_DEV__: boolean | undefined;
const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;
const IDLE = 0;
const VALIDATING = 1;
const SUBMITTING = 2;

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
  readonly submit: (event: SubmitEvent) => void;
}

const formRoot = /* @__PURE__ */ createMixin(
  (context, handlers: FormHandlers) => {
    if (__DEV__) expectHost(context, "form root", "form");
    return {
      novalidate: true,
      bind: bindPart(context, handlers.bind, handlers.bind),
      mix: on("submit", (event) => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        handlers.submit(event);
      }),
    };
  },
);

export function useForm(options: FormOptions): FormParts {
  const [submitting, setSubmitting] = useState(false);
  const [validationMessage, setMessage] = useState<string | null>(null);
  const tracker = useMemo(
    () => ({
      phase: IDLE,
      sequence: 0,
      pendingResets: new Set<Promise<void>>(),
    }),
    [],
  );
  const run = useStableEvent(
    async (event: SubmitEvent | null, signal: AbortSignal) => {
      if (signal.aborted) return;
      setMessage(null);
      const form = event?.currentTarget;
      if (!(form instanceof HTMLFormElement)) {
        tracker.phase = IDLE;
        setSubmitting(false);
        return;
      }
      setSubmitting(true);
      const pendingResets = tracker.pendingResets;
      const waitReset = () =>
        pendingResets.size ? Promise.all(pendingResets) : Promise.resolve();
      try {
        // Capture the submitter before a pending render disables its button.
        const submitter = event!.submitter ?? undefined;
        const data = new FormData(form, submitter);
        if (
          !(
            (submitter instanceof HTMLButtonElement ||
              submitter instanceof HTMLInputElement) &&
            submitter.formNoValidate
          )
        ) {
          tracker.phase = VALIDATING;
          const fields = options.fields ?? [];
          const valid = await Promise.all(
            fields.map((field) => field.validate(signal)),
          );
          await waitReset();
          while (pendingResets.size) await Promise.all(pendingResets);
          if (signal.aborted || !form.isConnected) return;
          const first = valid.indexOf(false);
          if (first !== -1) {
            fields[first]!.focus();
            return;
          }
          if (!form.reportValidity()) return;
          const message = await options.validate?.(data, signal);
          await waitReset();
          while (pendingResets.size) await Promise.all(pendingResets);
          if (signal.aborted || !form.isConnected) return;
          if (message) {
            setMessage(message);
            return;
          }
        }
        tracker.phase = SUBMITTING;
        await options.onSubmit(data, signal);
      } catch (error) {
        await waitReset();
        while (pendingResets.size) await Promise.all(pendingResets);
        if (!signal.aborted)
          setMessage(
            (error instanceof Error && error.message) || "Submission failed",
          );
      } finally {
        if (!signal.aborted) {
          tracker.phase = IDLE;
          setSubmitting(false);
        }
      }
    },
  );
  const bind = useMemo(() => {
    let bound: AbortSignal | undefined;
    const onInput = () => {
      if (tracker.phase === SUBMITTING) return;
      if (tracker.phase === VALIDATING) {
        tracker.sequence++;
        void run(null);
      } else setMessage(null);
    };
    return (node: HTMLElement, signal: AbortSignal) => {
      if (bound === signal) return;
      bound = signal;
      const onReset = (event: Event) => {
        if (event.target !== event.currentTarget) return;
        const token = tracker.sequence;
        let release: (() => void) | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        tracker.pendingResets.add(pending);
        const doc = node.ownerDocument;
        const root = node.getRootNode();
        const bubbleTarget =
          root === doc
            ? (doc?.defaultView ?? doc)
            : root !== node
              ? root
              : null;
        const finish = (abort: boolean) => {
          if (!release) return;
          const done = release;
          release = undefined;
          clearTimeout(timer);
          bubbleTarget?.removeEventListener("reset", onBubble);
          signal.removeEventListener("abort", onAbort);
          tracker.pendingResets.delete(pending);
          if (abort && !event.defaultPrevented && tracker.sequence === token)
            void run(null);
          done();
        };
        const onAbort = () => finish(false);
        const onBubble = (bubbled: Event) => {
          if (bubbled === event) finish(true);
        };
        bubbleTarget?.addEventListener("reset", onBubble);
        signal.addEventListener("abort", onAbort, { once: true });
        queueMicrotask(() => {
          if (!release) return;
          if (event.eventPhase) timer = setTimeout(() => finish(true), 0);
          else finish(true);
        });
      };
      node.addEventListener("input", onInput, { capture: true, signal });
      node.addEventListener(FORM_CHANGE_EVENT, onInput, { signal });
      node.addEventListener("reset", onReset, { capture: true, signal });
    };
  }, []);
  const handlers: FormHandlers = {
    bind,
    submit(event) {
      tracker.sequence++;
      void run(event);
    },
  };
  return { submitting, validationMessage, root: () => formRoot(handlers) };
}

export function Form(props: FormProps): FigNode {
  return props.children(useForm(props));
}
