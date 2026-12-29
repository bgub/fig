import type { AssetResourceOwner } from "@bgub/fig-reconciler";
import type { Props } from "@bgub/fig";
import {
  lowerCaseName,
  sanitizeUrlAttribute,
  VIEW_TRANSITION_CLASS_ATTRIBUTE,
  VIEW_TRANSITION_NAME_ATTRIBUTE,
} from "@bgub/fig/internal";
import { updateBind } from "./bind.ts";
import { eventDescriptorsFromProps } from "./event-descriptor.ts";
import { updateEvents } from "./events.ts";
import {
  controlEvents,
  type HostUpdateOptions,
  hydratedFormAttributeName,
  isFormControl,
  isFormProp,
  optionMatchesInheritedSelectValue,
  updateFormControl,
  updateParentSelect,
  updateSelect,
} from "./form-controls.ts";
import {
  extraHydratedStyleNames,
  hydratedStyleNames,
  updateStyle,
} from "./styles.ts";
import { elementName, isEmptyPropValue, isHtmlElement } from "./tree.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

const xlinkNamespace = "http://www.w3.org/1999/xlink";

type UpdateOptions = HostUpdateOptions & {
  assetOwner?: AssetResourceOwner;
  // Null for an element that isn't inserted yet, which saves looking for it.
  root?: null;
};

export const noProps: Props = {};
const noOptions: UpdateOptions = {};
const hydratingUpdate: UpdateOptions = { hydrating: true };
const inputFormProps = ["defaultValue", "defaultChecked", "value", "checked"];

function isOrderedInputProp(name: string, regroup: boolean): boolean {
  return name === "type" || isFormProp(name) || (regroup && name === "name");
}

/**
 * Sets the props of an element that had none, which is faster than an update.
 * Returns whether the element can need attaching once it is inserted.
 */
export function setInitialProps(
  element: Element,
  hostType: string,
  props: Props,
  options: UpdateOptions,
): boolean {
  const type = lowerCaseName(hostType);
  const formControl = isFormControl(type);
  if (formControl || type === "option" || type === "optgroup") {
    updateElement(element, noProps, props, options, type);
    return formControl || Boolean(props.mix) || !isEmptyPropValue(props.bind);
  }
  const { bind, mix } = props;
  const mixed = Boolean(mix);
  if (mixed)
    updateEvents(element, eventDescriptorsFromProps(props), options.root);
  for (const name in props) {
    if (Object.hasOwn(props, name))
      applyProp(element, type, name, undefined, props[name], props, options);
  }
  // Last, as in updateElement.
  if (bind !== undefined) updateBind(element, bind, options.assetOwner);
  return mixed || !isEmptyPropValue(bind);
}

export function updateElement(
  element: Element,
  previousProps: Props,
  nextProps: Props,
  options: UpdateOptions = noOptions,
  // The renderer knows it, and reading it from the element is slow.
  hostType: string = element.localName,
): void {
  const type = lowerCaseName(hostType);
  const formControl = isFormControl(type) && isHtmlElement(element);
  const input = formControl && type === "input";
  if (!formControl && ("mix" in previousProps || "mix" in nextProps)) {
    updateEvents(element, eventDescriptorsFromProps(nextProps), options.root);
  }

  // Joining a radio group while still checked clears the selected peer.
  // Keep the radio unnamed until its form owner and checked state are final.
  const regroup =
    input &&
    (previousProps.name != null || nextProps.name != null) &&
    (previousProps.name !== nextProps.name ||
      previousProps.form !== nextProps.form ||
      previousProps.type !== nextProps.type) &&
    typeof nextProps.type === "string" &&
    nextProps.type.toLowerCase() === "radio";
  if (regroup && !options.initial) element.removeAttribute("name");

  // Browsers sanitize input values against the current type and constraints.
  // Set type first, then finish all attribute changes before writing form state.
  if (input && previousProps.type !== nextProps.type) {
    setAttribute(element, "type", nextProps.type);
  }

  for (const name in previousProps) {
    if (input && isOrderedInputProp(name, regroup)) continue;
    if (!Object.hasOwn(previousProps, name)) continue;
    const previous = previousProps[name];
    const next = ownProp(nextProps, name);
    applyProp(element, type, name, previous, next, nextProps, options);
  }

  for (const name in nextProps) {
    if (input && isOrderedInputProp(name, regroup)) continue;
    if (!Object.hasOwn(nextProps, name) || Object.hasOwn(previousProps, name)) {
      continue;
    }
    const next = nextProps[name];
    applyProp(element, type, name, undefined, next, nextProps, options);
  }

  if (input) {
    for (const name of inputFormProps) {
      if (
        Object.hasOwn(nextProps, name) ||
        Object.hasOwn(previousProps, name)
      ) {
        const next = ownProp(nextProps, name);
        applyProp(element, type, name, undefined, next, nextProps, options);
      }
    }
  }

  if (regroup && nextProps.name != null)
    setAttribute(element, "name", nextProps.name);

  updateSelect(element, type, nextProps, options);
  // Choose the restoration event after applying the control's native type and state.
  if (formControl) {
    updateEvents(
      element,
      controlEvents(
        element,
        type,
        nextProps,
        eventDescriptorsFromProps(nextProps),
      ),
      options.root,
    );
  }
  // Only option updates (value/text) can change which option a parent
  // select's stored value matches; skip the ancestor walk for everything
  // else.
  if (type === "option" || type === "optgroup") updateParentSelect(element);

  // Bindings read host configuration such as form ownership. Publish it only
  // after all props are applied, regardless of their authored/mixin order.
  if (previousProps.bind !== nextProps.bind)
    updateBind(element, nextProps.bind, options.assetOwner);
}

function applyProp(
  element: Element,
  type: string,
  name: string,
  previous: unknown,
  next: unknown,
  nextProps: Props,
  options: UpdateOptions,
): void {
  if (name === "children" || name === "mix" || name === "bind") return;

  if (isFormProp(name)) {
    if (
      __DEV__ &&
      (name === "checked" || name === "defaultChecked") &&
      next !== undefined &&
      typeof next !== "boolean" &&
      next !== null
    ) {
      warnDroppedProp(
        `${name}:${typeof next}`,
        // The value is useful in a development diagnostic; intentional JS
        // coercion also handles symbols and custom toString implementations.
        // oxlint-disable-next-line typescript/no-base-to-string
        `The "${name}" prop received a ${typeof next} (${String(next)}); ` +
          "Fig treats only `true` as checked, so this renders unchecked.",
      );
    }
    updateFormControl(element, type, name, next, nextProps, options);
    return;
  }

  if (__DEV__ && event(name))
    warnDroppedProp(name, eventPropWarning(name, type, nextProps));
  if (previous === next || reserved(name)) return;
  if (name === "unsafeHTML") {
    if (options.hydrating === true) unsafeHTMLValue(next);
    else setUnsafeHTML(element, next);
  } else if (name === "style") updateStyle(element, previous, next);
  else
    setAttribute(
      element,
      hostAttributeName(name, element),
      next,
      options.hydrating,
    );
}

function ownProp(props: Props, name: string): unknown {
  return Object.hasOwn(props, name) ? props[name] : undefined;
}

// Dev-only, deduped by key: silently dropping a prop the author clearly
// intended (onClick, checked={1}) is the worst failure mode —
// nothing renders wrong, the behavior just never happens.
const warnedDroppedProps = new Set<string>();

function warnDroppedProp(key: string, message: string): void {
  if (warnedDroppedProps.has(key)) return;
  warnedDroppedProps.add(key);
  console.error(message);
}

function eventPropWarning(name: string, type: string, props: Props): string {
  // A trailing "Capture" is React's capture-phase suffix, except when it is
  // part of the event name itself (onGotPointerCapture/onLostPointerCapture
  // are bubble-phase props for gotpointercapture/lostpointercapture) or is
  // the entire name (an "onCapture" prop would leave an empty event name).
  const capture =
    name.endsWith("Capture") &&
    name.length > "onCapture".length &&
    name !== "onGotPointerCapture" &&
    name !== "onLostPointerCapture";
  const rawName = name.slice(2, capture ? -"Capture".length : undefined);
  const options = capture ? ", { capture: true }" : "";
  const suggest = (eventName: string) =>
    `Fig has no "${name}" event props; use ` +
    `mix={on("${eventName}", handler${options})} instead.`;

  if (rawName === "DoubleClick") return suggest("dblclick");
  if (rawName === "Change" && reactChangeUsesInputEvent(type, props)) {
    return (
      suggest("input") +
      ` (React's onChange on text-editing controls fires per change like the` +
      ` native "input" event; on("change") fires only on commit.)`
    );
  }
  return suggest(rawName.toLowerCase());
}

// React backs onChange on text-editing controls with the native "input"
// event; only checkbox/radio/file inputs (and selects) match the native
// "change" timing, so everything else steers to on("input").
function reactChangeUsesInputEvent(type: string, props: Props): boolean {
  if (type === "textarea") return true;
  if (type !== "input") return false;
  const inputType = typeof props.type === "string" ? props.type : "text";
  return (
    inputType !== "checkbox" && inputType !== "radio" && inputType !== "file"
  );
}

export function hydrateElement(
  element: Element,
  nextProps: Props,
  type: string = element.localName,
): void {
  // Snapshot before the update applies: updateElement writes the client
  // style prop into the same declaration and runs the bind callback (which
  // may set attributes), so a post-update enumeration could not tell
  // server-set names from client-set ones.
  if (__DEV__) {
    const hydratedStyles = hydratedStyleNames(element);
    const serverStyles = hydratedStyles.filter(
      (name) => !annotatedViewTransitionStyle(element, name),
    );
    const styleAttributeIsCaptureOnly =
      hydratedStyles.length > 0 && serverStyles.length === 0;
    const serverAttributes = attributeNames(element);

    setInitialProps(element, type, nextProps, hydratingUpdate);

    if (nextProps.suppressHydrationWarning !== true) {
      warnExtraHydratedAttributes(
        element,
        nextProps,
        serverStyles,
        serverAttributes,
        styleAttributeIsCaptureOnly,
      );
    }
    return;
  }

  setInitialProps(element, type, nextProps, hydratingUpdate);
}

// Server-only attributes and styles are preserved (extensions and internal
// markers make removal unsafe), so surface the divergence from a pure client
// render as a dev warning instead.
function warnExtraHydratedAttributes(
  element: Element,
  nextProps: Props,
  serverStyles: readonly string[],
  serverAttributes: readonly string[],
  ignoreStyleAttribute: boolean,
): void {
  if (serverAttributes.length === 0 && serverStyles.length === 0) return;

  const expectedAttributes = new Set<string>();
  const type = elementName(element);

  for (const name of Object.keys(nextProps)) {
    if (
      name === "bind" ||
      name === "mix" ||
      name === "unsafeHTML" ||
      reserved(name)
    ) {
      continue;
    }

    const attribute = hydratedAttributeName(element, type, name);
    if (attribute !== null) expectedAttributes.add(attribute);
  }

  // The server represents a parent select's value on its matching options.
  // That selected attribute has no option prop, but it is still part of the
  // client tree's expected server encoding.
  if (type === "option" && optionMatchesInheritedSelectValue(element)) {
    expectedAttributes.add("selected");
  }

  const extra: string[] = [];
  for (const name of serverAttributes) {
    const attribute = hostAttributeName(name, element);
    if (attribute.startsWith("data-fig-")) continue;
    if (ignoreStyleAttribute && attribute === "style") continue;
    if (!expectedAttributes.has(attribute)) extra.push(name);
  }

  extra.push(...extraHydratedStyleNames(serverStyles, nextProps.style));

  if (extra.length === 0) return;

  console.error(
    `Hydration preserved extra server attributes or styles on <${type}>: ` +
      `${extra.sort().join(", ")}. They were preserved, so this element now ` +
      "differs from a pure client render.",
  );
}

// Streaming reveals copy their data-fig-vt-* annotations into inline styles
// for the browser's capture. The runtime currently assigns the raw annotation,
// while client transitions use CSS.escape; accept either representation so
// hydration recognizes the same renderer-owned declaration on both paths.
function annotatedViewTransitionStyle(element: Element, name: string): boolean {
  // hydrateElement calls this only for names returned by hydratedStyleNames,
  // which means the element exposed a style target.
  const style = (element as HTMLElement).style;
  let attribute: string;
  let value: string;
  switch (name) {
    case "view-transition-name":
    case "viewTransitionName":
      attribute = VIEW_TRANSITION_NAME_ATTRIBUTE;
      value =
        style.viewTransitionName ||
        style.getPropertyValue?.("view-transition-name") ||
        "";
      break;
    case "view-transition-class":
    case "viewTransitionClass":
      attribute = VIEW_TRANSITION_CLASS_ATTRIBUTE;
      value =
        style.viewTransitionClass ||
        style.getPropertyValue?.("view-transition-class") ||
        "";
      break;
    default:
      return false;
  }

  const marker = element.getAttribute(attribute);
  if (marker === null) return false;

  const normalizedValue = value.trim();
  const normalizedMarker = marker.trim();
  const escapedMarker = globalThis.CSS?.escape?.(normalizedMarker);
  return (
    normalizedValue === normalizedMarker || normalizedValue === escapedMarker
  );
}

function hydratedAttributeName(
  element: Element,
  type: string,
  name: string,
): string | null {
  const formName = hydratedFormAttributeName(type, name);
  return formName === undefined ? hostAttributeName(name, element) : formName;
}

function attributeNames(element: Element): string[] {
  const attributes = element.attributes as
    | (NamedNodeMap & Iterable<Attr>)
    | Record<string, unknown>;

  if (typeof attributes.item === "function") {
    const names: string[] = [];
    for (
      let index = 0;
      index < (attributes as NamedNodeMap).length;
      index += 1
    ) {
      const attribute = (attributes as NamedNodeMap).item(index);
      if (attribute !== null) names.push(attribute.name);
    }
    return names;
  }

  return Object.keys(attributes);
}

function setUnsafeHTML(element: Element, value: unknown): void {
  const html = unsafeHTMLValue(value);
  element.innerHTML = html ?? "";
}

function unsafeHTMLValue(value: unknown): string | null {
  if (isEmptyPropValue(value)) return null;
  if (typeof value === "string") return value;
  throw new Error("The unsafeHTML prop must be a string.");
}

function hostAttributeName(name: string, element: Element): string {
  const lower = lowerCaseName(name);
  // Most names are in lower case already, and reading the namespace is slow.
  return name === lower || isHtmlElement(element) ? lower : name;
}

export function setAttribute(
  element: Element,
  attribute: string,
  value: unknown,
  hydrating?: boolean,
): void {
  const xlink = attribute === "xlink:href";
  if (isEmptyPropValue(value)) {
    if (xlink) element.removeAttributeNS(xlinkNamespace, "href");
    else element.removeAttribute(attribute);
  } else {
    const text = sanitizeUrlAttribute(attribute, String(value));
    // Writing even the same value reloads an iframe, object, embed or video.
    if (hydrating && element.getAttribute(attribute) === text) return;
    if (xlink) element.setAttributeNS(xlinkNamespace, attribute, text);
    else element.setAttribute(attribute, text);
  }
}

function reserved(name: string): boolean {
  return (
    name === "children" ||
    name === "key" ||
    name === "suppressHydrationWarning" ||
    event(name)
  );
}

function event(name: string): boolean {
  return name.startsWith("on") && /^on[A-Z]/.test(name);
}
