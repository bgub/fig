// @vitest-environment happy-dom

import {
  assets,
  type AwaitedFigNode,
  clientReference,
  createElement as h,
  type FigNode,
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
import { flushSync, hydrateRoot } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

const css = stylesheet("data:text/css,");
const Styled = ({ children }: { children?: FigNode }) => assets(css, children);
const Late = async ({ children }: { children?: FigNode }) => children;
const field = clientReference({ id: "field" });
const styledField = clientReference({ assets: [css], id: "field" });

let ids: string[] = [];
function Field(): FigNode {
  const id = useId();
  ids.push(id);
  return h("input", { id });
}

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
    "a styled client component",
    () => h("p", null, h(styledField, null), h(field, null)),
  ],
];
const resolvers: [string, () => PayloadDecodeOptions][] = [
  ["a plain resolver", () => ({ resolveClientReference: () => Field })],
  [
    "an async resolver",
    () => ({ resolveClientReference: () => Promise.resolve(Field) }),
  ],
  [
    "a stateful resolver",
    () => ({
      resolveClientReference: createPayloadClientReferenceResolver(() => Field),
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
    const App = ({ page }: { page: AwaitedFigNode }) => page;

    ids = [];
    const container = document.createElement("div");
    container.innerHTML = await renderToHtml(
      h(App, { page: await decode(true) }),
    );
    const server = [...new Set(ids)].sort();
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
