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
const index = await read("/llms.txt", "text/plain");
const paths = pages.map((p) => p.markdownPath);
const listed = [...index.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
assert.deepEqual(listed.sort(), paths.map((path) => origin + path).sort());
const htmlPages = new Map();
const links = [];
for (const path of paths) {
  const html = await read(
    path === "/index.md" ? "/" : path.slice(0, -3),
    "text/html",
  );
  assert.ok(
    html.includes(`rel="alternate" type="text/markdown" href="${path}"`),
    path,
  );
  assert.ok(html.includes(`<a href="${path}"`), path);
  htmlPages.set(path, html);
  const markdown = await read(path, "text/markdown");
  assert.match(markdown, /^# /, path);
  if (path === "/index.md") {
    assert.match(markdown, /^# What is Fig\?/);
    assert.ok(markdown.includes(origin + "/getting-started.md"));
    assert.ok(!html.includes('id="prompt-text"'));
  }
  if (path === "/getting-started.md") {
    const prompt = html.match(/<p id="prompt-text">([^<]+)<\/p>/)?.[1];
    assert.ok(prompt && markdown.includes(prompt));
    for (const id of ["agent", "install", "configure", "render", "try"])
      assert.ok(html.includes(`id="${id}"`));
  }
  assert.doesNotMatch(
    markdown,
    /\{\{origin\}\}|\{\{router(Version)?\}\}/i,
    path,
  );
  for (const [, href] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
    const url = new URL(href, origin + path);
    if (url.origin === origin) links.push(url);
  }
}
for (const url of links) {
  const html = htmlPages.get(url.pathname);
  assert.ok(html, url.href);
  if (url.hash) assert.ok(html.includes(`id="${url.hash.slice(1)}"`), url.href);
}
for (const path of [
  "/README.md",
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
  `${origin}: ${paths.length} HTML/Markdown pairs, ${listed.length} index entries, ${links.length} internal links and 404 checks passed`,
);
