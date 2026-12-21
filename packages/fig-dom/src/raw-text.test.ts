// @vitest-environment happy-dom
import { createElement as h } from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { act } from "./act.ts";
import { type FigRoot, flushSync, hydrateRoot } from "./index.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.body.replaceChildren();
});
async function ssr(node: unknown) {
  const { renderToHtml } = await import("@bgub/fig-server");
  return renderToHtml(node as never);
}

it("style element text is not entity-escaped", async () => {
  const html = await ssr(h("style", null, "a > b { color: red }"));
  expect(html).toContain("a > b");
});

it("script element text is not entity-escaped", async () => {
  const html = await ssr(h("script", null, "if (1 > 0 && 2 < 3) {}"));
  expect(html).not.toContain("&gt;");
  expect(html).not.toContain("&amp;");
});

it.each([
  ["style", "/* </style><script>x</script> */"],
  ["style", "/* </StYlE><img> */"],
  ["script", 'const s = "<!--<ScRiPt></sCrIpT><img>";'],
  ["script", "if (1 > 0 && 2 < 3) {}"],
  ["style", "a > b { color: red }"],
] as const)("keeps %s text contained and hydrates %s", async (tag, source) => {
  const tree = h(tag, null, source);
  const html = await ssr(tree);
  const container = document.createElement("div");
  container.innerHTML = html;
  const element = container.firstElementChild!;
  expect(container.childNodes).toHaveLength(1);
  expect(element.localName).toBe(tag);
  expect(element.textContent).not.toMatch(
    tag === "script" ? /<\/?script/i : /<\/style/i,
  );
  const errors: unknown[] = [];
  await act(() => {
    roots.push(
      hydrateRoot(container, tree, {
        onRecoverableError: (error) => errors.push(error),
      }),
    );
  });
  expect(errors).toEqual([]);
  expect(container.firstChild).toBe(element);
  expect(element.textContent).toBe(source);
});

it("preserves the case of escaped script tags in JSON", async () => {
  const value = "<ScRiPt></SCRIPT>";
  const html = await ssr(
    h("script", { type: "application/json" }, JSON.stringify(value)),
  );
  const container = document.createElement("div");
  container.innerHTML = html;
  expect(JSON.parse(container.firstElementChild!.textContent!)).toBe(value);
});

it("rejects nested markup that could close a raw-text host", async () => {
  await expect(ssr(h("style", null, h("style", null)))).rejects.toThrow(
    "must render to text",
  );
});

it("protects a script closing tag split across components", async () => {
  const Tail = () => 'RiPt><img>"';
  const html = await ssr(h("script", null, '"</sC', h(Tail, null)));
  expect(html).toBe('<script>"</\\u0073CRiPt><img>"</script>');
});

it("waits for suspended source before emitting the script", async () => {
  const source = Promise.resolve("a && b");
  const html = await ssr(h("script", null, "if (", source, ") {}"));
  expect(html).toContain("<script>if (a && b) {}</script>");
});

it("keeps SVG style text entity-escaped", async () => {
  expect(await ssr(h("svg", null, h("style", null, "a > b")))).toContain(
    "a &gt; b",
  );
});
