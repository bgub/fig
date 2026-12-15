import { flushSync } from "@bgub/fig-dom";

const pendingResets = /* @__PURE__ */ new WeakMap<
  HTMLFormElement,
  Set<Promise<void>>
>();

export function waitFormResets(form: HTMLFormElement): Promise<void> | null {
  const pending = pendingResets.get(form);
  return pending?.size ? Promise.all(pending).then(() => {}) : null;
}

export function ownerForm(node: HTMLElement): HTMLFormElement | null {
  return "form" in node
    ? (node as HTMLInputElement).form
    : node.closest("form");
}

/** Listens once per form, following committed host/form ownership. */
export function createFormReset(
  onReset: (form: HTMLFormElement) => void,
  onSchedule?: () => () => boolean,
  retain?: boolean,
) {
  const forms = new Map<HTMLFormElement, AbortController | null>();
  const inputs = new Map<
    HTMLElement,
    [HTMLFormElement, AbortSignal, (reassigned?: boolean | Event) => void]
  >();
  const flushers = new Set<(sync?: boolean) => boolean>();

  function bind(node: HTMLElement, signal: AbortSignal): void {
    const previous = inputs.get(node);
    const form = ownerForm(node);
    if (previous?.[1] === signal && previous[0] === form) return;
    previous?.[2](true);
    if (!form) return;
    let controller = forms.get(form);
    if (!controller) {
      forms.set(form, (controller = new AbortController()));
      form.addEventListener(
        "reset",
        (event) => {
          if (event.target !== event.currentTarget) return;
          const allow = onSchedule?.();
          let done!: () => void;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const pending = new Promise<void>((resolve) => {
            done = resolve;
          });
          const owners: Set<Promise<void>>[] = [];
          for (const [owner, active] of forms) {
            if (active || owner.isConnected) {
              let set = pendingResets.get(owner);
              if (!set) pendingResets.set(owner, (set = new Set()));
              owners.push(set.add(pending));
            } else forms.delete(owner);
          }
          const finish = (sync?: boolean): boolean => {
            if (!flushers.delete(flushOne)) return false;
            clearTimeout(timer);
            for (const set of owners) set.delete(pending);
            try {
              if (
                forms.get(form) &&
                !event.defaultPrevented &&
                allow?.() !== false
              ) {
                if (sync !== false) flushSync(() => onReset(form));
                else onReset(form);
                return true;
              }
              return false;
            } finally {
              done();
            }
          };
          const flushOne = (sync?: boolean): boolean =>
            (!forms.get(form) || !event.eventPhase) && finish(sync);
          flushers.add(flushOne);
          // The platform resets native values after dispatch. Cancellation is
          // final only then; during UI clicks microtasks flush mid-dispatch
          // while eventPhase is non-zero, so defer to a macrotask then.
          queueMicrotask(() => {
            if (forms.get(form) && event.eventPhase) timer = setTimeout(finish);
            else finish();
          });
        },
        { capture: true, signal: controller.signal },
      );
    }
    const release = (reassigned?: boolean | Event) => {
      inputs.delete(node);
      signal.removeEventListener("abort", release);
      for (const [, [owner]] of inputs) if (owner === form) return;
      controller.abort();
      if (retain && reassigned !== true) forms.set(form, null);
      else forms.delete(form);
      if (flushers.size) queueMicrotask(flush);
    };
    inputs.set(node, [form, signal, release]);
    signal.addEventListener("abort", release);
  }
  function flush(sync?: boolean): boolean {
    let ran = false;
    for (const run of [...flushers]) ran = run(sync) || ran;
    return ran;
  }
  return { bind, flush };
}
