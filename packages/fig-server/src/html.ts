import type { Props } from "@bgub/fig";
import {
  explicitStyleName,
  hyphenateStyleName,
  isAssetHost,
  isPortal,
  sanitizeUrlAttribute,
  warnNumericStyle,
} from "@bgub/fig/internal";
import { escapeAttribute, escapeText } from "./escaping.ts";

export {
  escapeAttribute,
  escapeScriptJson,
  escapeScriptText,
  escapeText,
} from "./escaping.ts";

declare const __FIG_DEV__: boolean | undefined;
const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

interface HtmlSink {
  write(chunk: string): void;
}

const voidElements = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const attributeNamePattern = /[\s"'<>/=]/;
const tagNamePattern = /^[A-Za-z][A-Za-z0-9:._-]*$/;
const validationCacheLimit = 512;
const tags = new Map<string, Tag>();
const validAttributeNames = new Set<string>();
const styleNameCache = new Map<string, string>();

interface Tag {
  isAssetHost: boolean;
  isVoid: boolean;
  lowerCaseName: string;
}

/** What rendering has to know about a tag. Throws if its name is not valid. */
export function tagFor(type: string): Tag {
  let tag = tags.get(type);
  if (tag === undefined) {
    if (!tagNamePattern.test(type)) {
      throw new Error(`Invalid HTML tag name "${type}".`);
    }
    tag = {
      isAssetHost: isAssetHost(type),
      isVoid: voidElements.has(type),
      lowerCaseName: type.toLowerCase(),
    };
    if (tags.size < validationCacheLimit) tags.set(type, tag);
  }
  return tag;
}

export function writeText(value: string, sink: HtmlSink): void {
  sink.write(escapeText(value));
}

export function writeElementStart(
  type: string,
  props: Props,
  sink: HtmlSink,
  selectProps: Props | null = null,
): void {
  sink.write(`<${type}${serializeAttributes(type, props, selectProps)}>`);
}

export function writeElementEnd(type: string, sink: HtmlSink): void {
  sink.write(`</${type}>`);
}

export function hasRenderableChild(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(hasRenderableChild);
  if (isPortal(node)) return false;
  return node !== null && node !== undefined && typeof node !== "boolean";
}

export function formTextContent(type: string, props: Props): string | null {
  if (type !== "textarea") return null;

  const value = props.value !== undefined ? props.value : props.defaultValue;
  return formString(value);
}

export function unsafeHTMLContent(props: Props): string | null {
  const value = props.unsafeHTML;
  if (emptyValue(value)) return null;
  if (typeof value === "string") return value;
  throw new Error("The unsafeHTML prop must be a string during server render.");
}

function serializeAttributes(
  type: string,
  props: Props,
  selectProps: Props | null,
): string {
  let attributes = "";

  for (const name in props) {
    if (!Object.hasOwn(props, name)) continue;
    const value = props[name];
    if (emptyValue(value)) continue;
    if (reservedProp(name)) continue;
    if (name === "value" && props.defaultValue !== undefined) continue;
    if (name === "checked" && props.defaultChecked !== undefined) continue;

    if (name === "style") {
      const style = serializeStyle(value);
      if (style !== "") attributes += serializeAttribute("style", style);
      continue;
    }

    attributes += serializeProp(type, name, value);
  }

  if (
    type === "option" &&
    props.selected === undefined &&
    selectProps !== null &&
    optionSelected(optionValue(props), selectProps)
  ) {
    attributes += " selected";
  }

  return attributes;
}

function serializeProp(type: string, name: string, value: unknown): string {
  const isValueProp = name === "value" || name === "defaultValue";
  if ((type === "textarea" || type === "select") && isValueProp) {
    return "";
  }

  let attributeName = name;
  let attributeValue = value;

  if (isValueProp) {
    attributeName = "value";
    if (serializableAttributeValue(value)) attributeValue = String(value);
  } else if (name === "defaultChecked") {
    attributeName = "checked";
    attributeValue = value === true ? true : null;
  } else if (type === "option" && name === "selected") {
    attributeValue = value === true ? true : null;
  }

  if (emptyValue(attributeValue)) return "";

  validateAttributeName(attributeName);
  if (attributeValue === true) return ` ${attributeName}`;
  if (serializableAttributeValue(attributeValue)) {
    return serializeAttribute(attributeName, String(attributeValue));
  }

  throw new Error(`Cannot serialize prop "${name}" to HTML.`);
}

function optionSelected(value: string | null, selectProps: Props): boolean {
  if (value === null) return false;

  const selectValue =
    selectProps.value !== undefined
      ? selectProps.value
      : selectProps.defaultValue;
  if (emptyValue(selectValue)) return false;

  if (!Array.isArray(selectValue)) return String(selectValue) === value;
  for (const selectedValue of selectValue) {
    if (String(selectedValue) === value) return true;
  }
  return false;
}

function optionValue(props: Props): string | null {
  return props.value === undefined
    ? optionTextValue(props.children)
    : formString(props.value);
}

function optionTextValue(node: unknown): string | null {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    let text = "";
    for (const child of node) {
      const childText = optionTextValue(child);
      if (childText === null) return null;
      text += childText;
    }
    return text;
  }
  return null;
}

function formString(value: unknown): string | null {
  if (emptyValue(value)) return null;
  if (serializableAttributeValue(value)) return String(value);
  return null;
}

function serializableAttributeValue(value: unknown): boolean {
  return (
    value === true ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint"
  );
}

function emptyValue(value: unknown): boolean {
  return value === null || value === undefined || value === false;
}

function serializeAttribute(name: string, value: string): string {
  return ` ${name}="${escapeAttribute(sanitizeUrlAttribute(name, value))}"`;
}

function serializeStyle(value: unknown): string {
  if (emptyValue(value)) return "";
  if (typeof value !== "object") {
    throw new Error("The style prop must be an object during server render.");
  }

  const styles = value as Record<string, unknown>;
  let serialized = "";
  for (const name in styles) {
    if (!Object.hasOwn(styles, name)) continue;
    const item = styles[name];
    if (emptyValue(item)) continue;
    if (typeof item === "number" || typeof item === "bigint") {
      if (__DEV__) warnNumericStyle(name, item);
      continue;
    }
    if (typeof item !== "string") {
      throw new Error(`Cannot serialize style property "${name}" to HTML.`);
    }

    if (serialized !== "") serialized += ";";
    serialized += `${styleName(name)}:${item}`;
  }

  return serialized;
}

function isEventProp(name: string): boolean {
  if (name.length < 3) return false;
  if (name.charCodeAt(0) !== 111 || name.charCodeAt(1) !== 110) return false;
  const third = name.charCodeAt(2);
  return third >= 65 && third <= 90;
}

function reservedProp(name: string): boolean {
  return (
    name === "children" ||
    name === "key" ||
    name === "mix" ||
    name === "bind" ||
    name === "suppressHydrationWarning" ||
    name === "unsafeHTML" ||
    isEventProp(name)
  );
}

function styleName(name: string): string {
  if (name.charCodeAt(0) === 45 && name.charCodeAt(1) === 45) return name;
  const cached = styleNameCache.get(name);
  if (cached !== undefined) return cached;
  const converted = explicitStyleName(name) ?? hyphenateStyleName(name);
  if (styleNameCache.size < validationCacheLimit) {
    styleNameCache.set(name, converted);
  }
  return converted;
}

function validateAttributeName(name: string): void {
  if (validAttributeNames.has(name)) return;
  if (attributeNamePattern.test(name)) {
    throw new Error(`Invalid HTML attribute name "${name}".`);
  }
  if (validAttributeNames.size < validationCacheLimit) {
    validAttributeNames.add(name);
  }
}
