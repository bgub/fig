import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, posix } from "node:path";
import { parseSync } from "vite";

const site = "https://fig.bgub.dev";
const src = join(import.meta.dirname, "../src");
const ui = "components/ui";
const headless = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../packages/fig-headless/package.json"),
    "utf8",
  ),
);
const headlessTag = headless.version.match(/-([a-z]+)/i)?.[1];

const sources = new Map([
  ["lib/utils.ts", "registry:lib"],
  ["lib/menu.ts", "registry:lib"],
  ["components/icons.tsx", "registry:component"],
]);
for (const file of readdirSync(join(src, ui)).sort()) {
  if (file.endsWith(".tsx") && !/\.(test|spec)\.tsx$/.test(file)) {
    sources.set(`${ui}/${file}`, "registry:ui");
  }
}

function itemName(path) {
  return basename(path, extname(path));
}

function codeItem(path, type, baseUrl) {
  let content = readFileSync(join(src, path), "utf8");
  /** @type {Set<string>} */
  const dependencies = new Set();
  /** @type {Set<string>} */
  const registryDependencies = new Set();
  const { program, errors } = parseSync(path, content);
  if (errors.length) throw new Error(`${path}: ${errors[0].message}`);

  // Edit backwards to keep the parser's source offsets valid, including re-exports.
  for (const statement of program.body.toReversed()) {
    const source = statement.source;
    if (!source) continue;
    const { value, start, end } = source;
    if (!value.startsWith(".")) {
      const pkg = value.split("/", value.startsWith("@") ? 2 : 1).join("/");
      dependencies.add(
        pkg === headless.name && headlessTag ? `${pkg}@${headlessTag}` : pkg,
      );
      continue;
    }

    const local = posix.join(posix.dirname(path), value);
    if (!sources.has(local)) {
      throw new Error(`${path}: unknown registry import ${value}`);
    }
    // Bare names would fetch React components from the default registry.
    registryDependencies.add(new URL(`${itemName(local)}.json`, baseUrl).href);
    const alias = "@/" + local.slice(0, -extname(local).length);
    content =
      content.slice(0, start) + JSON.stringify(alias) + content.slice(end);
  }

  return {
    name: itemName(path),
    type,
    dependencies: [...dependencies].sort(),
    registryDependencies: [...registryDependencies].sort(),
    // Let shadcn resolve the destination from the consumer's ui, components or lib alias.
    files: [{ path, type, content }],
  };
}

export function buildRegistry(output, url = site + "/r") {
  const baseUrl = new URL(url.replace(/\/+$/, "") + "/");
  const items = [...sources].map(([path, type]) =>
    codeItem(path, type, baseUrl),
  );
  // Import the original rules intact: cssVars cannot represent layered @starting-style blocks.
  items.push({
    name: "style",
    type: "registry:style",
    extends: "none",
    css: { '@import "./fig-cn.css"': {} },
    files: [
      {
        path: "styles/globals.css",
        type: "registry:file",
        target: "styles/fig-cn.css",
        content: readFileSync(join(src, "styles/globals.css"), "utf8").replace(
          /^@import "tailwindcss";\s*/,
          "",
        ),
      },
    ],
  });

  function write(name, data) {
    writeFileSync(
      join(output, name + ".json"),
      JSON.stringify(data, null, 2) + "\n",
    );
  }

  const names = new Set(["registry", ...items.map((item) => item.name)]);
  if (names.size !== items.length + 1) {
    throw new Error("Duplicate registry item name");
  }
  mkdirSync(output, { recursive: true });
  const catalog = [];
  for (const item of items) {
    write(item.name, {
      $schema: "https://ui.shadcn.com/schema/registry-item.json",
      ...item,
    });
    catalog.push({
      ...item,
      files: item.files.map(({ content: _content, ...file }) => file),
    });
  }
  write("registry", {
    $schema: "https://ui.shadcn.com/schema/registry.json",
    name: "fig-cn",
    homepage: site + "/components",
    items: catalog,
  });
}

if (import.meta.main) {
  const output = join(import.meta.dirname, "../public/r");
  rmSync(output, { recursive: true, force: true });
  buildRegistry(output, process.env.FIG_CN_REGISTRY_URL);
}
