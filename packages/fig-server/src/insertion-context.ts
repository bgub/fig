import type { Props } from "@bgub/fig";

// WHATWG HTML tree-construction context of a suspended subtree's parent.
// Stored on each Segment so streamed staging containers parse their children
// in the same namespace and table insertion mode as inline output.
export type InsertionContext =
  | "html"
  | "svg"
  | "math"
  | "mtext"
  | "table"
  | "tbody"
  | "tr"
  | "colgroup";

export type HostNamespace = "html" | "mathml" | "svg";

const htmlIntegrationEncodingPattern =
  /^(text\/html|application\/xhtml\+xml)$/i;

export function hostNamespaceFor(
  normalizedType: string,
  parent: InsertionContext,
): HostNamespace {
  if (normalizedType === "svg") return "svg";
  if (normalizedType === "math") return "mathml";
  if (parent === "svg") return "svg";
  if (
    parent === "math" ||
    (parent === "mtext" &&
      (normalizedType === "mglyph" || normalizedType === "malignmark"))
  ) {
    return "mathml";
  }
  return "html";
}

export function childInsertionContext(
  normalizedType: string,
  props: Props,
  parent: InsertionContext,
): InsertionContext {
  if (normalizedType === "svg") return "svg";
  if (normalizedType === "math") return "math";
  if (
    parent === "svg" &&
    (normalizedType === "foreignobject" ||
      normalizedType === "desc" ||
      normalizedType === "title")
  ) {
    return "html";
  }
  if (
    parent === "math" &&
    normalizedType === "annotation-xml" &&
    typeof props.encoding === "string" &&
    htmlIntegrationEncodingPattern.test(props.encoding)
  ) {
    return "html";
  }
  // WHATWG MathML text integration points use HTML insertion rules except for
  // <mglyph> and <malignmark>, which stay in MathML.
  if (
    parent === "math" &&
    (normalizedType === "mi" ||
      normalizedType === "mo" ||
      normalizedType === "mn" ||
      normalizedType === "ms" ||
      normalizedType === "mtext")
  ) {
    return "mtext";
  }
  if (
    parent === "mtext" &&
    (normalizedType === "mglyph" || normalizedType === "malignmark")
  ) {
    return "math";
  }
  if (parent === "svg" || parent === "math") return parent;
  if (
    normalizedType === "table" ||
    normalizedType === "tr" ||
    normalizedType === "colgroup"
  ) {
    return normalizedType;
  }
  if (
    normalizedType === "tbody" ||
    normalizedType === "thead" ||
    normalizedType === "tfoot"
  ) {
    return "tbody";
  }
  return "html";
}
