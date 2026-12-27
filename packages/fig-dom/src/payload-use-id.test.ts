// @vitest-environment happy-dom

import {
  assets,
  type AwaitedFigNode,
  clientReference,
  type ElementType,
  createElement as h,
  type FigNode,
  readPromise,
  Suspense,
  stylesheet,
  title,
  useId,
} from "@bgub/fig";
import {
  createPayloadClientReferenceResolver,
  decodePayloadStream,
  type PayloadDecodeOptions,
} from "@bgub/fig/payload";
import { renderToHtml } from "@bgub/fig-server";
import { renderToPayloadStream } from "@bgub/fig-server/payload";
import { expect, it, vi } from "vitest";
import { createRoot, flushSync, hydrateRoot } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

const css = stylesheet("data:text/css,");
const Styled = ({ children }: { children?: FigNode }) => assets(css, children);
const Late = async ({ children }: { children?: FigNode }) => children;
const field = clientReference({ id: "field" });
const styledField = clientReference({ assets: [css], id: "styled-field" });

let ids: string[] = [];
function Field(): FigNode {
  const id = useId();
  ids.push(id);
  return h("input", { id });
}

const slot = clientReference<{ content: Promise<FigNode> }>({ id: "slot" });
function Slot({ content }: { content: Promise<FigNode> }): FigNode {
  return h("div", null, h(Field, null), readPromise(content));
}
interface CardData {
  badges: FigNode[];
  icon: FigNode;
  label: string;
}
const card = clientReference<{ data: Promise<CardData> }>({ id: "card" });
function Card({ data }: { data: Promise<CardData> }): FigNode {
  const { badges, icon, label } = readPromise(data);
  return h("div", null, label, icon, ...badges, h(Field, null));
}
const components: Record<string, ElementType<any>> = {
  card: Card,
  field: Field,
  "styled-field": Field,
  slot: Slot,
};
const resolve = ({ id }: { id: string }) => components[id];

const layouts: [string, () => FigNode][] = [
  ["a styled element", () => h(Styled, null, h("p", null, h(field, null)))],
  [
    "a styled list",
    () => h(Styled, null, h(field, null), h("p", null), h(field, null)),
  ],
  [
    "a styled list without a component",
    () => assets(css, [h(field, { key: "a" }), h(field, { key: "b" })]),
  ],
  [
    "a styled part that arrives late",
    () =>
      h(
        "main",
        null,
        h("p", null),
        h(
          Suspense,
          { fallback: "wait" },
          h(Late as never, null, h(Styled, null, h(field, null))),
        ),
        h(field, null),
      ),
  ],
  [
    "a styled element with a title",
    () => assets([css, title("Page")], h("p", null, h(field, null))),
  ],
  [
    "a styled async component",
    () => assets(css, h(Late as never, null, h("p", null, h(field, null)))),
  ],
  [
    "nested styled async components",
    () =>
      h(
        "main",
        null,
        h(
          (async () =>
            assets(css, h(Late as never, null, h(field, null)))) as never,
          null,
        ),
      ),
  ],
  ["a styled part that is empty", () => assets(css, null)],
  [
    "a styled part in a promise prop",
    () =>
      h(slot, {
        content: Promise.resolve(h(Styled, null, h(field, null))),
      }),
  ],
  [
    "styled parts in promised data",
    () =>
      h(card, {
        data: Promise.resolve({
          badges: [
            h(Styled, { key: "a" }, h(field, null)),
            h("em", { key: "b" }, h(field, null)),
          ],
          icon: h(Styled, null, h(field, null)),
          label: "Ada",
        }),
      }),
  ],
  [
    "a styled client component",
    () => h("p", null, h(styledField, null), h(field, null)),
  ],
];
const resolvers: [string, () => PayloadDecodeOptions][] = [
  ["a plain resolver", () => ({ resolveClientReference: resolve })],
  [
    "an async resolver",
    () => ({ resolveClientReference: (ref) => Promise.resolve(resolve(ref)) }),
  ],
  [
    "a stateful resolver",
    () => ({
      resolveClientReference: createPayloadClientReferenceResolver(resolve),
    }),
  ],
];

it.each(
  layouts.flatMap(([layout, tree]) =>
    resolvers.flatMap(([resolver, options]) =>
      [false, true].map(
        (retainAssets) =>
          [layout, resolver, retainAssets, tree, options] as const,
      ),
    ),
  ),
)(
  "keeps useId stable for %s with %s (browser retains assets: %s)",
  async (_layout, _resolver, retainAssets, tree, options) => {
    // As in an app, both sides decode the same bytes.
    const bytes = await new Response(
      renderToPayloadStream(tree()).stream,
    ).arrayBuffer();
    const decode = async (retain: boolean): Promise<AwaitedFigNode> =>
      decodePayloadStream(new Response(bytes).body!, {
        ...options(),
        retainAssets: retain,
      });
    // Beside siblings, a shifted path would collide with theirs.
    const App = ({ page }: { page: AwaitedFigNode }) =>
      h("section", null, h(Field, null), page, h(Field, null));

    ids = [];
    const container = document.createElement("div");
    container.innerHTML = await renderToHtml(
      h(App, { page: await decode(true) }),
    );
    const server = [...new Set(ids)].sort();
    expect(server).toHaveLength(container.querySelectorAll("input").length);
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.map((input) => input.id).sort()).toEqual(server);

    ids = [];
    const onRecoverableError = vi.fn();
    const root = hydrateRoot(
      container,
      h(App, { page: await decode(retainAssets) }),
      { onRecoverableError },
    );
    await waitForHostTurns();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect([...container.querySelectorAll("input")]).toEqual(inputs);
    expect([...new Set(ids)].sort()).toEqual(server);
    flushSync(() => root.unmount());
  },
);

it("keeps the page mounted when a refresh adds or drops a stylesheet", async () => {
  const decode = (node: FigNode) =>
    decodePayloadStream(renderToPayloadStream(node).stream, {
      resolveClientReference: resolve,
    });
  const container = document.createElement("div");
  const root = createRoot(container);
  const plain = h("p", null, h(field, null));
  const page = await decode(plain);
  flushSync(() => root.render(page));
  const input = container.querySelector("input");
  expect(input).not.toBeNull();

  for (const next of [h(Styled, null, plain), plain]) {
    const refreshed = await decode(next);
    flushSync(() => root.render(refreshed));
    expect(container.querySelector("input")).toBe(input);
  }
  flushSync(() => root.unmount());
});

it.each([
  ["client component", () => h("p", null, h(styledField, null))],
  [
    "part in a promise prop",
    () =>
      h(slot, { content: Promise.resolve(h(Styled, null, h(field, null))) }),
  ],
  [
    "part in promised data",
    () =>
      h(card, {
        data: Promise.resolve({
          badges: [h(Styled, { key: "a" }, h(field, null))],
          icon: h(Styled, null, h(field, null)),
          label: "Ada",
        }),
      }),
  ],
] as [string, () => FigNode][])(
  "keeps a styled %s mounted when an earlier row delivered its stylesheet",
  async (_name, tree) => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const render = async (node: FigNode) => {
      const stream = renderToPayloadStream(node).stream;
      const page = await decodePayloadStream(stream, {
        resolveClientReference: resolve,
      });
      flushSync(() => root.render(h(Suspense, { fallback: null }, page)));
      await waitForHostTurns();
    };
    await render(tree());
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.length).toBeGreaterThan(0);

    // The root declares the same stylesheet, so the part's own is left out.
    await render(assets(css, tree()));
    expect([...container.querySelectorAll("input")]).toEqual(inputs);
    flushSync(() => root.unmount());
  },
);
