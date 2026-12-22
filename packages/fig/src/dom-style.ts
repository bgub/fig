const vendorPrefix = /^(?:[Mm]s|[Ww]ebkit|[Mm]oz|O)[A-Z]/;

// Use explicit CSS names for aliases and prefixes that CSSOM implementations
// don't consistently expose through camel-cased property assignment.
export function explicitStyleName(name: string): string | undefined {
  if (name.startsWith("--")) return name;
  if (name === "cssFloat") return "float";
  if (!vendorPrefix.test(name)) return undefined;
  return hyphenateStyleName(name);
}

export function hyphenateStyleName(name: string): string {
  return name
    .replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    .replace(/^(?:ms|webkit|moz)-/, "-$&");
}

const warnedStyles = new Set<string>();

export function warnNumericStyle(name: string, value: number | bigint): void {
  const key = `${name}:${typeof value}`;
  if (warnedStyles.has(key)) return;
  warnedStyles.add(key);
  console.error(
    `The style property "${name}" received a ${typeof value} ` +
      `(${String(value)}); Fig style values must be strings, so this ` +
      "style is ignored.",
  );
}
