// @vitest-environment happy-dom
import {
  Activity,
  createElement as h,
  ErrorBoundary,
  type FigNode,
  readPromise,
  Suspense,
  useDeferredValue,
  useId,
  useState,
  useSyncExternalStore,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPortal,
  createRoot,
  flushSync,
  hydrateRoot,
  on,
} from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

const span = (text: string) => h("span", null, text);

function Wrap({ children }: { children?: FigNode }): FigNode {
  return children;
}

async function hydrate(tree: (server: boolean) => FigNode) {
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = await renderToHtml(tree(true));
  const errors: unknown[] = [];
  const root = hydrateRoot(container, tree(false), {
    onRecoverableError: (error) => errors.push(error),
  });
  return { container, errors, root };
}

// Where "nested portal" renders its inner portal.
const innerTarget = document.createElement("div");

const contents: Record<string, () => FigNode> = {
  element: () => span("portal"),
  text: () => "portal",
  "several children": () => ["a", h("b", { key: "b" }, "b"), "c"],
  "component with an element": () => h(Wrap, null, span("portal")),
  "component with text": () => h(Wrap, null, "portal"),
  "nested components": () =>
    h(Wrap, null, h("div", null, h(Wrap, null, span("deep")), "t"), "u"),
  "hidden Activity": () => h(Activity, { mode: "hidden" }, span("portal")),
  "visible Activity": () => h(Activity, { mode: "visible" }, span("portal")),
  Suspense: () => h(Suspense, { fallback: "wait" }, span("portal")),
  "nested portal": () => [
    createPortal(span("inner"), innerTarget),
    span("outer"),
  ],
};

// Each one puts the portal and its siblings in a different hydration.
const places: Record<string, (server: boolean, children: FigNode) => FigNode> =
  {
    page: (_server, children) => h("main", null, children),
    "Suspense boundary": (_server, children) =>
      h("main", null, h(Suspense, { fallback: "wait" }, children)),
    "revealed Activity": (server, children) =>
      h(
        "main",
        null,
        h(Activity, { mode: server ? "hidden" : "visible" }, children),
      ),
  };

describe("portals during hydration", () => {
  for (const [place, wrap] of Object.entries(places)) {
    it.each(Object.keys(contents))(
      `renders a portal in a ${place} without server HTML: %s`,
      async (name) => {
        const content = contents[name];
        for (const position of ["first", "last", "only"]) {
          const target = document.createElement("div");
          const tree = (server: boolean) => {
            const portal = h(
              Wrap,
              { key: "portal" },
              createPortal(content(), target),
            );
            const page = [
              h("span", { key: "a" }, "page"),
              h(Activity, { key: "b", mode: "hidden" }, span("hidden")),
              h(
                Suspense,
                { key: "c", fallback: "wait" },
                h("i", null, "later"),
              ),
            ];
            return wrap(
              server,
              position === "only"
                ? portal
                : position === "first"
                  ? [portal, ...page]
                  : [...page, portal],
            );
          };
          const { container, errors } = await hydrate(tree);
          const inside = (selector: string) =>
            container.querySelector(selector) ??
            container
              .querySelector("template")
              ?.content.querySelector(selector) ??
            null;
          const before = [inside("span"), inside("i")];
          await waitForHostTurns();

          expect(errors).toEqual([]);
          expect([inside("span"), inside("i")]).toEqual(before);
          expect(inside("span")).toBe(before[0]);
          expect(inside("i")).toBe(before[1]);
          expect(innerTarget.innerHTML).toBe(
            name === "nested portal" ? "<span>inner</span>" : "",
          );
          innerTarget.replaceChildren();

          const expected = document.createElement("div");
          createRoot(document.createElement("div")).render(
            createPortal(content(), expected),
          );
          await waitForHostTurns();
          expect(target.innerHTML).toBe(expected.innerHTML);
          expect(target.innerHTML).not.toBe("");
          innerTarget.replaceChildren();
        }
      },
    );

    it(`updates a portal and its siblings in a hydrated ${place}`, async () => {
      const target = document.createElement("div");
      let update!: (value: string) => void;
      function App(): FigNode {
        const [value, setValue] = useState("one");
        update = setValue;
        return [
          createPortal(h(Wrap, null, span(value), value), target),
          h("p", { key: "p" }, value),
        ];
      }
      const { container, errors, root } = await hydrate((server) =>
        wrap(server, h(App, null)),
      );
      await waitForHostTurns();
      flushSync(() => update("two"));

      expect(errors).toEqual([]);
      expect(target.innerHTML).toBe("<span>two</span>two");
      expect(container.querySelector("p")?.textContent).toBe("two");

      flushSync(() => root.unmount());
      expect(target.innerHTML).toBe("");
    });

    it(`keeps hydrating a ${place} after portal content suspends`, async () => {
      const target = document.createElement("div");
      let resolve!: (value: string) => void;
      const promise = new Promise<string>((done) => (resolve = done));
      const Slow = () => span(readPromise(promise));
      const { container, errors } = await hydrate((server) =>
        wrap(server, [
          createPortal(
            h(Suspense, { fallback: "wait" }, h("div", null, h(Slow, null))),
            target,
          ),
          h("p", { key: "p" }, "page"),
        ]),
      );
      const page =
        container.querySelector("p") ??
        container.querySelector("template")!.content.querySelector("p");
      await waitForHostTurns();

      expect(errors).toEqual([]);
      expect(target.textContent).toBe("wait");
      expect(container.querySelectorAll("p")).toHaveLength(1);
      expect(container.querySelector("p")).toBe(page);

      resolve("ready");
      await waitForHostTurns();
      expect(target.innerHTML).toBe("<div><span>ready</span></div>");
      expect(container.querySelector("p")).toBe(page);
    });

    it(`keeps hydrating a ${place} after portal content throws`, async () => {
      const target = document.createElement("div");
      const Broken = (): FigNode => {
        throw new Error("broken");
      };
      const { container, errors } = await hydrate((server) =>
        wrap(server, [
          createPortal(
            h(
              ErrorBoundary,
              { fallback: span("failed") },
              h("div", null, h(Broken, null)),
            ),
            target,
          ),
          h("p", { key: "p" }, "page"),
        ]),
      );
      const page =
        container.querySelector("p") ??
        container.querySelector("template")!.content.querySelector("p");
      await waitForHostTurns();

      expect(errors).toEqual([]);
      expect(target.innerHTML).toBe("<span>failed</span>");
      expect(container.querySelectorAll("p")).toHaveLength(1);
      expect(container.querySelector("p")).toBe(page);
    });
  }

  it("keeps the server HTML while portal content suspends the page", async () => {
    const target = document.createElement("div");
    let resolve!: (value: string) => void;
    const promise = new Promise<string>((done) => (resolve = done));
    const Slow = () => span(readPromise(promise));
    const { container, errors } = await hydrate(() =>
      h("main", null, createPortal(h(Slow, null), target), span("page")),
    );
    const page = container.querySelector("span");
    await waitForHostTurns();
    resolve("ready");
    await waitForHostTurns();

    expect(errors).toEqual([]);
    expect(container.querySelector("span")).toBe(page);
    expect(target.innerHTML).toBe("<span>ready</span>");
  });

  it("gives portal content ids that no server element uses", async () => {
    const target = document.createElement("div");
    const Id = () => h("i", { id: useId() });
    const { container, errors } = await hydrate(() =>
      h("main", null, createPortal(h(Id, null), target), h(Id, null)),
    );
    const serverId = container.querySelector("i")!.id;
    await waitForHostTurns();

    expect(errors).toEqual([]);
    expect(container.querySelector("i")!.id).toBe(serverId);
    expect(target.querySelector("i")!.id).not.toBe(serverId);
  });

  it.each(["textarea", "style"])(
    "renders a portal inside a %s",
    async (type) => {
      const target = document.createElement("div");
      const Id = () => h("i", { id: useId() }, "portal");
      const tree = (text: string) =>
        h("main", null, h(type, null, text, createPortal(h(Id, null), target)));
      const { container, errors } = await hydrate(() => tree("a"));
      const host = container.querySelector(type);
      await waitForHostTurns();

      expect(errors).toEqual([]);
      expect(container.querySelector(type)).toBe(host);
      expect(target.innerHTML).toMatch(/^<i id="fig-C-\w+">portal<\/i>$/);

      // The element's own text still has to match.
      const other = await hydrate((server) => tree(server ? "a" : "b"));
      await waitForHostTurns();
      expect(other.errors).toHaveLength(1);
    },
  );

  for (const [place, wrap] of Object.entries(places)) {
    it(`renders hooks in a portal in a ${place} as in a new tree`, async () => {
      const target = document.createElement("div");
      const seen: string[] = [];
      let live = "live";
      let notify = () => {};
      function Hooks(): FigNode {
        const store = useSyncExternalStore(
          (changed) => {
            notify = changed;
            return () => {};
          },
          () => live,
        );
        const deferred = useDeferredValue("final", "initial");
        seen.push(`${store} ${deferred}`);
        return h("span", null, store, " ", deferred);
      }
      const { container, errors } = await hydrate((server) =>
        wrap(server, [
          createPortal(h(Hooks, null), target),
          h("p", { key: "p" }, "page"),
        ]),
      );
      await waitForHostTurns();

      expect(errors).toEqual([]);
      expect(seen[0]).toBe("live initial");
      expect(target.textContent).toBe("live final");
      expect(container.querySelectorAll("p")).toHaveLength(1);

      live = "changed";
      flushSync(notify);
      expect(target.textContent).toBe("changed final");
    });
  }

  it("checks nesting of portal text", async () => {
    for (const type of ["main", "style"]) {
      const target = document.createElement("tbody");
      const onUncaughtError = vi.fn();
      const container = document.createElement("div");
      container.innerHTML = `<${type}></${type}>`;
      hydrateRoot(
        container,
        h(type, null, createPortal(h("tr", null, "text"), target)),
        { onUncaughtError },
      );
      await waitForHostTurns();

      expect(String(onUncaughtError.mock.calls[0]?.[0])).toContain(
        "text cannot be a child of <tr>",
      );
    }
  });

  it("bubbles events from a portal through the hydrated page", async () => {
    const target = document.createElement("div");
    document.body.append(target);
    const clicks: string[] = [];
    const log = (name: string) => on("click", () => void clicks.push(name));
    const { errors } = await hydrate(() =>
      h(
        "main",
        { mix: log("page") },
        createPortal(h("button", { mix: log("portal") }, "go"), target),
      ),
    );
    await waitForHostTurns();
    target.querySelector("button")!.click();

    expect(errors).toEqual([]);
    expect(clicks).toEqual(["portal", "page"]);
  });
});
