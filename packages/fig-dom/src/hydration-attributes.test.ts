// @vitest-environment happy-dom
import { createElement as h, type FigNode } from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, expect, it } from "vitest";
import { type FigRoot, flushSync, hydrateRoot } from "./index.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
});

/** Hydrates the server's HTML and returns the names of the attributes it wrote. */
async function hydrate(server: FigNode, client: FigNode = server) {
  const container = document.createElement("div");
  container.innerHTML = await renderToHtml(server);
  const observer = new MutationObserver(() => {});
  observer.observe(container, { attributes: true, subtree: true });
  const root = hydrateRoot(container, client);
  roots.push(root);
  flushSync(() => {});
  const writes = observer.takeRecords().map((record) => record.attributeName);
  observer.disconnect();
  return { container, root, writes };
}

it("does not write attributes that the server HTML already has", async () => {
  const { container, root, writes } = await hydrate([
    h("iframe", { key: 1, srcdoc: '<p title="a & b">x</p>', tabindex: 0 }),
    h("object", { key: 2, "data-n": 1, type: "text/html" }),
    h("a", { key: 3, href: "javascript:alert(1)" }),
    h(
      "svg",
      { key: 4, viewBox: "0 0 1 1" },
      h("use", { "xlink:href": "#shape" }),
    ),
    h("x-widget", { key: 5, label: "a", value: "b" }),
  ]);
  expect(writes).toEqual([]);

  flushSync(() => root.render(h("iframe", { key: 1, srcdoc: "new" })));
  expect(container.innerHTML).toBe('<iframe srcdoc="new"></iframe>');
});

it("writes only the attributes that differ", async () => {
  const { container, writes } = await hydrate(
    h("p", { class: "same", title: "server" }),
    h("p", { class: "same", id: "new", title: "client" }),
  );
  expect(writes).toEqual(["id", "title"]);
  expect(container.querySelector("p")!.title).toBe("client");
});

it("still writes true, which the server sends as an empty attribute", async () => {
  const { container } = await hydrate(h("p", { "aria-hidden": true }));
  expect(container.querySelector("p")!.getAttribute("aria-hidden")).toBe(
    "true",
  );
});
