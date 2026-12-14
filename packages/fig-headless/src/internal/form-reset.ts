import { flushSync } from "@bgub/fig-dom";

const pendingResets = /* @__PURE__ */ new WeakMap<
  HTMLFormElement,
  Set<Promise<void>>
>();

export function waitFormResets(form: HTMLFormElement): Promise<void> | null {
  const pending = pendingResets.get(form);
  return pending?.size ? Promise.all(pending).then(() => {}) : null;
}

/** Listens once per form, following committed host/form ownership. */
export function createFormReset(
  onReset: (form: HTMLFormElement) => void,
  onSchedule?: () => () => boolean,
) {
  const forms = new Map<HTMLFormElement, [AbortController, number] | null>();
  const inputs = new Map<
    HTMLElement,
    [HTMLFormElement, AbortSignal, () => void]
  >();
  const flushers = new Set<(sync: boolean) => boolean>();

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
          const owners: HTMLFormElement[] = [];
          for (const [owner, active] of forms) {
            if (active || owner.isConnected) {
              owners.push(owner);
              pendingResets.set(
                owner,
                (pendingResets.get(owner) ?? new Set()).add(pending),
              );
            } else forms.delete(owner);
          }
          const finish = (sync = true): boolean => {
            if (!done) return false;
            const resolve = done;
            done = undefined;
            clearTimeout(timer);
            for (const owner of owners)
              pendingResets.get(owner)?.delete(pending);
            flushers.delete(flushOne);
            try {
              if (
                forms.get(form) &&
                !event.defaultPrevented &&
                allow?.() !== false
              ) {
                if (sync) flushSync(() => onReset(form));
                else onReset(form);
                return true;
              }
              return false;
            } finally {
              resolve();
            }
          };
          const flushOne = (sync: boolean): boolean =>
            (!forms.get(form) || !event.eventPhase) && finish(sync);
          flushers.add(flushOne);
          // The platform resets native values after dispatch. Cancellation is
          // final only then; during UI clicks microtasks flush mid-dispatch
          // while eventPhase is non-zero, so defer to a macrotask then.
          queueMicrotask(() => {
            if (forms.get(form) && event.eventPhase)
              timer = setTimeout(finish, 0);
            else finish();
          });
        },
        { capture: true, signal: controller.signal },
      );
    }
    current[1]++;
    const release = () => {
      if (inputs.get(node) !== entry) return;
      inputs.delete(node);
      signal.removeEventListener("abort", release);
      if (--current[1]) return;
      current[0].abort();
      forms.set(form, null);
      if (flushers.size) queueMicrotask(flush);
    };
    const entry: [HTMLFormElement, AbortSignal, () => void] = [
      form,
      signal,
      release,
    ];
    inputs.set(node, entry);
    signal.addEventListener("abort", release, { once: true });
  }
  function flush(sync = true): boolean {
    let ran = false;
    for (const run of new Set(flushers)) ran = run(sync) || ran;
    return ran;
  }
  return { bind, flush };
}
