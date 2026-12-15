import { useMemo } from "@bgub/fig";
import { flushSync } from "@bgub/fig-dom";
import type { ChangeDetails } from "./changes.ts";
import { useControllableValue } from "./controllable-value.ts";
import { createFormReset, ownerForm } from "./form-reset.ts";
import { FORM_CHANGE_EVENT } from "./form-change.ts";
import { onAbort, sameValue } from "./parts.ts";

export function createSelectionForm<Value>(
  initial: readonly Value[],
  onReset: () => void,
  getDefaults: () => readonly Value[] | undefined,
) {
  let committed = initial;
  let editToken = 0;
  let notified: readonly Value[] | undefined;
  let notifiedForms: Set<HTMLFormElement> | undefined;
  const resettingForms = new Set<HTMLFormElement>();
  const removedForms = new Set<HTMLFormElement>();
  const defaultOwners = new Map<Value, HTMLFormElement>();
  const reset = createFormReset(
    (form) => {
      resettingForms.add(form);
      removedForms.delete(form);
      onReset();
    },
    () => {
      const token = editToken;
      return () => editToken === token;
    },
    () => {
      const out: HTMLFormElement[] = [];
      if (getDefaults()) {
        for (const [item, form] of defaultOwners) {
          if (!form.isConnected) defaultOwners.delete(item);
          else if (!committed.includes(item)) out.push(form);
        }
      }
      return out;
    },
  );
  const nodes = new Map<HTMLElement, [AbortSignal, HTMLFormElement | null]>();
  function bind(
    node: HTMLElement,
    signal: AbortSignal,
    hasItem?: boolean,
    item?: Value,
  ) {
    reset.bind(node, signal);
    const form = ownerForm(node);
    if (hasItem !== undefined) {
      const defaults = getDefaults();
      const target = hasItem ? (item as Value) : defaults?.[0];
      if (defaults?.includes(target as Value))
        if (form) defaultOwners.set(target as Value, form);
        else defaultOwners.delete(target as Value);
    }
    const existing = nodes.get(node);
    if (existing?.[0] === signal) {
      if (existing[1] && existing[1] !== form) removedForms.add(existing[1]);
      existing[1] = form;
      return;
    }
    const entry: [AbortSignal, HTMLFormElement | null] = [signal, form];
    nodes.set(node, entry);
    onAbort(signal, () => {
      if (nodes.get(node) !== entry) return;
      nodes.delete(node);
      const detachedForm = ownerForm(node) ?? entry[1];
      if (detachedForm) removedForms.add(detachedForm);
    });
  }
  function notify(skip?: ReadonlySet<HTMLFormElement>): Set<HTMLFormElement> {
    const seen = new Set<HTMLFormElement>(removedForms);
    removedForms.clear();
    for (const [node] of nodes) {
      const form = ownerForm(node);
      if (form) seen.add(form);
    }
    for (const form of seen) {
      if (skip?.has(form)) seen.delete(form);
      else form.dispatchEvent(new Event(FORM_CHANGE_EVENT));
    }
    return seen;
  }
  function run(
    previous: readonly Value[],
    next: readonly Value[],
    apply: () => boolean,
    sync = true,
  ) {
    const before = committed;
    if (!(sync ? flushSync(apply) : apply())) return false;
    editToken++;
    if (!sameValues(previous, next)) {
      resettingForms.clear();
      if (committed === before) {
        notified = next;
        notifiedForms = notify();
      }
    }
    return true;
  }
  function commit(values: readonly Value[]) {
    if (!sameValues(committed, values)) {
      committed = values;
      notify(
        resettingForms.size
          ? resettingForms
          : notified && sameValues(notified, values)
            ? notifiedForms
            : undefined,
      );
    }
    notified = notifiedForms = undefined;
    resettingForms.clear();
    removedForms.clear();
    for (const [node, entry] of nodes) entry[1] = ownerForm(node);
  }
  return {
    bind,
    run,
    commit,
    edited: () => {
      editToken++;
    },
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

export function exclude<Value>(current: readonly Value[], item: Value) {
  return current.filter((value) => !sameValue(value, item));
}

export function choose<Value>(
  current: readonly Value[],
  item: Value,
  multiple: boolean,
) {
  if (!multiple) return [item];
  return current.includes(item) ? exclude(current, item) : [...current, item];
}

function single<Value>(item: Value | null | undefined): readonly Value[] {
  return item == null ? [] : [item];
}

// Keep the single-value snapshot stable across unrelated controlled renders.
export function usePopupSelection<Value>(
  options: SingleSelection<Value> | MultipleSelection<Value>,
  reconcile: () => void,
): ReturnType<typeof useControllableValue<readonly Value[]>> {
  const { multiple, value: raw } = options;
  const value = useMemo(
    () =>
      multiple || raw === undefined
        ? (raw as readonly Value[] | undefined)
        : single(raw as Value | null),
    [multiple, raw],
  );
  return useControllableValue<readonly Value[]>({
    value,
    defaultValue: multiple
      ? (options.defaultValue ?? [])
      : single(options.defaultValue),
    equal: sameValues,
    onChange: (next, details, signal) =>
      (
        options.onValueChange as
          | ((
              value: unknown,
              details: ChangeDetails,
              signal: AbortSignal,
            ) => void)
          | undefined
      )?.(multiple ? next : (next[0] ?? null), details, signal),
    reconcile,
  });
}
