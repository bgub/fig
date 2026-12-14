import { useMemo } from "@bgub/fig";
import type { ChangeDetails } from "./changes.ts";
import { useControllableValue } from "./controllable-value.ts";
import { createFormReset } from "./form-reset.ts";
import { FORM_CHANGE_EVENT } from "./form-change.ts";
import { sameValue } from "./parts.ts";

export function createSelectionForm(onReset: () => void) {
  const reset = createFormReset(onReset);
  const nodes = new Map<HTMLElement, AbortSignal>();
  function bind(node: HTMLElement, signal: AbortSignal) {
    reset.bind(node, signal);
    if (nodes.get(node) === signal) return;
    nodes.set(node, signal);
    signal.addEventListener(
      "abort",
      () => {
        if (nodes.get(node) === signal) nodes.delete(node);
      },
      { once: true },
    );
  }
  function notify() {
    const seen = new Set<HTMLFormElement>();
    for (const node of nodes.keys()) {
      const form =
        "form" in node ? (node as HTMLInputElement).form : node.closest("form");
      if (form !== null && !seen.has(form)) {
        seen.add(form);
        form.dispatchEvent(new Event(FORM_CHANGE_EVENT));
      }
    }
  }
  return { bind, notify };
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
