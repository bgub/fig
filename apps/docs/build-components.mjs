import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { buildRegistry } from "../demo-shadcn/scripts/build-registry.mjs";

export const componentSource = resolve(
  import.meta.dirname,
  "../demo-shadcn/src",
);

export async function generateComponents() {
  const registry = resolve(import.meta.dirname, "public/r");
  buildRegistry(registry);
  const style = JSON.parse(
    readFileSync(resolve(registry, "style.json"), "utf8"),
  );
  const css =
    '@import "tailwindcss" source(none);\n@source "./components";\n@source "./demos";\n@source "../../docs/src/components/samples.tsx";\n' +
    style.files[0].content;
  const result = await postcss([tailwind({ optimize: false })]).process(css, {
    from: resolve(componentSource, "previews.css"),
  });
  // Keep Tailwind's reset and theme variables inside each example.
  result.root.walkRules((rule) => {
    if (rule.selector === ".dark") rule.selector = ":scope.dark";
    else
      rule.selector = rule.selector.replace(
        /^(?:html|:root|body)\b(?:, :host)?/,
        ":scope",
      );
  });
  const scope = postcss.atRule({ name: "scope", params: "(.cn-preview)" });
  result.root.each((node) => {
    if (node.type === "atrule" && ["property", "keyframes"].includes(node.name))
      return;
    scope.append(node);
  });
  result.root.append(scope);
  writeFileSync(
    resolve(import.meta.dirname, "src/generated/previews.css"),
    result.root.toString(),
  );
}
