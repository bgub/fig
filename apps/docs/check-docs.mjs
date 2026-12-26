// Run against either the Vite dev server or a production preview.
import assert from "node:assert/strict";
import pages from "./src/generated/pages.json" with { type: "json" };

const origin = new URL(process.argv[2]).origin;
async function read(path, type) {
  const response = await fetch(origin + path, { redirect: "error" });
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("content-type")?.split(";")[0], type, path);
  return response.text();
}
const site = "https://fig.bgub.dev";
const robots = await read("/robots.txt", "text/plain");
assert.ok(robots.includes("User-agent: *\nAllow: /"));
assert.ok(robots.includes(`Sitemap: ${site}/sitemap.xml`));
const sitemap = await read("/sitemap.xml", "application/xml");
assert.ok(
  sitemap.includes(
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ),
);
assert.deepEqual(
  [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]).sort(),
  pages.map((page) => site + page.path).sort(),
);

const discoveryLinks = [
  "https://raw.githubusercontent.com/bgub/fig/main/skills/fig/SKILL.md",
  origin + "/components",
];
function checkDiscovery(text) {
  for (const href of [
    ...discoveryLinks,
    ...["tanstack-start", "tanstack-router", "tanstack-db"].map(
      (name) => origin + "/libraries/" + name + ".md",
    ),
    origin + "/guides/one-route-migration.md",
  ])
    assert.ok(text.includes(`](${href})`), href);
  assert.ok(text.includes("npx skills add bgub/fig"));
  assert.ok(text.includes("@bgub/fig-tanstack-db"));
}

const index = await read("/llms.txt", "text/plain");
const paths = pages.map((p) => p.markdownPath);
const listed = [...index.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
checkDiscovery(index);
assert.deepEqual(
  listed.sort(),
  [...discoveryLinks, ...paths.map((path) => origin + path)].sort(),
);
const htmlPages = new Map();
const links = [];
for (const { path: route, markdownPath: path } of pages) {
  const html = await read(route, "text/html");
  const head = html.split("</head>")[0];
  assert.deepEqual(
    [...head.matchAll(/rel="canonical" href="([^"]+)"/g)].map(
      (match) => match[1],
    ),
    [site + route],
    route,
  );
  assert.ok(
    html.includes(`rel="alternate" type="text/markdown" href="${path}"`),
    path,
  );
  assert.ok(html.includes(`<a href="${path}"`), path);
  htmlPages.set(path, html);
  const markdown = await read(path, "text/markdown");
  assert.match(markdown, /^# /, path);
  if (path === "/guides/one-route-migration.md") {
    assert.ok(html.includes('id="rollback"'));
    assert.ok(html.includes('href="/getting-started"'));
    assert.ok(markdown.includes(origin + "/getting-started.md"));
    assert.ok(markdown.includes("/posts/2?note=check-boundary"));
    assert.doesNotMatch(
      markdown.replaceAll(origin, ""),
      /\/Users\/|\/worktrees\/|localhost/i,
    );
  }
  if (path === "/index.md") {
    assert.match(markdown, /^# What is Fig\?/);
    assert.ok(markdown.includes(origin + "/getting-started.md"));
    assert.ok(!html.includes('id="prompt-text"'));
  }
  if (path === "/getting-started.md") {
    checkDiscovery(markdown);
    assert.ok(
      html.includes(
        'href="https://github.com/bgub/fig/blob/main/skills/fig/SKILL.md"',
      ),
    );
    assert.ok(html.includes('href="/guides/one-route-migration"'));
    const prompt = html.match(/<p id="prompt-text"[^>]*>([^<]+)<\/p>/)?.[1];
    assert.ok(prompt);
    assert.equal(
      prompt,
      markdown.split("## Prompt for your coding agent\n\n")[1]?.split("\n")[0],
    );
    assert.match(
      prompt,
      /If the current project is a web app, offer to migrate it/,
    );
    assert.match(
      prompt,
      /Wait for my answer before editing files or installing packages/,
    );
    for (const id of ["agent", "install", "configure", "render", "try"])
      assert.ok(html.includes(`id="${id}"`));
  }
  assert.doesNotMatch(
    markdown,
    /\{\{origin\}\}|\{\{router(Version)?\}\}/i,
    path,
  );
  assert.doesNotMatch(markdown, /\.md\.in\b/, path);
  assert.doesNotMatch(html, /\.md\.in\b/, route);
  for (const [, href] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
    const url = new URL(href, origin + path);
    if (url.origin === origin) links.push(url);
  }
}
htmlPages.set("/components", await read("/components", "text/html"));
const registry = JSON.parse(await read("/r/registry.json", "application/json"));
assert.equal(registry.homepage, site + "/components");
for (const item of registry.items) {
  for (const dependency of item.registryDependencies ?? [])
    assert.ok(dependency.startsWith(site + "/r/"), dependency);
}

const examples = "/examples/view-transitions";
assert.ok(htmlPages.get("/index.md").includes('href="' + examples + '"'));
assert.match(
  htmlPages.get("/concepts/view-transitions.md"),
  /Try the interactive examples/,
);
const grid = await read(examples, "text/html");
assert.match(grid, /<h1\b[^>]*>Grid to list<\/h1>/);
assert.match(grid, /class="vt-example vt-team"/);
const board = await read(examples + "?demo=kanban-board", "text/html");
assert.match(board, /<h1\b[^>]*>Kanban board<\/h1>/);
assert.match(board, /Polish icons/);

const streaming = "/examples/streaming";
assert.ok(htmlPages.get("/index.md").includes('href="' + streaming + '"'));
assert.match(htmlPages.get("/guides/payload.md"), /Try the streaming demo/);
const demo = await read(streaming, "text/html");
assert.match(demo, /<h1\b[^>]*>Streaming<\/h1>/);
assert.doesNotMatch(demo, /fig-streaming\.test/);
await Promise.all(
  [
    ["dashboard-payload", "data-dashboard-render"],
    ["resource-payload?seed=1", "data-resource-comments"],
    ["weather-payload", "data-weather-forecast"],
  ].map(async ([path, marker]) => {
    const payload = await read(streaming + "/" + path, "text/x-fig-payload");
    const rows = payload
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(
      rows.some((row) => row.tag === "model" && row.id === 0),
      path,
    );
    assert.ok(
      rows.some(
        (row) => row.tag === "model" && JSON.stringify(row).includes(marker),
      ),
      path,
    );
  }),
);
for (const url of links) {
  const html = htmlPages.get(url.pathname);
  assert.ok(html, url.href);
  if (url.hash) assert.ok(html.includes(`id="${url.hash.slice(1)}"`), url.href);
}
for (const path of [
  "/README.md",
  "/guides/missing",
  "/plans/open-questions.md",
  "/libraries/devtools.md",
  "/guides/missing.md",
  "/benchmarks/results.md",
  "/LLMS.txt",
]) {
  const response = await fetch(origin + path);
  assert.equal(response.status, 404, path);
}
console.log(
  `${origin}: ${paths.length} HTML/Markdown pairs, ${listed.length} index entries, ${links.length} internal links, crawler metadata and 404 checks passed`,
);
