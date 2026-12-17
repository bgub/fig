import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { buildRegistry } from "../scripts/build-registry.mjs";

const output = mkdtempSync(join(tmpdir(), "fig-cn-"));
afterAll(() => rmSync(output, { recursive: true, force: true }));
buildRegistry(output);

function read(name: string) {
  return JSON.parse(readFileSync(join(output, name + ".json"), "utf8"));
}

const catalog = read("registry");
const names: string[] = catalog.items.map(
  (item: { name: string }) => item.name,
);
const base = "https://fig.bgub.dev/r/";

it("lists every UI component and shared item exactly once", () => {
  const components = readdirSync(join(import.meta.dirname, "components/ui"))
    .filter(
      (file) => file.endsWith(".tsx") && !/\.(test|spec)\.tsx$/.test(file),
    )
    .map((file) => file.slice(0, -4));
  expect(catalog).toMatchObject({
    $schema: "https://ui.shadcn.com/schema/registry.json",
    name: "fig-cn",
    homepage: "https://fig.bgub.dev/components",
  });
  expect(names.toSorted()).toEqual(
    [...components, "menu", "utils", "icons", "style"].sort(),
  );
  for (const name of components) {
    expect(read(name)).toMatchObject({
      type: "registry:ui",
      files: [{ path: `components/ui/${name}.tsx` }],
    });
  }
});

it("emits complete files and links only to Fig items and packages", () => {
  const urls = new Set(names.map((name) => base + name + ".json"));
  for (const name of names) {
    const item = read(name);
    expect(item).toMatchObject({
      $schema: "https://ui.shadcn.com/schema/registry-item.json",
      name,
      type: expect.stringMatching(/^registry:(ui|lib|component|style)$/),
      files: [
        {
          path: expect.stringMatching(/\S/),
          type: name === "style" ? "registry:file" : item.type,
          content: expect.stringMatching(/\S/),
        },
      ],
    });
    for (const url of item.registryDependencies ?? []) {
      expect(urls).toContain(url);
    }
    for (const pkg of item.dependencies ?? []) {
      expect(pkg).not.toMatch(/^(?:react(?:-dom)?(?:$|[/@])|@radix-ui\/)/);
    }
    const content = item.files[0].content;
    expect(content).not.toMatch(/(?:from\s*|import\s*\(?\s*)["']\.\.?\//);
    expect(content).not.toMatch(/["']@\/[^"']+\.tsx?["']/);
  }
});

it("derives package roots, aliases and re-export dependencies", () => {
  expect(read("dialog").dependencies).toEqual([
    "@bgub/fig",
    "@bgub/fig-dom",
    "@bgub/fig-headless@alpha",
  ]);
  expect(read("utils").dependencies).toEqual([
    "@bgub/fig-dom",
    "clsx",
    "tailwind-merge",
  ]);
  expect(read("dialog").registryDependencies).toEqual(
    ["button", "icons", "utils"].map((name) => base + name + ".json"),
  );
  expect(read("menubar").files[0].content).toContain('from "@/lib/menu"');
  expect(read("sonner").files[0].content).toContain(
    'from "@/components/ui/toast"',
  );
  expect(read("sonner").registryDependencies).toEqual([base + "toast.json"]);
});

it("imports the Fig theme without replacing the app's Tailwind stylesheet", () => {
  const style = read("style");
  expect(style.css).toEqual({ '@import "./fig-cn.css"': {} });
  expect(style.files[0].target).toBe("styles/fig-cn.css");
  const css = style.files[0].content;
  expect(css).not.toContain('@import "tailwindcss"');
  for (const rule of [
    "oklch(",
    ".dark",
    "@starting-style",
    "dialog.fig-dialog",
    "dialog.fig-sheet",
    ".fig-popup",
  ]) {
    expect(css).toContain(rule);
  }
});

it("uses a custom registry origin for transitive installs", () => {
  const local = join(output, "local");
  buildRegistry(local, "http://127.0.0.1:8000/r/");
  const dialog = read("local/dialog");
  expect(dialog.registryDependencies).toEqual(
    ["button", "icons", "utils"].map(
      (name) => `http://127.0.0.1:8000/r/${name}.json`,
    ),
  );
});
