import { isEmptyPropValue } from "./tree.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

type StyleTarget = Record<string, unknown> & {
  readonly length: number;
  item: (index: number) => string;
  removeProperty: (name: string) => void;
  setProperty: (name: string, value: string) => void;
};

const warnedStyles = new Set<string>();
const emptyStyle: Record<string, unknown> = {};

export function updateStyle(
  element: Element,
  previous: unknown,
  next: unknown,
): void {
  if (__DEV__ && typeof next === "string" && next !== "") {
    warnStyle(
      "string",
      "The style prop must be an object of properties; string styles are ignored.",
    );
  }

  const style = (element as Element & { style?: StyleTarget }).style;
  if (style === undefined) return;

  const previousStyle = styleProps(previous);
  const nextStyle = styleProps(next);

  for (const name of Object.keys(previousStyle)) {
    if (!(name in nextStyle)) writeStyle(style, name, "", true);
  }

  for (const [name, value] of Object.entries(nextStyle)) {
    if (isEmptyPropValue(value)) {
      writeStyle(style, name, "", true);
    } else if (typeof value === "number" || typeof value === "bigint") {
      if (__DEV__) {
        warnStyle(
          `${name}:${typeof value}`,
          `The style property "${name}" received a ${typeof value} ` +
            `(${String(value)}); Fig style values must be strings, so this ` +
            "style is ignored.",
        );
      }
    } else {
      writeStyle(style, name, value, false);
    }
  }
}

// CSSOM canonicalizes name casing and shorthand expansion, so hydration
// compares server and client style names only after both pass through it.
export function extraHydratedStyleNames(
  serverStyles: readonly string[],
  next: unknown,
): string[] {
  if (serverStyles.length === 0) return [];

  const scratch = document.createElement("div");
  updateStyle(scratch, {}, next);
  const expected = new Set(hydratedStyleNames(scratch));

  return serverStyles
    .filter((name) => !expected.has(name))
    .map((name) => `style.${name}`);
}

export function hydratedStyleNames(element: Element): string[] {
  const style = (element as Element & { style?: StyleTarget }).style;
  if (style === undefined) return [];

  const names: string[] = [];
  for (let index = 0; index < style.length; index += 1) {
    const name = style.item(index);
    if (name !== "") names.push(name);
  }
  return names;
}

function styleProps(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : emptyStyle;
}

function writeStyle(
  style: StyleTarget,
  name: string,
  value: unknown,
  clear: boolean,
): void {
  if (name.startsWith("--")) {
    if (clear) style.removeProperty(name);
    else style.setProperty(name, String(value));
  } else {
    style[name] = clear ? "" : value;
  }
}

function warnStyle(key: string, message: string): void {
  if (warnedStyles.has(key)) return;
  warnedStyles.add(key);
  console.error(message);
}
