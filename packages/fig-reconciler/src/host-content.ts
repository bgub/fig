import { type FigNode, isValidElement, type Props } from "@bgub/fig";
import { invalidChildError, isPortal, isThenable } from "@bgub/fig/internal";

export function hostTextContent(children: unknown): string | null {
  if (typeof children === "string") return children;
  return hostTextContentPart(children as FigNode) ?? null;
}

export function hostChildren(props: Props): FigNode {
  if (!hasUnsafeHTML(props)) return props.children as FigNode;
  if (hasRenderableChild(props.children as FigNode)) {
    throw new Error("Host elements cannot have both unsafeHTML and children.");
  }
  return null;
}

export function hasUnsafeHTML(props: Props): boolean {
  const v = props.unsafeHTML;
  return v !== undefined && v !== null && v !== false;
}

function hasRenderableChild(node: FigNode): boolean {
  if (Array.isArray(node)) return node.some(hasRenderableChild);
  return !emptyChild(node);
}

function emptyChild(value: unknown): boolean {
  return value === null || value === undefined || typeof value === "boolean";
}

// Empty children (undefined) disappear within arrays. A non-text child
// (null) rules out text-content mode for the whole host, even when nested.
function hostTextContentPart(node: FigNode): string | null | undefined {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (emptyChild(node)) return undefined;

  if (Array.isArray(node)) {
    let text: string | undefined;
    for (let i = 0; i < node.length; i += 1) {
      const part = hostTextContentPart(node[i]);
      if (part === null) return null;
      if (part !== undefined) text = (text ?? "") + part;
    }
    return text;
  }

  if (isValidElement(node) || isPortal(node) || isThenable(node)) return null;
  throw invalidChildError(node);
}
