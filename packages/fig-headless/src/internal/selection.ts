import { useMemo } from "@bgub/fig";
import type { ChangeDetails } from "./changes.ts";
import { useControllableValue } from "./controllable-value.ts";
import { sameValue } from "./parts.ts";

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
