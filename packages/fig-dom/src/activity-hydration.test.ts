// @vitest-environment happy-dom
import { Activity, Suspense, createElement as h, readPromise } from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, expect, it } from "vitest";
import { type FigRoot, flushSync, hydrateRoot } from "./index.ts";
import { act } from "./act.ts";
import { waitForHostTurns } from "./test-utils.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.head.replaceChildren();
  document.body.replaceChildren();
});

it("hides only dehydrated Suspense content when its parent hides", async () => {
  let suspend = false;
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  function Child() {
    if (suspend) readPromise(promise);
    return "Hello";
  }
  const App = ({ mode }: { mode: "visible" | "hidden" }) =>
    h(
      "div",
      null,
      h(
        Activity,
        { mode },
        h(
          Suspense,
          { fallback: h("span", { id: "fallback" }, "Loading") },
          "Before",
          h(
            "span",
            { id: "content", style: { display: "inline-flex" } },
            h(Child, null),
          ),
          h(
            Activity,
            { mode: "visible" },
            h("span", { id: "nested" }, "Nested"),
          ),
          h("span", { id: "after-nested" }, "After nested"),
        ),
      ),
      h("span", { id: "sibling" }, "Sibling"),
    );
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.innerHTML = await renderToHtml(h(App, { mode: "visible" }));
  const sibling = container.querySelector("#sibling");
  const content = container.querySelector<HTMLElement>("#content")!;
  const text = content.previousSibling!;
  const visibleIds = () =>
    Array.from(container.querySelectorAll("span"))
      .filter((span) => {
        for (
          let n: Element | null = span;
          n && n !== container;
          n = n.parentElement
        )
          if ((n as HTMLElement).style?.display === "none") return false;
        return true;
      })
      .map((span) => span.id);
  suspend = true;
  const errors: unknown[] = [];
  const root = hydrateRoot(container, h(App, { mode: "visible" }), {
    onRecoverableError: (e: unknown) => errors.push(e),
  });
  roots.push(root);
  await waitForHostTurns(10);
  expect(visibleIds()).toEqual([
    "content",
    "nested",
    "after-nested",
    "sibling",
  ]);
  await act(() => root.render(h(App, { mode: "hidden" })));
  expect(visibleIds()).toEqual(["sibling"]);
  expect(container.querySelector("#sibling")).toBe(sibling);
  expect(text.nodeValue).toBe("");
  await act(() => root.render(h(App, { mode: "visible" })));
  expect(content.style.display).toBe("inline-flex");
  expect(text.nodeValue).toBe("Before");
  await act(() => root.render(h(App, { mode: "hidden" })));
  await act(async () => {
    resolve();
    await promise;
  });
  expect(visibleIds()).toEqual(["sibling"]);
  expect(text.nodeValue).toBe("");
  await act(() => root.render(h(App, { mode: "visible" })));
  expect(container.querySelector("#content")).toBe(content);
  expect(text.nodeValue).toBe("Before");
  expect(visibleIds()).toEqual([
    "content",
    "nested",
    "after-nested",
    "sibling",
  ]);
  expect(container.querySelector("#sibling")).toBe(sibling);
  expect(errors).toEqual([]);
});

it("keeps streamed replacements hidden while hydration is suspended", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.innerHTML =
    '<!--fig:suspense:pending:0--><template id="b-0"></template><span>Loading</span><!--/fig:suspense--><span>Sibling</span>';
  const marker = container.firstChild as Comment & { __figRetry: () => void };
  const placeholder = container.querySelector("template")!;
  const fallback = container.querySelector("span")!;
  const sibling = container.lastElementChild as HTMLElement;
  const pending = new Promise<void>(() => {});
  function Child() {
    readPromise(pending);
    return "Hello";
  }
  const app = (mode: "visible" | "hidden") => [
    h(
      Activity,
      { mode, key: "activity" },
      h(
        Suspense,
        { fallback: h("span", null, "Loading") },
        h("span", null, h(Child, null)),
      ),
    ),
    h("span", { key: "sibling" }, "Sibling"),
  ];
  const root = hydrateRoot(container, app("visible"));
  roots.push(root);
  await waitForHostTurns(10);
  await act(() => root.render(app("hidden")));
  expect(fallback.style.display).toBe("none");
  const content = document.createElement("span");
  content.textContent = "Hello";
  placeholder.remove();
  fallback.replaceWith(content);
  marker.data = "fig:suspense:completed";
  marker.__figRetry();
  expect(content.style.display).toBe("none");
  expect(container.lastElementChild).toBe(sibling);
  expect(sibling.style.display).toBe("");
  await act(() => root.render(app("visible")));
  expect(content.style.display).toBe("");
  expect(container.querySelector("span")).toBe(content);
});

it("defers a nested Activity hide until the suspended root can commit", async () => {
  let suspend = false;
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  function Child() {
    if (suspend) readPromise(promise);
    return "Hello";
  }
  const app = (mode: "visible" | "hidden") =>
    h(
      "div",
      null,
      h(
        Activity,
        { mode },
        h(
          Activity,
          { mode: "visible" },
          h("span", { id: "content" }, h(Child, null)),
        ),
      ),
      h("span", { id: "sibling" }, "Sibling"),
    );
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.innerHTML = await renderToHtml(app("visible"));
  const content = container.querySelector<HTMLElement>("#content")!;
  const sibling = container.querySelector<HTMLElement>("#sibling")!;
  suspend = true;
  const root = hydrateRoot(container, app("visible"));
  roots.push(root);
  await waitForHostTurns(10);
  await act(() => root.render(app("hidden")));
  expect(container.querySelector("#content")).toBe(content);
  expect(content.style.display).toBe("");
  expect(container.querySelector("#sibling")).toBe(sibling);
  expect(sibling.style.display).toBe("");
  await act(async () => {
    resolve();
    await promise;
  });
  // An early root update switches the uncommitted shell to client rendering.
  const committed = container.querySelector<HTMLElement>("#content")!;
  expect(committed.style.display).toBe("none");
  expect(container.querySelector<HTMLElement>("#sibling")!.style.display).toBe(
    "",
  );
  await act(() => root.render(app("visible")));
  expect(committed.style.display).toBe("");
});
