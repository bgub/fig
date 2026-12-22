// @vitest-environment happy-dom
import { createElement as h } from "@bgub/fig";
import { afterEach, expect, it, vi } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import { extraHydratedStyleNames, hydratedStyleNames } from "./styles.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.body.replaceChildren();
});
function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}
async function ssr(node: unknown) {
  const { renderToHtml } = await import("@bgub/fig-server");
  return renderToHtml(node as never);
}

it("ignores numeric style values on the server and client", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const node = h("div", { style: { opacity: 0.5, zIndex: 2n } } as never);
    expect(await ssr(node)).toBe("<div></div>");
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('"opacity" received a number'),
    );
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('"zIndex" received a bigint'),
    );
    const { container, root } = mount();
    await act(() => root.render(node));
    expect((container.firstChild as HTMLElement).style.length).toBe(0);
  } finally {
    error.mockRestore();
  }
});

it("serializes cssFloat as float", async () => {
  const html = await ssr(h("div", { style: { cssFloat: "left" } }));
  expect(html).toBe('<div style="float:left"></div>');
});

it("matches hydrated float, vendor prefixes and case-sensitive custom properties", async () => {
  const style = {
    cssFloat: "left",
    msTransform: "none",
    MsFlexAlign: "center",
    WebkitTransform: "none",
    webkitLineClamp: "2",
    MozTransform: "none",
    mozAppearance: "none",
    OTransform: "none",
    "--myColor": "red",
  };
  const html = await ssr(h("div", { style }));
  expect(html).toContain(
    'style="float:left;-ms-transform:none;-ms-flex-align:center;-webkit-transform:none;-webkit-line-clamp:2;-moz-transform:none;-moz-appearance:none;-o-transform:none;--myColor:red"',
  );
  const container = document.createElement("div");
  container.innerHTML = html;
  const names = hydratedStyleNames(container.firstElementChild!);
  expect(extraHydratedStyleNames(names, style)).toEqual([]);
  expect(
    extraHydratedStyleNames(names, { ...style, cssFloat: undefined }),
  ).toEqual(["style.float"]);
});
