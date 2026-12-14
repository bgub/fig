import { flushSync } from "@bgub/fig-dom";

const pendingResets = /* @__PURE__ */ new WeakMap<
  HTMLFormElement,
  Set<Promise<void>>
>();

export function waitFormResets(form: HTMLFormElement): Promise<void> | null {
  const set = pendingResets.get(form);
  return set?.size ? Promise.all(set).then(() => {}) : null;
}

/** Listens once per form, following committed host/form ownership. */
export function createFormReset(
  onReset: (form: HTMLFormElement) => void,
  onSchedule?: () => () => boolean,
) {
  const forms = new Map<HTMLFormElement, [AbortController, number]>();
  const inputs = new Map<
    HTMLElement,
    [HTMLFormElement, AbortSignal, () => void]
  >();
  const flushers = new Set<(sync: boolean) => void>();

  function bind(node: HTMLElement, signal: AbortSignal): void {
    const previous = inputs.get(node);
    const form =
      "form" in node ? (node as HTMLInputElement).form : node.closest("form");
    if (previous?.[1] === signal && previous[0] === form) return;
    previous?.[2]();
    if (!form) return;
    let current = forms.get(form);
    if (!current) {
      const controller = new AbortController();
      const formSignal = controller.signal;
      current = [controller, 0];
      forms.set(form, current);
      form.addEventListener(
        "reset",
        (event) => {
          if (event.target !== event.currentTarget) return;
          const allow = onSchedule?.();
          let done: (() => void) | undefined;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const pending = new Promise<void>((resolve) => {
            done = resolve;
          });
          const set = pendingResets.get(form) ?? new Set<Promise<void>>();
          pendingResets.set(form, set.add(pending));
          const onAbort = () =>
            queueMicrotask(() => {
              if (!forms.has(form)) finish(false);
            });
          const finish = (run: boolean, sync = true) => {
            if (!done) return;
            const resolve = done;
            done = undefined;
            clearTimeout(timer);
            formSignal.removeEventListener("abort", onAbort);
            set.delete(pending);
            flushers.delete(flushOne);
            try {
              if (
                run &&
                forms.has(form) &&
                !event.defaultPrevented &&
                allow?.() !== false
              ) {
                if (sync) flushSync(() => onReset(form));
                else onReset(form);
              }
            } finally {
              resolve();
            }
          };
          const flushOne = (sync: boolean) => {
            if (!event.eventPhase) finish(true, sync);
          };
          flushers.add(flushOne);
          formSignal.addEventListener("abort", onAbort, { once: true });
          // The platform resets native values after dispatch. Cancellation is
          // final only then; during UI clicks microtasks flush mid-dispatch
          // while eventPhase is non-zero, so defer to a macrotask then.
          queueMicrotask(() => {
            if (!forms.has(form)) finish(false);
            else if (event.eventPhase) timer = setTimeout(finish, 0, true);
            else finish(true);
          });
        },
        { capture: true, signal: formSignal },
      );
    }
    current[1]++;
    const release = () => {
      if (inputs.get(node) !== entry) return;
      inputs.delete(node);
      signal.removeEventListener("abort", release);
      if (--current[1]) return;
      current[0].abort();
      forms.delete(form);
    };
    const entry: [HTMLFormElement, AbortSignal, () => void] = [
      form,
      signal,
      release,
    ];
    inputs.set(node, entry);
    signal.addEventListener("abort", release, { once: true });
  }
  function flush(sync = true): void {
    for (const run of new Set(flushers)) run(sync);
  }
  return { bind, flush };
}
