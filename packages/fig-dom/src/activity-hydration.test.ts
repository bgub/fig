// @vitest-environment happy-dom
import {
  Activity,
  type FigNode,
  type StateSetter,
  Suspense,
  createElement as h,
  readPromise,
  transition,
  useState,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, expect, it, vi } from "vitest";
import {
  InputContinuousLane,
  runWithPriority,
} from "../../fig-reconciler/src/lanes.ts";
import { requestPaint } from "../../fig-reconciler/src/scheduler.ts";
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

function serverRoot(html: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  return container;
}

const hiddenTab = '<template data-fig-activity=""><b>tab</b></template>';
const pendingTab =
  "<!--fig:suspense:pending:0--><template></template><b>tab</b><!--/fig:suspense-->";

// Throws instead of rendering forever.
function countRenders(): { count: number; add(): void } {
  return {
    count: 0,
    add() {
      if ((this.count += 1) > 100) throw new Error("Rendered forever.");
    },
  };
}

it.each([
  ["flushSync", "an Activity is revealed"],
  ["flushSync", "a Suspense boundary completes"],
  ["transition", "an Activity is revealed"],
  ["transition", "a Suspense boundary completes"],
])(
  "keeps the server HTML of a shell that suspends in %s when %s",
  async (start, trigger) => {
    const reveals = trigger === "an Activity is revealed";
    const container = serverRoot(
      `${reveals ? hiddenTab : pendingTab}<p>shell</p>`,
    );
    const paragraph = container.querySelector("p")!;
    let resolve!: (text: string) => void;
    const text = new Promise<string>((r) => (resolve = r));
    const renders = countRenders();
    const onRecoverableError = vi.fn();

    function Shell(): FigNode {
      renders.add();
      return h("p", null, readPromise(text));
    }
    function App(): FigNode {
      const tab = h("b", null, "tab");
      return [
        reveals
          ? h(Activity, { key: "tab", mode: "visible" }, tab)
          : h(Suspense, { key: "tab", fallback: tab }, tab),
        h(Shell, { key: "shell" }),
      ];
    }
    const hydrate = () =>
      void roots.push(
        hydrateRoot(container, h(App, null), { onRecoverableError }),
      );
    if (start === "flushSync") flushSync(hydrate);
    else transition(hydrate);
    await waitForHostTurns();
    if (!reveals) {
      const marker = container.firstChild as Comment & {
        __figRetry(): void;
      };
      marker.data = "fig:suspense:completed";
      container.querySelector("template")!.remove();
      marker.__figRetry();
      await waitForHostTurns();
    }
    expect(container.querySelector("p")).toBe(paragraph);
    const waiting = renders.count;
    await waitForHostTurns();
    expect(renders.count).toBe(waiting);

    resolve("shell");
    await waitForHostTurns();
    expect(container.textContent).toBe("tabshell");
    expect(container.querySelector("template")).toBe(null);
    expect(container.querySelector("p")).toBe(paragraph);
    expect(onRecoverableError).not.toHaveBeenCalled();
  },
);

it("keeps the server HTML when a transition that hydrates it yields", async () => {
  const container = serverRoot(`${hiddenTab}<i>-</i><p>shell</p>`);
  const paragraph = container.querySelector("p")!;
  const onRecoverableError = vi.fn();
  function Slow(): FigNode {
    requestPaint();
    return h("i", null, "-");
  }
  transition(
    () =>
      void roots.push(
        hydrateRoot(
          container,
          [
            h(Activity, { key: "tab", mode: "visible" }, h("b", null, "tab")),
            h(Slow, { key: "slow" }),
            h("p", { key: "shell" }, "shell"),
          ],
          { onRecoverableError },
        ),
      ),
  );
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<b>tab</b><i>-</i><p>shell</p>");
  expect(container.querySelector("p")).toBe(paragraph);
  expect(onRecoverableError).not.toHaveBeenCalled();
});

it("waits when a revealed Activity contains another one and suspends", async () => {
  const container = serverRoot(
    `<template data-fig-activity="">${hiddenTab}<p>old</p></template>`,
  );
  const renders = countRenders();
  let resolve!: (text: string) => void;
  const text = new Promise<string>((r) => (resolve = r));
  let reveal!: StateSetter<boolean>;
  function Content({ revealed }: { revealed: boolean }): FigNode {
    renders.add();
    return h("p", null, revealed ? readPromise(text) : "old");
  }
  function App(): FigNode {
    const [revealed, setRevealed] = useState(false);
    reveal = setRevealed;
    return h(
      Activity,
      { mode: revealed ? "visible" : "hidden" },
      h(Activity, { mode: "visible" }, h("b", null, "tab")),
      h(Content, { revealed }),
    );
  }
  flushSync(() => void roots.push(hydrateRoot(container, h(App, null))));
  flushSync(() => reveal(true));
  await waitForHostTurns();
  const waiting = renders.count;
  await waitForHostTurns();
  expect(renders.count).toBe(waiting);

  resolve("old");
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<b>tab</b><p>old</p>");
});

it("hydrates a boundary with a revealed Activity while an update is suspended", async () => {
  const container = serverRoot(
    `<p>old</p><!--fig:suspense:completed-->${hiddenTab}<i>-</i><u>end</u><!--/fig:suspense-->`,
  );
  const tail = container.querySelector("u");
  const renders = countRenders();
  let resolve!: (text: string) => void;
  const text = new Promise<string>((r) => (resolve = r));
  let load!: StateSetter<boolean>;
  function Slow(): FigNode {
    renders.add();
    requestPaint();
    return h("i", null, "-");
  }
  const content = h(
    Suspense,
    { key: "content", fallback: "Loading" },
    h(Activity, { mode: "visible" }, h("b", null, "tab")),
    h(Slow, null),
    h("u", null, "end"),
  );
  function App(): FigNode {
    const [loading, setLoading] = useState(false);
    load = setLoading;
    return [h("p", { key: "p" }, loading ? readPromise(text) : "old"), content];
  }
  flushSync(() => void roots.push(hydrateRoot(container, h(App, null))));
  // Suspends before the boundary hydrates, and interrupts it when it retries.
  runWithPriority(InputContinuousLane, () => load(true));
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<p>old</p><b>tab</b><i>-</i><u>end</u>");
  expect(container.querySelector("u")).toBe(tail);

  resolve("new");
  await waitForHostTurns();
  expect(container.textContent).toBe("newtab-end");
});
