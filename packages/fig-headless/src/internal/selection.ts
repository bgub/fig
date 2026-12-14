import { useMemo } from "@bgub/fig";
import type { ChangeDetails } from "./changes.ts";
import { useControllableValue } from "./controllable-value.ts";
import { createFormReset } from "./form-reset.ts";
import { FORM_CHANGE_EVENT } from "./form-change.ts";
import { sameValue } from "./parts.ts";

function ownerForm(node: HTMLElement): HTMLFormElement | null {
  return "form" in node
    ? (node as HTMLInputElement).form
    : node.closest("form");
}

export function createSelectionForm<Value>(
  initial: readonly Value[],
  onReset: () => void,
  onSchedule?: () => () => boolean,
) {
  let committed = initial;
  let notified: readonly Value[] | undefined;
  let notifiedForms: Set<HTMLFormElement> | undefined;
  const resettingForms = new Set<HTMLFormElement>();
  const removedForms = new Set<HTMLFormElement>();
  const reset = createFormReset((form) => {
    resettingForms.add(form);
    removedForms.delete(form);
    onReset();
  }, onSchedule);
  const nodes = new Map<
    HTMLElement,
    { signal: AbortSignal; form: HTMLFormElement | null }
  >();
  function bind(node: HTMLElement, signal: AbortSignal) {
    reset.bind(node, signal);
    const form = ownerForm(node);
    const existing = nodes.get(node);
    if (existing?.signal === signal) {
      if (existing.form !== null && existing.form !== form)
        removedForms.add(existing.form);
      existing.form = form;
      return;
    }
    const entry = { signal, form };
    nodes.set(node, entry);
    signal.addEventListener(
      "abort",
      () => {
        if (nodes.get(node) !== entry) return;
        nodes.delete(node);
        const detachedForm = ownerForm(node) ?? entry.form;
        if (detachedForm !== null) removedForms.add(detachedForm);
      },
      { once: true },
    );
  }
  function notify(skip?: ReadonlySet<HTMLFormElement>): Set<HTMLFormElement> {
    const seen = new Set<HTMLFormElement>();
    const dispatch = (form: HTMLFormElement | null) => {
      if (form !== null && !seen.has(form) && !skip?.has(form)) {
        seen.add(form);
        form.dispatchEvent(new Event(FORM_CHANGE_EVENT));
      }
    };
    for (const node of nodes.keys()) dispatch(ownerForm(node));
    for (const form of removedForms) dispatch(form);
    removedForms.clear();
    return seen;
  }
  function changed(
    before: readonly Value[],
    previous: readonly Value[],
    next: readonly Value[],
  ) {
    if (sameValues(previous, next)) return;
    resettingForms.clear();
    if (committed === before) {
      notified = next;
      notifiedForms = notify();
    }
  }
  function commit(values: readonly Value[]) {
    if (!sameValues(committed, values)) {
      committed = values;
      notify(
        resettingForms.size
          ? resettingForms
          : notified !== undefined && sameValues(notified, values)
            ? notifiedForms
            : undefined,
      );
    }
    notified = undefined;
    notifiedForms = undefined;
    resettingForms.clear();
    removedForms.clear();
    for (const [node, entry] of nodes) entry.form = ownerForm(node);
  }
  return {
    bind,
    changed,
    commit,
    committed: () => committed,
    flush: reset.flush,
  };
}

export interface MultipleSelection<Value> {
  multiple: true;
  value?: readonly Value[];
  defaultValue?: readonly Value[];
  onValueChange?: (
    values: readonly Value[],
    details: ChangeDetails,
    signal: AbortSignal,
  ) => void;
}

interface SingleSelection<Value> {
  multiple?: false;
  value?: Value | null;
  defaultValue?: Value | null;
  onValueChange?: (
    value: Value | null,
    details: ChangeDetails,
    signal: AbortSignal,
  ) => void;
}

export function sameValues(
  left: readonly unknown[],
  right: readonly unknown[],
) {
  return (
    left.length === right.length &&
    left.every((value, index) => sameValue(value, right[index]))
  );
}

export function choose<Value>(
  current: readonly Value[],
  item: Value,
  multiple: boolean,
) {
  if (!multiple) return [item];
  return current.includes(item)
    ? current.filter((value) => !sameValue(value, item))
    : [...current, item];
}

function single<Value>(item: Value | null | undefined): readonly Value[] {
  return item == null ? [] : [item];
}

// Keep the single-value snapshot stable across unrelated controlled renders.
export function usePopupSelection<Value>(
  options: SingleSelection<Value> | MultipleSelection<Value>,
  reconcile: () => void,
): ReturnType<typeof useControllableValue<readonly Value[]>> {
  const value = useMemo(
    () =>
      options.multiple
        ? options.value
        : options.value === undefined
          ? undefined
          : single(options.value),
    [options.multiple, options.value],
  );
  return useControllableValue<readonly Value[]>({
    value,
    defaultValue: options.multiple
      ? (options.defaultValue ?? [])
      : single(options.defaultValue),
    equal: sameValues,
    onChange: (next, details, signal) => {
      if (options.multiple) options.onValueChange?.(next, details, signal);
      else options.onValueChange?.(next[0] ?? null, details, signal);
    },
    reconcile,
  });
}
