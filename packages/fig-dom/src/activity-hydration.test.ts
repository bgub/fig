// @vitest-environment happy-dom
import {
  Activity,
  createContext,
  ErrorBoundary,
  type FigNode,
  type StateSetter,
  Suspense,
  createElement as h,
  readContext,
  readPromise,
  transition,
  useId,
  useState,
  useSyncExternalStore,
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

function completePendingTab(container: HTMLElement): void {
  const marker = container.firstChild as Comment & { __figRetry?(): void };
  marker.data = "fig:suspense:completed";
  container.querySelector("template")!.remove();
  marker.__figRetry?.();
}

function gate(): { promise: Promise<string>; open(text: string): void } {
  let open!: (text: string) => void;
  const promise = new Promise<string>((resolve) => (open = resolve));
  return { promise, open };
}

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
    const text = gate();
    const renders = countRenders();
    const onRecoverableError = vi.fn();

    function Shell(): FigNode {
      renders.add();
      return h("p", null, readPromise(text.promise));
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
      completePendingTab(container);
      await waitForHostTurns();
    }
    expect(container.querySelector("p")).toBe(paragraph);
    const waiting = renders.count;
    await waitForHostTurns();
    expect(renders.count).toBe(waiting);

    text.open("shell");
    await waitForHostTurns();
    expect(container.textContent).toBe("tabshell");
    expect(container.querySelector("template")).toBe(null);
    expect(container.querySelector("p")).toBe(paragraph);
    expect(onRecoverableError).not.toHaveBeenCalled();
  },
);

it.each([
  "a Suspense boundary completes",
  "a component that has not mounted updates",
])(
  "keeps the server HTML while client recovery is suspended and %s",
  async (trigger) => {
    const container = serverRoot(`${pendingTab}<i>server</i><p>shell</p>`);
    const server = container.querySelector("i");
    const text = gate();
    let update!: StateSetter<number>;
    function Shell(): FigNode {
      const [count, setCount] = useState(0);
      update = setCount;
      return h("p", null, readPromise(text.promise), count);
    }
    const tab = h("b", null, "tab");
    const app = [
      h(Suspense, { key: "tab", fallback: tab }, tab),
      h("u", { key: "mismatch" }, "client"),
      h(Shell, { key: "shell" }),
    ];
    flushSync(
      () =>
        void roots.push(
          hydrateRoot(container, app, { onRecoverableError: () => {} }),
        ),
    );
    await waitForHostTurns();
    if (trigger === "a Suspense boundary completes")
      completePendingTab(container);
    else update(1);
    await waitForHostTurns();
    expect(container.querySelector("i")).toBe(server);

    text.open("shell");
    await waitForHostTurns();
    expect(container.innerHTML).toBe("<b>tab</b><u>client</u><p>shell0</p>");
  },
);

it("keeps the server HTML when a component of a suspended shell updates", async () => {
  const container = serverRoot("<p>shell</p>");
  const paragraph = container.querySelector("p");
  const text = gate();
  let update!: StateSetter<number>;
  function Shell(): FigNode {
    update = useState(0)[1];
    return h("p", null, readPromise(text.promise));
  }
  flushSync(() => void roots.push(hydrateRoot(container, h(Shell, null))));
  update(1);
  await waitForHostTurns();
  expect(container.querySelector("p")).toBe(paragraph);

  text.open("shell");
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<p>shell</p>");
  expect(container.querySelector("p")).toBe(paragraph);
});

it("keeps the server HTML of a suspended shell until another app is ready", async () => {
  const container = serverRoot(`${pendingTab}<p>shell</p>`);
  const paragraph = container.querySelector("p");
  const [first, second] = [gate(), gate()];
  const Shell = () => h("p", null, readPromise(first.promise));
  const Other = () => h("u", null, readPromise(second.promise));
  const tab = h("b", null, "tab");
  let root!: FigRoot;
  flushSync(() => {
    root = hydrateRoot(container, [
      h(Suspense, { key: "tab", fallback: tab }, tab),
      h(Shell, { key: "shell" }),
    ]);
    roots.push(root);
  });
  await waitForHostTurns();
  transition(() => root.render(h(Other, null)));
  await waitForHostTurns();
  completePendingTab(container);
  await waitForHostTurns();
  expect(container.querySelector("p")).toBe(paragraph);

  second.open("other");
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<u>other</u>");
});

it("shows the first app until another one is ready when its hydration yielded", async () => {
  const container = serverRoot("<i>-</i><p>shell</p>");
  const other = gate();
  function Slow(): FigNode {
    requestPaint();
    return h("i", null, "-");
  }
  const Other = () => h("u", null, readPromise(other.promise));
  const root = hydrateRoot(container, [
    h(Slow, { key: "slow" }),
    h("p", { key: "shell" }, "shell"),
  ]);
  roots.push(root);
  await waitForHostTurns(1);
  transition(() => root.render(h(Other, null)));
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<i>-</i><p>shell</p>");

  other.open("other");
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<u>other</u>");
});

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
  const text = gate();
  let reveal!: StateSetter<boolean>;
  function Content({ revealed }: { revealed: boolean }): FigNode {
    renders.add();
    return h("p", null, revealed ? readPromise(text.promise) : "old");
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

  text.open("old");
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<b>tab</b><p>old</p>");
});

it("hydrates a boundary with a revealed Activity while an update is suspended", async () => {
  const container = serverRoot(
    `<p>old</p><!--fig:suspense:completed-->${hiddenTab}<i>-</i><u>end</u><!--/fig:suspense-->`,
  );
  const tail = container.querySelector("u");
  const renders = countRenders();
  const text = gate();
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
    return [
      h("p", { key: "p" }, loading ? readPromise(text.promise) : "old"),
      content,
    ];
  }
  flushSync(() => void roots.push(hydrateRoot(container, h(App, null))));
  // Suspends before the boundary hydrates, and interrupts it when it retries.
  runWithPriority(InputContinuousLane, () => load(true));
  await waitForHostTurns();
  expect(container.innerHTML).toBe("<p>old</p><b>tab</b><i>-</i><u>end</u>");
  expect(container.querySelector("u")).toBe(tail);

  text.open("new");
  await waitForHostTurns();
  expect(container.textContent).toBe("newtab-end");
});

const text = (value: string) => h("span", { key: value }, value);
const later = new Map<string, Promise<string>>();
// Suspends once, on the server.
function Later({ id, children }: { id: string; children?: FigNode }): FigNode {
  let ready = later.get(id);
  if (ready === undefined)
    later.set(id, (ready = Promise.resolve().then(() => id)));
  readPromise(ready);
  return children;
}
const visible = (...children: FigNode[]) =>
  h(Activity, { mode: "visible" }, ...children);
const hidden = (...children: FigNode[]) =>
  h(Activity, { mode: "hidden" }, ...children);

it.each<[string, () => FigNode, string]>([
  [
    "starts a visible one",
    () => visible(hidden(text("inner")), text("after")),
    "after",
  ],
  [
    "starts several visible ones",
    () =>
      visible(visible(hidden(text("inner")), hidden(text("next")), "after")),
    "after",
  ],
  [
    "follows an empty one",
    () => [visible(null), visible(), hidden(text("inner")), text("after")],
    "after",
  ],
  [
    "is inside a boundary in a visible one",
    () =>
      visible(
        h(
          Suspense,
          { fallback: "wait" },
          visible(hidden(text("inner")), text("after")),
        ),
      ),
    "after",
  ],
  [
    "follows a component that suspends before it renders an empty one",
    () => [
      h(Later, { id: "empty" }, visible()),
      hidden(text("inner")),
      text("after"),
    ],
    "after",
  ],
  [
    "starts a visible one that suspended",
    () => visible(h(Later, { id: "full" }, hidden(text("inner"))), "after"),
    "after",
  ],
])("hydrates a hidden Activity that %s", async (_name, content, shown) => {
  const container = serverRoot(
    await renderToHtml(h("div", null, content(), h("p", null, "end"))),
  );
  const nodes = [...container.querySelectorAll("div, span, p")];
  const html = container.innerHTML;
  const onRecoverableError = vi.fn();
  roots.push(
    hydrateRoot(container, h("div", null, content(), h("p", null, "end")), {
      onRecoverableError,
    }),
  );
  await waitForHostTurns();
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect([...container.querySelectorAll("div, span, p")]).toEqual(nodes);
  expect(container.innerHTML.replace(/<!--.*?-->/g, "")).toBe(
    html.replace(/<!--.*?-->/g, ""),
  );
  expect(container.textContent).toBe(`${shown}end`);
});

// The server and client paths differ if only one side has a wrapper, such as the
// one that holds the stylesheets of a server payload.
it.each<[string, () => FigNode]>([
  ["starts a visible one", () => visible(hidden(text("inner")))],
  ["follows an empty one", () => [visible(), hidden(text("inner"))]],
  [
    "follows a component that suspends",
    () => [
      h(Later, { id: "sibling" }, h("i", null, "sibling")),
      hidden(text("inner")),
    ],
  ],
  ["follows text in a visible one", () => visible("text", hidden("inner"))],
])(
  "hydrates a hidden Activity that %s under another path",
  async (_name, content) => {
    const Wrapper = ({ children }: { children?: FigNode }) => children;
    const app = (inner: FigNode = content()) =>
      h("div", null, inner, h("p", null, "end"));
    for (const [server, client] of [
      [app(), h(Wrapper, null, app())],
      [h(Wrapper, null, app()), app()],
      [app(h(Wrapper, null, content())), app()],
    ]) {
      later.clear();
      const container = serverRoot(await renderToHtml(server));
      const template = container.querySelector("template");
      const onRecoverableError = vi.fn();
      roots.push(hydrateRoot(container, client, { onRecoverableError }));
      await waitForHostTurns();
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.querySelector("template")).toBe(template);
    }
  },
);

it("shows a hidden Activity that follows a component that suspends under another path", async () => {
  const app = (mode: "visible" | "hidden") =>
    h(
      "div",
      null,
      h(Later, { id: "shown" }, h("i", null, "sibling")),
      h(Activity, { mode }, text("inner")),
      h("p", null, "end"),
    );
  const container = serverRoot(await renderToHtml(app("hidden")));
  const inner = container.querySelector("template")!.content.firstChild;
  const onRecoverableError = vi.fn();
  const Wrapper = ({ children }: { children?: FigNode }) => children;
  roots.push(
    hydrateRoot(container, h(Wrapper, null, app("visible")), {
      onRecoverableError,
    }),
  );
  await waitForHostTurns();
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.querySelector("span")).toBe(inner);
  expect(container.textContent).toBe("siblinginnerend");
});

it("reveals a hidden Activity that starts a visible one", async () => {
  let reveal!: StateSetter<"visible" | "hidden">;
  function App(): FigNode {
    const [mode, setMode] = useState<"visible" | "hidden">("hidden");
    reveal = setMode;
    return h(
      "div",
      null,
      visible(h(Activity, { mode }, h(Id, null)), text("after")),
    );
  }
  const Id = () => h("b", { id: useId() }, "inner");
  const container = serverRoot(await renderToHtml(h(App, null)));
  const inner = container.querySelector("template")!.content.firstElementChild!;
  const { id } = inner;
  roots.push(hydrateRoot(container, h(App, null)));
  await waitForHostTurns();
  flushSync(() => reveal("visible"));
  expect(container.textContent).toBe("innerafter");
  expect(container.querySelector("b")).toBe(inner);
  expect(inner.id).toBe(id);
});

it.each<
  [
    string,
    (hide: (...children: FigNode[]) => FigNode, content: FigNode) => FigNode,
  ]
>([
  [
    "a nested hidden Activity",
    (hide, content) => hide(hide(h(Suspense, { fallback: "wait" }, content))),
  ],
  [
    "a hidden Activity in a boundary that is still streaming",
    (hide, content) => h(Suspense, { fallback: "wait" }, hide(content)),
  ],
  [
    "nested ones in a boundary that is still streaming",
    (hide, content) => h(Suspense, { fallback: "wait" }, hide(hide(content))),
  ],
])("reveals content that streamed late into %s", async (name, layout) => {
  const Mode = createContext<"visible" | "hidden">("hidden");
  const Panel = ({ children }: { children?: FigNode }) =>
    h(Activity, { mode: readContext(Mode) }, children);
  const hide = (...children: FigNode[]) =>
    h(Panel, null, ...children, text("side"));
  const app = (mode: "visible" | "hidden") =>
    h(
      Mode,
      { value: mode },
      layout(hide, h(Later, { id: name }, text("late"))),
    );
  const container = serverRoot(await renderToHtml(app("hidden")));
  for (const script of container.querySelectorAll("script")) {
    new Function(script.textContent)();
    script.remove();
  }
  const onRecoverableError = vi.fn();
  const root = hydrateRoot(container, app("hidden"), { onRecoverableError });
  roots.push(root);
  await waitForHostTurns();
  expect(container.textContent).toBe("");

  flushSync(() => root.render(app("visible")));
  await waitForHostTurns();
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.textContent).toMatch(/^late(side)+$/);
  expect(container.querySelector("template")).toBeNull();
});

it.each([
  ["an error", true],
  ["a suspension", false],
])(
  "client-renders a revealed Activity after a boundary in it catches %s",
  async (_name, throws) => {
    const never = new Promise<string>(() => {});
    const Broken = (): FigNode => {
      if (throws) throw new Error("broken");
      return readPromise(never);
    };
    for (const fallback of [null, "fallback", h("i", null, "fallback")]) {
      const app = (server: boolean) =>
        h("main", null, [
          h("p", { key: "outside" }, "outside"),
          h(
            Activity,
            { key: "activity", mode: server ? "hidden" : "visible" },
            h("p", null, "before"),
            server
              ? h("div", null, h("b", null, "server"))
              : h(
                  throws ? ErrorBoundary : Suspense,
                  { fallback },
                  h("div", null, h(Broken, null)),
                ),
            h("p", null, "after"),
          ),
        ]);
      const container = serverRoot(await renderToHtml(app(true)));
      const outside = container.querySelector("p");
      const onRecoverableError = vi.fn();
      roots.push(hydrateRoot(container, app(false), { onRecoverableError }));
      await waitForHostTurns();

      expect(onRecoverableError).toHaveBeenCalledTimes(1);
      expect(container.querySelector("p")).toBe(outside);
      expect(container.textContent).toBe(
        `outsidebefore${fallback === null ? "" : "fallback"}after`,
      );
    }
  },
);

it.each([
  ["an error in a revealed Activity", true, true],
  ["a suspension in a revealed Activity", false, true],
  ["an error", true, false],
  ["a suspension", false, false],
])(
  "discards what content claimed before a boundary catches %s",
  async (_name, throws, inActivity) => {
    const text = (value: string) => h("i", null, value);
    // The fallback, and what the client renders before it throws. All of it is
    // in the server HTML, so nothing else notices what was discarded.
    const cases: [FigNode, (broken: FigNode) => FigNode][] = [
      [text("b"), (broken) => h("div", null, text("a"), broken, text("b"))],
      [text("b"), (broken) => [text("a"), broken, text("b")]],
      [null, (broken) => [text("a"), broken]],
      [null, (broken) => h("div", null, broken)],
      ["text", (broken) => [text("a"), broken, "text"]],
    ];
    for (const [fallback, content] of cases) {
      let resolve!: (value: string) => void;
      const promise = new Promise<string>((done) => (resolve = done));
      const Broken = (): FigNode => {
        if (throws) throw new Error("broken");
        return readPromise(promise);
      };
      let show!: StateSetter<boolean>;
      const Toggle = ({ children }: { children?: FigNode }) => {
        const [shown, setShown] = useState(true);
        show = setShown;
        return shown ? children : null;
      };
      const app = (server: boolean) => {
        const part = [
          h(
            Toggle,
            { key: "toggle" },
            server
              ? content(null)
              : h(
                  throws ? ErrorBoundary : Suspense,
                  { fallback },
                  content(h(Broken, null)),
                ),
          ),
          h("p", { key: "after" }, "after"),
        ];
        const mode = server ? "hidden" : "visible";
        return h("main", null, inActivity ? h(Activity, { mode }, part) : part);
      };
      const plain = async (node: FigNode) => {
        const html = await renderToHtml(h("main", null, node));
        return html.replace(/<!--.*?-->/g, "");
      };
      const html = () => container.innerHTML.replace(/<!--.*?-->/g, "");
      const after = h("p", null, "after");
      const container = serverRoot(await renderToHtml(app(true)));
      const onRecoverableError = vi.fn();
      const onUncaughtError = vi.fn();
      roots.push(
        hydrateRoot(container, app(false), {
          onRecoverableError,
          onUncaughtError,
        }),
      );
      await waitForHostTurns();
      expect(onRecoverableError).toHaveBeenCalledTimes(1);
      expect(html()).toBe(await plain([fallback, after]));

      if (!throws) {
        resolve("ready");
        await waitForHostTurns();
        expect(html()).toBe(await plain([content("ready"), after]));
      }
      flushSync(() => show(false));
      expect(html()).toBe(await plain(after));
      expect(onUncaughtError).not.toHaveBeenCalled();
    }
  },
);

it.each([true, false])(
  "hydrates a fallback that matches the server HTML (in an Activity: %s)",
  async (inActivity) => {
    const Broken = (): FigNode => {
      throw new Error("broken");
    };
    const app = (server: boolean) => {
      const part = h(
        ErrorBoundary,
        { fallback: [h("i", { key: "i" }, "a"), h("b", { key: "b" }, "b")] },
        server ? null : h("i", null, "a"),
        h(Broken, null),
      );
      const mode = server ? "hidden" : "visible";
      return h("main", null, inActivity ? h(Activity, { mode }, part) : part);
    };
    const container = serverRoot(
      `<main>${inActivity ? "<template data-fig-activity><i>a</i><b>b</b></template>" : "<i>a</i><b>b</b>"}</main>`,
    );
    const within = inActivity
      ? container.querySelector("template")!.content
      : container;
    const nodes = [within.querySelector("i"), within.querySelector("b")];
    const onRecoverableError = vi.fn();
    roots.push(hydrateRoot(container, app(false), { onRecoverableError }));
    await waitForHostTurns();

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("<main><i>a</i><b>b</b></main>");
    expect(container.querySelector("i")).toBe(nodes[0]);
    expect(container.querySelector("b")).toBe(nodes[1]);
  },
);

it.each([null, "hidden panel"])(
  "client-renders a Suspense that suspends without a server marker (fallback: %s)",
  async (fallback) => {
    let resolve!: (value: string) => void;
    const settled = new Promise<string>((done) => (resolve = done));
    // Creates its promise in a hook, so the retry needs that hook's state.
    const Slow = (): FigNode => {
      const [promise] = useState(() => settled.then((value) => value));
      return readPromise(promise);
    };
    const panel = h(
      Activity,
      { key: "panel", mode: "hidden" },
      h("i", null, "panel"),
    );
    const container = serverRoot(
      "<main><template data-fig-activity><i>panel</i></template></main>",
    );
    const errors: string[] = [];
    const app = h(
      "main",
      null,
      h(
        Suspense,
        { fallback: fallback === null ? null : panel },
        panel,
        h(Slow, { key: "slow" }),
      ),
    );
    roots.push(
      hydrateRoot(container, app, {
        onRecoverableError: (error) => errors.push(String(error)),
      }),
    );
    await waitForHostTurns();
    resolve("ready");
    await waitForHostTurns();

    expect(errors).toEqual(["Error: Hydration mismatch: expected <Suspense>."]);
    expect(container.textContent).toBe("panelready");
  },
);

it("renders the fallback of an outer boundary when a server boundary throws", async () => {
  const Broken = ({ server }: { server: boolean }): FigNode => {
    if (server) return "server";
    throw new Error("broken");
  };
  // Has no server snapshot, so it throws if this still counts as hydrating.
  const Fallback = () =>
    h(
      "i",
      null,
      useSyncExternalStore(
        () => () => {},
        () => "fallback",
      ),
    );
  const app = (server: boolean) =>
    h(
      "main",
      null,
      h(
        ErrorBoundary,
        { fallback: h(Fallback, null) },
        h(Suspense, { fallback: "wait" }, h(Broken, { server })),
      ),
      h("p", null, "page"),
    );
  const container = serverRoot(await renderToHtml(app(true)));
  const page = container.querySelector("p");
  const onRecoverableError = vi.fn();
  roots.push(hydrateRoot(container, app(false), { onRecoverableError }));
  await waitForHostTurns();

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.innerHTML).toBe("<main><i>fallback</i><p>page</p></main>");
  expect(container.querySelector("p")).toBe(page);
});

it("keeps the page when a boundary in a hoisted element catches an error", async () => {
  const Broken = (): FigNode => {
    throw new Error("broken");
  };
  const link = { rel: "stylesheet", href: "data:text/css,hoisted" };
  const container = serverRoot("<main><p>page</p></main>");
  const page = container.querySelector("p");
  const onRecoverableError = vi.fn();
  roots.push(
    hydrateRoot(
      container,
      h(
        "main",
        null,
        h("link", link, h(ErrorBoundary, { fallback: null }, h(Broken, null))),
        h("p", null, "page"),
      ),
      { onRecoverableError },
    ),
  );
  await waitForHostTurns();

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.querySelector("p")).toBe(page);
});
