import type { Props } from "@bgub/fig";
import type {
  NativeEventDescriptor,
  RestoreDescriptor,
} from "./event-descriptor.ts";
import { setAttribute } from "./props.ts";
import { elementName, isElementNode, isEmptyPropValue } from "./tree.ts";

export interface HostUpdateOptions {
  hydrating?: boolean;
  // The instance's first render: the only time defaultValue/defaultChecked
  // may live-write the element's value/checked state.
  initial?: boolean;
}

interface SelectState {
  applyDefaultToInsertedOptions: boolean;
  controlled: boolean;
  selectedValues: string | ReadonlySet<string>;
}

const selectStates = new WeakMap<Element, SelectState>();
// Most pages have none, so inserting elements doesn't look for their options.
let usesSelectState = false;

const controlledInputs = new WeakMap<Element, Props>();

const restoreInput: RestoreDescriptor = {
  slot: "fig:restore",
  capture: false,
  passive: false,
  type: "input",
  restore(control) {
    const props = controlledInputs.get(control);
    if (props)
      updateFormControl(
        control,
        control.localName,
        "value",
        props.value,
        props,
        {},
      );
  },
};

// A toggle fires click, input, then change. Wait for change so handlers
// for all three can read the browser's checked state.
const restoreChecked: RestoreDescriptor = {
  slot: "fig:restore",
  capture: false,
  passive: false,
  type: "change",
  restore(element) {
    const input = element as HTMLInputElement;
    restoreCheck(input);
    if (input.type !== "radio" || !input.name) return;
    const tree = input.getRootNode() as ParentNode;
    for (const peer of tree.querySelectorAll<HTMLInputElement>(
      "input[type=radio]",
    )) {
      if (
        peer !== input &&
        peer.name === input.name &&
        peer.form === input.form
      )
        restoreCheck(peer);
    }
  },
};

const restoreSelect: RestoreDescriptor = {
  slot: "fig:restore",
  capture: false,
  passive: false,
  type: "change",
  restore(select) {
    const state = selectStates.get(select);
    if (state?.controlled) applySelectValue(select, state.selectedValues);
  },
};

function restoreCheck(input: HTMLInputElement): void {
  const checked = controlledInputs.get(input)?.checked;
  if (checked !== undefined && input.checked !== checked)
    input.checked = checked === true;
}

export function controlEvents(
  element: Element,
  tag: string,
  props: Props,
  events: readonly NativeEventDescriptor[],
): readonly (NativeEventDescriptor | RestoreDescriptor)[] {
  if (tag === "select") {
    return isEmptyPropValue(props.value) ? events : [restoreSelect, ...events];
  }
  const { type } = element as HTMLInputElement;
  const toggle = type === "checkbox" || type === "radio";
  const controlled = toggle
    ? props.checked !== undefined
    : !isEmptyPropValue(props.value);
  if (controlled) controlledInputs.set(element, props);
  else controlledInputs.delete(element);
  if (!controlled && (type !== "radio" || !props.name)) return events;
  return [toggle ? restoreChecked : restoreInput, ...events];
}

export function isFormProp(name: string): boolean {
  return isValueProp(name) || name === "checked" || name === "defaultChecked";
}

export function updateFormControl(
  element: Element,
  type: string,
  name: string,
  value: unknown,
  props: Props,
  options: HostUpdateOptions,
): void {
  if (type === "select" && isValueProp(name)) return;
  if (type === "option" && name === "value") {
    setAttribute(element, "value", value);
    return;
  }

  // Defaults live-write only on the instance's first client render. A
  // default that appears later must not clobber user-edited state.
  const initial = options.initial === true && options.hydrating !== true;
  const target = element as Element & {
    checked: boolean;
    defaultChecked: boolean;
    defaultValue: string;
    value: string;
  };

  if (name === "value") {
    if (!isEmptyPropValue(value)) {
      const next = String(value);
      if ("value" in target) {
        if (target.value !== next) target.value = next;
      } else {
        setAttribute(element, "value", next, options.hydrating);
      }
    }
  } else if (name === "defaultValue") {
    const attributeValue = isEmptyPropValue(value) ? null : String(value);
    const next = attributeValue ?? "";
    if ("defaultValue" in target) target.defaultValue = next;
    if (type === "textarea") element.textContent = next;
    else setAttribute(element, "value", attributeValue);
    if (
      initial &&
      props.value === undefined &&
      "value" in target &&
      target.value !== next
    ) {
      target.value = next;
    }
  } else if (name === "checked" || name === "defaultChecked") {
    if (name === "checked" && value === undefined) return;
    const checked = value === true;
    if (name === "defaultChecked") {
      if ("defaultChecked" in target) target.defaultChecked = checked;
      setAttribute(element, "checked", checked);
      if (!initial || props.checked !== undefined) return;
    }
    if ("checked" in target) target.checked = checked;
    else setAttribute(element, "checked", checked);
  }
}

export function updateSelect(
  element: Element,
  type: string,
  props: Props,
  options: HostUpdateOptions,
): void {
  if (type !== "select") return;

  const controlled = props.value !== undefined;
  const value = controlled ? props.value : props.defaultValue;
  if (isEmptyPropValue(value)) {
    selectStates.delete(element);
    return;
  }

  // Hydration trusts an uncontrolled selection that the user may already
  // have changed. Controlled selects always reassert their value.
  const hydratingDefault = !controlled && options.hydrating === true;
  const state: SelectState = {
    applyDefaultToInsertedOptions:
      !hydratingDefault && !controlled && options.initial === true,
    controlled,
    selectedValues: Array.isArray(value)
      ? new Set(value.map(String))
      : String(value),
  };
  selectStates.set(element, state);
  usesSelectState = true;

  if (!hydratingDefault && (controlled || options.initial === true)) {
    applySelectValue(element, state.selectedValues);
  }
}

/** Only options and their groups can change a selection. */
export function updateInsertedOption(node: Node, applyDefault = false): void {
  if (!usesSelectState || !isElementNode(node)) return;
  const name = elementName(node);
  if (name === "option" || name === "optgroup")
    updateParentSelect(node, applyDefault);
}

export function updateParentSelect(
  element: Element,
  applyDefault = false,
): void {
  const select = closestParentSelect(element);
  const state = select === null ? undefined : selectStates.get(select);
  if (
    state === undefined ||
    (!state.controlled &&
      (!applyDefault || !state.applyDefaultToInsertedOptions))
  ) {
    return;
  }

  applySelectValue(element, state.selectedValues);
}

export function isFormControl(type: string): boolean {
  return type === "input" || type === "textarea" || type === "select";
}

export function shouldRestoreControlledFormState(
  type: string,
  props: Props,
): boolean {
  return (
    isFormControl(type) &&
    (props.value !== undefined || props.checked !== undefined)
  );
}

export function hydratedFormAttributeName(
  type: string,
  name: string,
): string | null | undefined {
  if (!isFormProp(name)) return undefined;
  if ((type === "textarea" || type === "select") && isValueProp(name)) {
    return null;
  }
  if (name === "defaultValue") return "value";
  if (name === "defaultChecked") return "checked";
  return name;
}

export function optionMatchesInheritedSelectValue(option: Element): boolean {
  const select = closestParentSelect(option);
  const state = select === null ? undefined : selectStates.get(select);
  return (
    state !== undefined && optionMatchesValue(option, state.selectedValues)
  );
}

function applySelectValue(
  element: Element,
  values: string | ReadonlySet<string>,
): void {
  if (elementName(element) === "option") {
    (element as Element & { selected: boolean }).selected = optionMatchesValue(
      element,
      values,
    );
    return;
  }

  for (
    let child = element.firstChild;
    child !== null;
    child = child.nextSibling
  ) {
    if (isElementNode(child)) applySelectValue(child, values);
  }
}

function optionMatchesValue(
  option: Element,
  values: string | ReadonlySet<string>,
): boolean {
  const value =
    option.getAttribute("value") ??
    (option.textContent ?? "").replace(/\s+/g, " ").trim();
  return typeof values === "string" ? value === values : values.has(value);
}

function closestParentSelect(element: Element): Element | null {
  for (let parent = element.parentNode; parent; parent = parent.parentNode) {
    if (isElementNode(parent) && elementName(parent) === "select") {
      return parent;
    }
  }
  return null;
}

function isValueProp(name: string): boolean {
  return name === "value" || name === "defaultValue";
}
