// @vitest-environment happy-dom
import { assets, createElement as h, script, stylesheet } from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.head.replaceChildren();
  document.body.replaceChildren();
});
function mount() {
  const container = document.createElement("div");
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}

const blockedUrl =
  "javascript:throw new Error('Fig has blocked a javascript: URL as a security precaution.')";
const disguisedUrl = " \u001fJa\tVa\rScr\nIpT\t:alert(1)";

it("blocks javascript: URLs in href on the client", async () => {
  const { container, root } = mount();
  await act(() => root.render(h("a", { href: "javascript:alert(1)" }, "x")));
  expect(container.querySelector("a")!.getAttribute("href")).toBe(blockedUrl);
});

it("blocks javascript: URLs in form action on the server", async () => {
  const { renderToHtml } = await import("@bgub/fig-server");
  const html = await renderToHtml(h("form", { action: "javascript:alert(1)" }));
  expect(html).toContain('action="' + blockedUrl + '"');
});

it.each([
  ["a", "href"],
  ["iframe", "src"],
  ["form", "action"],
  ["button", "formAction"],
  ["button", "formaction"],
])(
  "blocks disguised javascript: URLs on %s %s updates and in SSR",
  async (tag, name) => {
    const { renderToHtml } = await import("@bgub/fig-server");
    const { container, root } = mount();
    const view = (url: string) => h(tag, { [name]: url });
    const safe = "/search?q=javascript:example";
    await act(() => root.render(view(safe)));
    const element = container.firstElementChild!;
    expect(element.getAttribute(name)).toBe(safe);
    await act(() => root.render(view(disguisedUrl)));
    expect(element.getAttribute(name)).toBe(blockedUrl);
    await act(() => root.render(view(safe)));
    expect(element.getAttribute(name)).toBe(safe);
    expect(await renderToHtml(view(disguisedUrl))).toContain(
      name + '="' + blockedUrl + '"',
    );
  },
);

it("blocks disguised javascript: URLs in SVG xlink:href on both renderers", async () => {
  const { renderToHtml } = await import("@bgub/fig-server");
  const { container, root } = mount();
  const svg = h(
    "svg",
    null,
    h("a", { "xlink:href": disguisedUrl, "data-url": disguisedUrl }),
  );
  await act(() => root.render(svg));
  const link = container.querySelector("a")!;
  expect(link.getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBe(
    blockedUrl,
  );
  expect(link.getAttribute("data-url")).toBe(disguisedUrl);
  const html = await renderToHtml(svg);
  expect(html).toContain('xlink:href="' + blockedUrl + '"');
  expect(html).toContain(
    'data-url="' + disguisedUrl.replace("\r", "&#13;") + '"',
  );
});

it("blocks javascript: URLs in client and server asset resources", async () => {
  const { renderToHtml } = await import("@bgub/fig-server");
  const { root } = mount();
  const view = assets(
    [script(disguisedUrl), stylesheet(disguisedUrl)],
    h("div", null, "ok"),
  );
  await act(() => root.render(view));
  expect(document.head.querySelector("script")?.getAttribute("src")).toBe(
    blockedUrl,
  );
  expect(document.head.querySelector("link")?.getAttribute("href")).toBe(
    blockedUrl,
  );
  const html = await renderToHtml(view);
  expect(html).toContain('src="' + blockedUrl + '"');
  expect(html).toContain('href="' + blockedUrl + '"');
});
