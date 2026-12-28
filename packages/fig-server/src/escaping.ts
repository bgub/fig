// HTML parsers turn a raw carriage return into a line feed, which would make
// the server's text and attributes differ from the client's while hydrating.
/** Escape text. */
export function escapeText(value: string): string {
  const length = value.length;
  let lastIndex = 0;
  let escaped = "";

  for (let index = 0; index < length; index += 1) {
    const code = value.charCodeAt(index);
    let replacement: string;
    if (code === 38) replacement = "&amp;";
    else if (code === 60) replacement = "&lt;";
    else if (code === 62) replacement = "&gt;";
    else if (code === 13) replacement = "&#13;";
    else continue;

    if (lastIndex !== index) escaped += value.slice(lastIndex, index);
    escaped += replacement;
    lastIndex = index + 1;
  }

  if (lastIndex === 0) return value;
  return lastIndex === length ? escaped : escaped + value.slice(lastIndex);
}

/** Escape attribute. */
export function escapeAttribute(value: string): string {
  const length = value.length;
  let lastIndex = 0;
  let escaped = "";

  for (let index = 0; index < length; index += 1) {
    const code = value.charCodeAt(index);
    let replacement: string;
    if (code === 34) replacement = "&quot;";
    else if (code === 38) replacement = "&amp;";
    else if (code === 60) replacement = "&lt;";
    else if (code === 62) replacement = "&gt;";
    else if (code === 13) replacement = "&#13;";
    else continue;

    if (lastIndex !== index) escaped += value.slice(lastIndex, index);
    escaped += replacement;
    lastIndex = index + 1;
  }

  if (lastIndex === 0) return value;
  return lastIndex === length ? escaped : escaped + value.slice(lastIndex);
}

// Script elements are raw-text elements: HTML entities are not decoded in
// their contents, so escape only characters that can terminate the element
// or executable source.
/** Escape script text. */
export function escapeScriptText(value: string): string {
  return value
    .replaceAll("<", "\\u003C")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/** Escape script JSON. */
export function escapeScriptJson(value: unknown): string {
  return escapeScriptText(JSON.stringify(value));
}
