import { type FigNode, isValidElement, type Props } from "@bgub/fig";
import { invalidChildError, isPortal, isThenable } from "@bgub/fig/internal";

const EmptyHostTextContent = Symbol("fig.empty-host-text-content");
const NonTextHostContent = Symbol("fig.non-text-host-content");

type HostTextContent =
  | string
  | typeof EmptyHostTextContent
  | typeof NonTextHostContent;

export function hostTextContent(children: unknown): string | null {
  if (typeof children === "string") return children;
  const text = hostTextContentPart(children as FigNode);
  return typeof text === "string" ? text : null;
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

function hostTextContentPart(node: FigNode): HostTextContent {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (emptyChild(node)) return EmptyHostTextContent;

  if (Array.isArray(node)) {
    let hasText = false;
    let text = "";

    for (let i = 0; i < node.length; i += 1) {
      const childText = hostTextContentPart(node[i]);
      if (childText === NonTextHostContent) return NonTextHostContent;
      if (childText === EmptyHostTextContent) continue;

      hasText = true;
      text += childText;
    }

    return hasText ? text : EmptyHostTextContent;
  }

  if (isValidElement(node) || isPortal(node) || isThenable(node)) {
    return NonTextHostContent;
  }

  throw invalidChildError(node);
}
