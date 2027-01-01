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

const demoDir = resolve(root, "apps/demo-tanstack-start");
const router = resolve(demoDir, "src/router.tsx");
const repo = "https://github.com/bgub/fig/blob/main/";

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

function markdownPath(path) {
  return path === "/" ? "/index.md" : path + ".md";
}

const siteSources = new Map();
for (const [file, page] of sources) {
  const url = route(page);
  siteSources.set(url, [file, page]);
  siteSources.set(markdownPath(url), [file, page]);
}

// HTML links stay on the site. Agent-facing Markdown needs absolute URLs.
function resolveLink(file, href, links) {
  const [path, hash] = href.split("#");
  const fragment = hash ? "#" + hash : "";
  if (path === site + "/components")
    return {
      html: "/components" + fragment,
      markdown: "{{origin}}/components" + fragment,
    };
  if (path === skill) return { markdown: rawSkill + fragment };
  if (path === site || path.startsWith(site + "/")) {
    const pathname = path === site ? "/" : path.slice(site.length);
    const matched = siteSources.get(pathname);
    if (!matched) return {};
    const [target, dest] = matched;
    if (hash) links.push({ file, target, hash });
    const url = route(dest);
    return {
      html: url + fragment,
      markdown: "{{origin}}" + markdownPath(url) + fragment,
    };
  }
  if (path.startsWith("https://") && !path.startsWith(repo)) return {};

  const target = path.startsWith(repo)
    ? resolve(root, path.slice(repo.length))
    : path
      ? resolve(dirname(file), path)
      : file;
  if (
    (target === demoDir || target.startsWith(demoDir + "/")) &&
    existsSync(target)
  ) {
    const relative = target.slice(demoDir.length);
    const kind = relative ? "blob" : "tree";
    const url =
      "https://github.com/bgub/fig/" +
      kind +
      "/main/apps/demo-tanstack-start" +
      relative +
      fragment;
    return { html: url, markdown: url };
  }

  if (target.endsWith(".md.in")) {
    throw Error(
      "Template link in " +
        file +
        ": " +
        href +
        " (link to the canonical rendered Markdown URL under " +
        site +
        " instead)",
    );
  }

  const dest = sources.get(target);
  if (!dest) throw Error("Unpublished link in " + file + ": " + href);
  if (hash) links.push({ file, target, hash });
  if (!path) return {};
  const url = route(dest);
  return {
    html: url + fragment,
    markdown: "{{origin}}" + markdownPath(url) + fragment,
  };
}

function inlineText(token) {
  return token.children.map((child) => child.content).join("");
}

function renderPage(file, page, links) {
  let markdown =
    file === overview
      ? overviewSource()
      : file === start
        ? startSource()
        : read(file);
  const [first, ...lines] = markdown.split("\n");
  const title =
    page.section === "libraries" ? page.library : first.replace(/^# /, "");
  const headings = [];
  let body = lines.join("\n").trimStart();
  let prompt;
  if (file === start) {
    // The prompt has its own interactive rendering above the guide.
    const match = body.match(/^## Prompt for your coding agent\n+([^\n]+)\n+/);
    if (!match) throw Error("Missing coding agent prompt");
    prompt = match[1];
    body = body.slice(match[0].length);
    headings.push({ id: "agent", text: "Coding agent prompt", level: "h2" });
  }
  const tokens = md.parse(body, {});
  const slugger = new Slugger();
  for (const [i, token] of tokens.entries()) {
    if (token.type === "heading_open") {
      const text = inlineText(tokens[i + 1]);
      const id =
        (file === start ? startAnchors.get(text) : undefined) ??
        slugger.slug(text);
      token.attrSet("id", id);
      headings.push({ id, text, level: token.tag });
    }
    for (const child of token.children ?? []) {
      if (child.type !== "link_open") continue;
      const href = child.attrGet("href");
      const link = resolveLink(file, href, links);
      if (link.html) child.attrSet("href", link.html);
      if (link.markdown)
        markdown = markdown.replaceAll(
          "](" + href + ")",
          "](" + link.markdown + ")",
        );
    }
  }
  const html = md.renderer.render(tokens, md.options, {});
  if (file === start) save("start", { prompt, html });
  else save("articles/" + page.file, html);
  const path = route(page);
  const description =
    file === overview
      ? inlineText(tokens.find((token) => token.type === "inline"))
      : undefined;
  return {
    markdown,
    entry: {
      ...page,
      title,
      description,
      headings,
      path,
      markdownPath: markdownPath(path),
      canonical: site + path,
    },
  };
}

export function generate() {
  mkdirSync(resolve(output, "articles"), { recursive: true });
  mkdirSync(resolve(output, "agent"), { recursive: true });
  const index = [];
  const documents = {};
  const links = [];
  const ids = new Map();
  for (const [file, page] of sources) {
    const { entry, markdown } = renderPage(file, page, links);
    index.push(entry);
    documents[entry.markdownPath] = markdown;
    ids.set(file, new Set(entry.headings.map((h) => h.id)));
  }
  for (const { file, target, hash } of links)
    if (!ids.get(target).has(hash))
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
    "- [fig-cn]({{origin}}/components) — Install styled Fig components built on Fig Headless.",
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
