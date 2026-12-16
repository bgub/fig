import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import MarkdownIt from "markdown-it";
import highlight from "highlight.js";
import Slugger from "github-slugger";

const read = (file) => readFileSync(file, "utf8");
const site = "https://fig.bgub.dev";
const skillPath = "skills/fig/SKILL.md";
const skill = "https://github.com/bgub/fig/blob/main/" + skillPath;
const rawSkill = "https://raw.githubusercontent.com/bgub/fig/main/" + skillPath;
const root = resolve(import.meta.dirname, "../..");
const guides = [
  "1-intro-to-fig",
  "2-fiber-architecture",
  "3-lifecycle",
  "4-async-streaming-hydration",
  "5-data",
  "6-payload",
  "7-assets",
  "one-route-migration",
  "faq",
];
// Only publish explicitly listed documents. Library references keep their
// original concept URLs so links into the spec remain stable.
const readme = resolve(root, "README.md");
const overview = resolve(import.meta.dirname, "overview.md.in");
const start = resolve(import.meta.dirname, "getting-started.md.in");
const sources = new Map([
  [overview, { file: "overview", library: "Fig", section: "", slug: "" }],
  [
    start,
    {
      file: "getting-started",
      library: "Fig",
      section: "",
      slug: "getting-started",
    },
  ],
]);
function route(page) {
  return page.section ? "/" + page.section + "/" + page.slug : "/" + page.slug;
}
function overviewSource() {
  const source = read(readme);
  const example = source.match(/`{3}tsx\n(useReactive\([\s\S]*?)\n`{3}/)?.[1];
  if (!example) throw Error("Check the README effect example");
  return read(overview).replace("{{example}}", example);
}
function addDocs(section, files, library = "Fig") {
  for (const name of files) {
    const file = resolve(
      root,
      section === "guides" ? "docs" : "docs/concepts",
      name + ".md",
    );
    sources.set(file, {
      section,
      slug: name.replace(/^\d+-/, ""),
      file: name,
      library,
    });
  }
}
addDocs("guides", guides);
addDocs("concepts", [
  "architecture",
  "rendering",
  "hooks",
  "data",
  "assets",
  "activity",
  "view-transitions",
  "errors",
  "renderer-authoring",
  "intentional-differences-from-react",
]);
for (const [slug, library, references] of [
  ["tanstack-start", "Fig TanStack Start", ["tanstack-start"]],
  ["tanstack-router", "Fig TanStack Router", ["tanstack-router"]],
  ["tanstack-db", "Fig TanStack DB", []],
  ["headless", "Fig Headless", ["widgets"]],
  ["dom", "Fig DOM", ["jsx", "mixins", "events", "hydration"]],
  [
    "server",
    "Fig Server",
    ["server-rendering", "suspense-streaming", "payload"],
  ],
]) {
  const dir = resolve(root, "packages/fig-" + slug);
  sources.set(resolve(dir, "README.md"), {
    section: "libraries",
    slug,
    file: "fig-" + slug,
    library,
  });
  addDocs("concepts", references, library);
  if (slug === "tanstack-router") {
    sources.set(resolve(dir, "COMPATIBILITY.md"), {
      section: "reference",
      slug: "router-compatibility",
      file: "router-compatibility",
      library,
    });
  }
  if (slug === "headless") {
    sources.set(resolve(root, "docs/headless-accessibility.md"), {
      section: "reference",
      slug: "headless-accessibility",
      file: "headless-accessibility",
      library,
    });
  }
}

const router = resolve(root, "apps/demo-tanstack-start/src/router.tsx");

export const inputs = [readme, router, ...sources.keys()];
function startSource() {
  return read(start).replace("{{router}}", read(router).trim());
}
const md = new MarkdownIt({
  highlight(code, lang) {
    if (lang && highlight.getLanguage(lang))
      return highlight.highlight(code, { language: lang }).value;
    return "";
  },
});
// Keep bookmarks to the original quick start working.
const startAnchors = new Map([
  ["Install Fig TanStack Start", "install"],
  ["Configure Vite and JSX", "configure"],
  ["Render the document", "render"],
  ["Try it out", "try"],
]);
const output = resolve(import.meta.dirname, "src/generated");
function save(name, data) {
  const path = resolve(output, name + ".json");
  const json = JSON.stringify(data);
  if (!existsSync(path) || read(path) !== json) writeFileSync(path, json);
}

export function generate() {
  mkdirSync(resolve(output, "articles"), { recursive: true });
  const index = [];
  const documents = {};
  mkdirSync(resolve(output, "agent"), { recursive: true });
  const links = [];
  const ids = new Map();
  for (const [file, page] of sources) {
    let markdown =
      file === overview
        ? overviewSource()
        : file === start
          ? startSource()
          : read(file);
    const [first, ...lines] = markdown.split("\n");
    // The prompt has its own interactive rendering above the guide.
    const body = lines.join("\n").trimStart();
    const prompt =
      file === start
        ? body.match(/^## Prompt for your coding agent\n+([^\n]+)\n+/)
        : null;
    if (file === start && !prompt) throw Error("Missing coding agent prompt");
    const title =
      page.section === "libraries" ? page.library : first.replace(/^# /, "");
    const slugger = new Slugger();
    const headings = [];
    const tokens = md.parse(prompt ? body.slice(prompt[0].length) : body, {});
    for (const [i, token] of tokens.entries()) {
      if (token.type === "heading_open") {
        const text = tokens[i + 1].children.map((t) => t.content).join("");
        const id =
          (file === start ? startAnchors.get(text) : undefined) ??
          slugger.slug(text);
        token.attrSet("id", id);
        headings.push({ id, text, level: token.tag });
      }
      for (const child of token.children ?? []) {
        if (child.type !== "link_open") continue;
        const href = child.attrGet("href");
        const repo = "https://github.com/bgub/fig/blob/main/";
        const [path, hash] = href.split("#");
        if (path === skill) {
          markdown = markdown.replaceAll(`](${skill})`, `](${rawSkill})`);
          continue;
        }
        if (path.startsWith("https://") && !path.startsWith(repo)) continue;
        const target = path.startsWith(repo)
          ? resolve(root, path.slice(repo.length))
          : path
            ? resolve(dirname(file), path)
            : file;
        const demoDir = resolve(root, "apps/demo-tanstack-start");
        if (
          (target === demoDir || target.startsWith(demoDir + "/")) &&
          existsSync(target)
        ) {
          const relative = target.slice(demoDir.length);
          const demo =
            "https://github.com/bgub/fig/" +
            (relative ? "blob" : "tree") +
            "/main/apps/demo-tanstack-start" +
            relative +
            (hash ? "#" + hash : "");
          child.attrSet("href", demo);
          markdown = markdown.replaceAll("](" + href + ")", "](" + demo + ")");
          continue;
        }
        const dest = sources.get(target);
        if (!dest) throw Error("Unpublished link in " + file + ": " + href);
        links.push({ file, target, hash });
        if (path) {
          const url = route(dest);
          const fragment = hash ? "#" + hash : "";
          child.attrSet("href", url + fragment);
          markdown = markdown.replaceAll(
            "](" + href + ")",
            "]({{origin}}" +
              (url === "/" ? "/index" : url) +
              ".md" +
              fragment +
              ")",
          );
        }
      }
    }
    ids.set(file, new Set(headings.map((h) => h.id)));
    const html = md.renderer.render(tokens, md.options, {});
    const path = route(page);
    const markdownPath = path === "/" ? "/index.md" : path + ".md";
    documents[markdownPath] = markdown;
    if (prompt)
      headings.unshift({
        id: "agent",
        text: "Coding agent prompt",
        level: "h2",
      });
    const description =
      file === overview
        ? tokens
            .find((token) => token.type === "inline")
            .children.map((token) => token.content)
            .join("")
        : undefined;
    index.push({
      ...page,
      title,
      description,
      headings,
      path,
      markdownPath,
      canonical: site + path,
    });
    if (file === start) save("start", { prompt: prompt[1], html });
    else save("articles/" + page.file, html);
  }
  for (const { file, target, hash } of links)
    if (hash && !ids.get(target).has(hash))
      throw Error("Missing #" + hash + " in " + target + " from " + file);
  save("pages", index);
  documents["/llms.txt"] = agentIndex(index);
  documents["/robots.txt"] =
    `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`;
  documents["/sitemap.xml"] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...index.map(({ canonical }) => `  <url><loc>${canonical}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");
  save("agent/documents", documents);
}

function agentIndex(pages) {
  const lines = [
    "# Fig",
    "",
    "> Fig is a TypeScript UI runtime. Start with Fig TanStack Start for a server-rendered app with generated routes and full-document hydration.",
    "",
    "## Build an app",
    "",
    "- [What is Fig?]({{origin}}/index.md) — Familiar components, native events, effect lifetimes, data, payload, and asset resources.",
    "- [Getting started]({{origin}}/getting-started.md) — Copy the agent prompt or follow the complete Vite, TypeScript, router, and first route setup.",
    `- [Fig agent skill](${rawSkill}) — Install with \`npx skills add bgub/fig\` for React differences, bind lifetimes, and route loaders.`,
    "- [fig-cn](https://fig-cn.bgub.dev) — Install styled Fig components built on Fig Headless.",
  ];
  const groups = new Map();
  for (const page of pages) {
    if (!page.section) continue;
    const label =
      page.library === "Fig"
        ? page.section === "guides"
          ? "Fig guides"
          : "Fig core concepts"
        : page.library;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(page);
  }
  const summaries = {
    "fig-tanstack-start":
      "Set up the Vite plugin, document shell, server functions, and Payload routes.",
    "fig-tanstack-router":
      "Generate file routes and connect navigation and loaders to Fig’s data store.",
    "one-route-migration":
      "Ask before editing, migrate one React route, check hydration and interactions, then verify rollback.",
    "fig-tanstack-db":
      "Use @bgub/fig-tanstack-db for collections and live queries with Fig data resources.",
    "fig-headless":
      "Build accessible, unstyled widgets with hooks and host mixins.",
    "fig-dom":
      "Mount and hydrate DOM trees, use portals, and handle browser compatibility.",
    "fig-server": "Render HTML streams and Payload components on the server.",
    faq: "Access DOM nodes and understand Fig’s choice of hooks.",
  };
  for (const [label, local] of groups) {
    lines.push("", "## " + label, "");
    for (const p of local) {
      const topics =
        summaries[p.file] ??
        p.headings
          .filter((h) => h.level === "h2")
          .slice(0, 3)
          .map((h) => h.text)
          .join(" · ");
      lines.push(
        `- [${p.title}]({{origin}}/${p.section}/${p.slug}.md) — ${topics}`,
      );
    }
  }
  return lines.join("\n") + "\n";
}
