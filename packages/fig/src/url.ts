// URL parsing skips leading C0 controls and spaces, and ignores tabs and
// newlines throughout the scheme. Match React 19's sanitizeURL behavior.
const javascriptProtocol =
  // oxlint-disable-next-line no-control-regex
  /^[\u0000-\u0020]*j[\r\n\t]*a[\r\n\t]*v[\r\n\t]*a[\r\n\t]*s[\r\n\t]*c[\r\n\t]*r[\r\n\t]*i[\r\n\t]*p[\r\n\t]*t[\r\n\t]*:/i;

/** Replace script URLs before writing a host attribute or escaping it for HTML. */
export function sanitizeUrlAttribute(name: string, value: string): string {
  if (
    value.includes(":") &&
    /^(href|src|action|formaction|xlink:href)$/i.test(name) &&
    javascriptProtocol.test(value)
  ) {
    return "javascript:throw new Error('Fig has blocked a javascript: URL as a security precaution.')";
  }
  return value;
}
