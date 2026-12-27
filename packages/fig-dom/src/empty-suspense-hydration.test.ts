// @vitest-environment happy-dom

import {
  Activity,
  createElement as h,
  type FigNode,
  Suspense,
  useState,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type FigRoot, flushSync, hydrateRoot } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

const onRecoverableError = vi.fn();
let container: HTMLElement;
let root: FigRoot | undefined;

beforeEach(() => {
  onRecoverableError.mockClear();
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  if (root !== undefined) flushSync(() => root!.unmount());
  root = undefined;
  container.remove();
});

const boundary = (...children: FigNode[]) =>
  h(Suspense, { fallback: "wait" }, ...children);
const page = (content: FigNode) => h("div", null, content, h("p", null, "end"));

async function hydrate(server: FigNode, client: FigNode): Promise<Element> {
  container.innerHTML = await renderToHtml(server);
  const end = container.querySelector("p")!;
  root = hydrateRoot(container, client, { onRecoverableError });
  await waitForHostTurns();
  return end;
}

it.each<[string, FigNode]>([
  ["null", boundary(null)],
  ["no children", boundary()],
  ["an empty component", boundary(h(() => null, null))],
  ["an empty Activity", boundary(h(Activity, { mode: "visible" }))],
  ["an empty boundary", boundary(boundary(null))],
  ["several empty boundaries", [boundary(null), boundary(null)]],
])("hydrates a boundary that rendered %s", async (_name, content) => {
  const end = await hydrate(page(content), page(content));

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.querySelector("p")).toBe(end);
});

it("fills a boundary that hydrated empty", async () => {
  let show!: (value: boolean) => void;
  function Later(): FigNode {
    const [shown, setShown] = useState(false);
    show = setShown;
    return shown ? h("b", null, "new") : null;
  }
  const app = page(boundary(h(Later, null)));
  const end = await hydrate(app, app);

  flushSync(() => show(true));
  expect(container.textContent).toBe("newend");
  flushSync(() => show(false));
  expect(container.textContent).toBe("end");
  expect(container.querySelector("p")).toBe(end);
});

it.each<[string, FigNode, string]>([
  ["the server left empty", null, "newend"],
  ["after the server content", h("i", null, "old"), "oldnewend"],
])("recovers if the client adds content %s", async (_name, content, shown) => {
  await hydrate(
    page(boundary(content)),
    page(boundary(content, h("b", null, "new"))),
  );

  expect(onRecoverableError).toHaveBeenCalledOnce();
  const [error, info] = onRecoverableError.mock.calls[0];
  expect(error.message).toBe(
    "Hydration mismatch: expected <b>, but found no DOM node.",
  );
  expect(info.actual).toBe("nothing");
  expect(container.textContent).toBe(shown);
});
