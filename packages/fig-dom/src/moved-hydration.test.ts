// @vitest-environment happy-dom
import {
  Activity,
  createElement as h,
  type FigNode,
  Fragment,
  readPromise,
  Suspense,
  transition,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "./act.ts";
import { type FigRoot, flushSync, hydrateRoot } from "./index.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
});

const item = (name: string) => h("b", { key: name }, name);
const page = (...children: FigNode[]) => h("main", null, ...children);

function visibleText(node: Node): string {
  if (node instanceof Text) return node.data;
  if (node instanceof HTMLTemplateElement) return "";
  return [...node.childNodes].map(visibleText).filter(Boolean).join(" ");
}

async function hydrate(app: FigNode, afterServer?: () => void) {
  const errors: unknown[] = [];
  const container = document.createElement("div");
  container.innerHTML = await renderToHtml(app);
  afterServer?.();
  let root!: FigRoot;
  await act(() => {
    root = hydrateRoot(container, app, {
      onRecoverableError: (error) => errors.push(error),
    });
  });
  roots.push(root);
  return { container, errors, root };
}

describe("a Suspense boundary that waits to hydrate", () => {
  const cases: Record<string, [from: string, to: string]> = {
    "insert before": ["a S", "a n S"],
    "insert first": ["S z", "n S z"],
    "insert after": ["S z", "S n z"],
    "move to the end": ["S a z", "a z S"],
    "move to the start": ["a z S", "S a z"],
  };
  const wrappers: Record<string, (boundary: FigNode) => FigNode> = {
    direct: (boundary) => boundary,
    "in a fragment": (boundary) =>
      h(Fragment, { key: "S" }, h("i", null, "before"), boundary),
  };

  for (const [name, [from, to]] of Object.entries(cases))
    for (const [where, wrap] of Object.entries(wrappers))
      for (const update of [flushSync, transition])
        it(`${name}, ${where}, ${update.name}`, async () => {
          let waiting = false;
          let resolve!: () => void;
          const promise = new Promise<void>((done) => (resolve = done));
          function Slow() {
            if (waiting) readPromise(promise);
            return [h("u", null, "one"), h("u", null, "two")];
          }
          const app = (order: string) =>
            page(
              ...order
                .split(" ")
                .map((key) =>
                  key === "S"
                    ? wrap(
                        h(Suspense, { key, fallback: "wait" }, h(Slow, null)),
                      )
                    : item(key),
                ),
            );
          const expected = to.replace(
            "S",
            where === "direct" ? "one two" : "before one two",
          );
          const { container, errors, root } = await hydrate(app(from), () => {
            waiting = true;
          });
          const nodes = [...container.querySelectorAll("u")];

          await act(() => update(() => root.render(app(to))));
          expect(visibleText(container)).toBe(expected);

          await act(() => resolve());
          expect(visibleText(container)).toBe(expected);
          expect([...container.querySelectorAll("u")]).toEqual(nodes);
          expect(container.innerHTML).not.toContain("<!--");
          expect(errors).toEqual([]);
        });
});

describe("a Suspense boundary that moves in the commit that hydrates it", () => {
  for (const tag of ["u", "i"])
    it(tag === "u" ? "keeps its server nodes" : "client-renders", async () => {
      const errors: unknown[] = [];
      const container = document.createElement("div");
      container.innerHTML =
        "<main><!--fig:suspense:pending:0--><template></template><u>slow</u><!--/fig:suspense--><b>a</b><b>z</b></main>";
      const main = container.querySelector("main")!;
      const marker = main.firstChild as Comment & { __figRetry(): void };
      const server = main.querySelector("u");
      const slow = h(
        Suspense,
        { key: "S", fallback: "wait" },
        h(tag, null, "slow"),
      );
      let root!: FigRoot;
      await act(() => {
        root = hydrateRoot(container, page(slow, item("a"), item("z")), {
          onRecoverableError: (error) => errors.push(error),
        });
      });
      roots.push(root);

      marker.data = "fig:suspense:completed";
      main.querySelector("template")!.remove();
      await act(() => {
        marker.__figRetry();
        root.render(page(item("a"), slow, item("z")));
      });

      expect(container.innerHTML).toBe(
        `<main><b>a</b><${tag}>slow</${tag}><b>z</b></main>`,
      );
      expect(container.querySelector("u")).toBe(tag === "u" ? server : null);
      expect(errors).toHaveLength(tag === "u" ? 0 : 1);
    });
});

it("moves waiting content with moveBefore, and each node once", async () => {
  let waiting = false;
  const promise = new Promise<void>(() => {});
  function Slow() {
    if (waiting) readPromise(promise);
    return [h("u", null, "one"), h("u", null, "two")];
  }
  const slow = h(Suspense, { key: "S", fallback: "wait" }, h(Slow, null));
  const group = (...children: FigNode[]) =>
    h(Fragment, { key: "group" }, ...children);
  const { container, root } = await hydrate(
    page(group(slow, item("a"), item("b")), item("z")),
    () => {
      waiting = true;
    },
  );
  const main = container.querySelector("main")!;
  const range = [...main.childNodes].slice(0, 4);
  const moved: Node[] = [];
  Object.defineProperty(main, "moveBefore", {
    value(node: Node, before: Node | null) {
      moved.push(node);
      main.insertBefore(node, before);
    },
  });

  await act(() =>
    root.render(page(item("z"), group(item("a"), slow, item("b")))),
  );

  expect(visibleText(container)).toBe("z a one two b");
  expect(moved.filter((node) => range.includes(node as ChildNode))).toEqual(
    range.toReversed(),
  );
});

describe("a hidden Activity that shows and moves in one update", () => {
  const panel = (mode: "hidden" | "visible", text = "panel") =>
    h(
      Activity,
      { key: "panel", mode },
      h(Suspense, { fallback: "wait" }, h("u", null, text)),
    );

  for (const update of [flushSync, transition])
    it(`shows its server content once, ${update.name}`, async () => {
      const { container, errors, root } = await hydrate(
        page(panel("hidden"), item("a")),
      );
      const content = container
        .querySelector("template")!
        .content.querySelector("u");

      update(() => root.render(page(item("a"), panel("visible"))));
      // Another update before the Suspense inside hydrates.
      if (update === flushSync)
        flushSync(() => root.render(page(item("a"), panel("visible"))));
      await act(() => {});

      expect(container.innerHTML).toBe("<main><b>a</b><u>panel</u></main>");
      expect(container.querySelector("u")).toBe(content);
      expect(errors).toEqual([]);
    });

  it("client-renders changed content at the new place", async () => {
    const { container, root } = await hydrate(
      page(panel("hidden"), item("a"), item("z")),
    );
    await act(() =>
      root.render(page(item("a"), panel("visible", "new"), item("z"))),
    );
    expect(container.innerHTML).toBe("<main><b>a</b><u>new</u><b>z</b></main>");
  });

  it("keeps the order when it moves while hidden and shows later", async () => {
    const { container, root } = await hydrate(
      page(panel("hidden"), item("a"), item("z")),
    );
    await act(() => root.render(page(item("a"), panel("hidden"), item("z"))));
    await act(() => root.render(page(item("a"), panel("visible"), item("z"))));
    expect(container.innerHTML).toBe(
      "<main><b>a</b><u>panel</u><b>z</b></main>",
    );
  });

  it("client-renders at the new place in the same commit", async () => {
    const direct = (mode: "hidden" | "visible", text: string) =>
      h(Activity, { key: "panel", mode }, h("u", null, text));
    const { container, errors, root } = await hydrate(
      page(direct("hidden", "old"), item("a"), item("z")),
    );
    await act(() =>
      root.render(page(item("a"), direct("visible", "new"), item("z"))),
    );
    expect(container.innerHTML).toBe("<main><b>a</b><u>new</u><b>z</b></main>");
    expect(errors).toHaveLength(1);
  });
});
