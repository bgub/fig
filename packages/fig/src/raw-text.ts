// HTML parses script and style without decoding entities. Escape the first
// letter in the source language, preserving its case. Opening script tags
// also matter after <!--, where they can put the parser in double-escaped mode.
export function escapeRawText(type: "script" | "style", text: string): string {
  if (type === "style") {
    return text.replace(
      /<\/(s)tyle/gi,
      (match: string, s: string) =>
        "</\\" + (s === "s" ? "73" : "53") + match.slice(3),
    );
  }
  return text.replace(
    /(<\/?)(s)cript/gi,
    (match: string, prefix: string, s: string) =>
      prefix +
      (s === "s" ? "\\u0073" : "\\u0053") +
      match.slice(prefix.length + 1),
  );
}
