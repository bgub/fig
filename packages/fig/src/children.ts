import {
  type AwaitedFigNode,
  type FigElement,
  FigElementSymbol,
  type FigNode,
  type FigPortal,
  FigPortalSymbol,
  isPortal,
  isValidElement,
} from "./element.ts";
import { isThenable } from "./thenables.ts";

// What normalization leaves behind: arrays are flattened, null/undefined/
// booleans are dropped, and numbers are stringified into (merged) text.
/** Describes normalized child. */
export type NormalizedChild =
  | FigElement<any>
  | FigPortal<any>
  | PromiseLike<AwaitedFigNode>
  | string;

/**
 * Where an unkeyed child sat before normalization: its index in the
 * children array, counting empty holes, or a dotted path for a child of a
 * nested array. Reconciliation matches unkeyed children by slot, so a
 * conditional sibling that renders nothing keeps the rest in place.
 */
export type ChildSlot = number | string;

// Child normalization shared by the reconciler and the server renderer.
// Adjacent text merging here MUST match on both sides: the server emits
// merged text nodes into HTML, and hydration matches them against the
// client's fiber children — divergence is a hydration mismatch.
//
// When `slots` is passed, it receives each normalized child's slot, unless
// the children were already normalized; then it stays empty and each
// child's slot is its index.
/** Collect children. */
export function collectChildren(
  node: FigNode,
  slots?: ChildSlot[],
): NormalizedChild[] {
  if (Array.isArray(node)) return collectArrayChildren(node, slots);

  // A lone child's slot is 0, its index.
  const children: NormalizedChild[] = [];
  collectChild(node, children, undefined, null, 0);
  return children;
}

function collectArrayChildren(
  children: FigNode[],
  slots: ChildSlot[] | undefined,
): NormalizedChild[] {
  let previousWasText = false;
  let index = 0;
  for (; index < children.length; index += 1) {
    const child = children[index];
    if (typeof child === "object" && child !== null) {
      const brand = "$$typeof" in child ? child.$$typeof : undefined;
      if (brand === FigElementSymbol || brand === FigPortalSymbol) {
        previousWasText = false;
        continue;
      }
      if (Array.isArray(child)) break;
    } else if (typeof child === "string") {
      if (child !== "" && !previousWasText) {
        previousWasText = true;
        continue;
      }
      break;
    } else if (
      child == null ||
      typeof child === "boolean" ||
      typeof child === "number"
    ) {
      break;
    }
    if (isThenable(child)) {
      previousWasText = false;
      continue;
    }
    throw invalidChildError(child);
  }
  if (index === children.length) return children as NormalizedChild[];

  const normalized = children.slice(0, index) as NormalizedChild[];
  if (slots !== undefined) {
    for (let slot = 0; slot < index; slot += 1) slots.push(slot);
  }
  for (; index < children.length; index += 1) {
    collectChild(children[index], normalized, slots, null, index);
  }
  return normalized;
}

// A child's slot is `index` within the array at `path` (null at the top
// level). Paths are only built for unkeyed children of nested arrays, so
// keyed lists pay nothing for them.
function collectChild(
  node: FigNode,
  children: NormalizedChild[],
  slots: ChildSlot[] | undefined,
  path: string | null,
  index: number,
): void {
  if (Array.isArray(node)) {
    const nested =
      slots === undefined
        ? null
        : path === null
          ? String(index)
          : `${path}.${index}`;
    for (let child = 0; child < node.length; child += 1) {
      collectChild(node[child], children, slots, nested, child);
    }
    return;
  }

  if (node === null || node === undefined || typeof node === "boolean") return;

  if (typeof node === "string" || typeof node === "number") {
    appendTextChild(children, String(node), slots, path, index);
    return;
  }

  if (isValidElement(node) || isPortal(node)) {
    children.push(node);
    // A keyed child is matched by key; its slot is never read.
    slots?.push(node.key === null ? slotPath(path, index) : index);
    return;
  }

  if (isThenable(node)) {
    children.push(node);
    slots?.push(slotPath(path, index));
    return;
  }

  throw invalidChildError(node);
}

function slotPath(path: string | null, index: number): ChildSlot {
  return path === null ? index : `${path}.${index}`;
}

function appendTextChild(
  children: NormalizedChild[],
  text: string,
  slots: ChildSlot[] | undefined,
  path: string | null,
  index: number,
): void {
  if (text === "") return;

  const previous = children.at(-1);

  if (typeof previous === "string") {
    children[children.length - 1] = `${previous}${text}`;
  } else {
    children.push(text);
    slots?.push(slotPath(path, index));
  }
}

/** Invalid child error. */
export function invalidChildError(value: unknown): Error {
  return new Error(
    `Invalid Fig child: ${describeInvalidChild(value)}. Render a string, number, element, promise, array, boolean, null, or undefined.`,
  );
}

/** Describes invalid child. */
export function describeInvalidChild(value: unknown): string {
  if (typeof value !== "object" || value === null) return typeof value;

  const keys = Object.keys(value);
  return keys.length === 0 ? "object" : `object with keys ${keys.join(", ")}`;
}
