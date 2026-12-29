// @vitest-environment happy-dom
import {
  Activity,
  createElement as h,
  type FigNode,
  lazy,
  readPromise,
  transition,
  useDeferredValue,
  useState,
  ViewTransition,
  type ViewTransitionEvent,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Bind,
  createPortal,
  createRoot,
  type FigRoot,
  flushSync,
  hydrateRoot,
  on,
} from "./index.ts";
import { enableViewTransitions } from "./view-transitions.ts";
import { act } from "./act.ts";
import { waitForHostTurns } from "./test-utils.ts";

enableViewTransitions();

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe("DOM hydration parity", () => {
  const b = (text: string) => h("b", null, text);
  it.each<[string, FigNode[]]>([
    ["an element that updates", [b("one"), b("two")]],
    ["the same element again", [b("one"), b("one")]],
    [
      "the text and an element",
      [["hello", b("one")], ["hello", b("two")], "hello"],
    ],
    [
      "an element before the text",
      [
        [b("one"), "hello"],
        [b("two"), "hello"],
      ],
    ],
    ["other text, then an element", ["bye", b("one"), b("two")]],
    ["nothing, then the same text", [null, "hello"]],
    ["an element, then nothing, then the same text", [b("one"), null, "hello"]],
    ["an empty string, then the same text", ["", "hello"]],
    ["an empty list item, then the same text", [[null, ""], "hello"]],
    [
      "other text, then an empty string, then the same text",
      ["bye", "", "hello"],
    ],
  ])("replaces hydrated text with %s", (_name, steps) => {
    const run = (hydrate: boolean) => {
      const container = document.createElement("div");
      document.body.append(container);
      const app = (children: FigNode) => h("p", null, children);
      // Finish hydrating first: an earlier update would render on the client.
      let root!: FigRoot;
      flushSync(() => {
        if (hydrate) {
          container.innerHTML = "<p>hello</p>";
          root = hydrateRoot(container, app("hello"));
        } else {
          root = createRoot(container);
          root.render(app("hello"));
        }
      });
      roots.push(root);
      return steps.map((children) => {
        flushSync(() => root.render(app(children)));
        return container.innerHTML;
      });
    };
    expect(run(true)).toEqual(run(false));
  });

  it.each(["textarea", "style"])(
    "restores hydrated <%s> text after an empty string",
    (type) => {
      const container = document.createElement("div");
      container.innerHTML = `<${type}>hello</${type}>`;
      let root!: FigRoot;
      flushSync(() => {
        root = hydrateRoot(container, h(type, null, "hello"));
      });
      roots.push(root);
      flushSync(() => root.render(h(type, null, "")));
      expect(container.innerHTML).toBe(`<${type}></${type}>`);
      flushSync(() => root.render(h(type, null, "hello")));
      expect(container.innerHTML).toBe(`<${type}>hello</${type}>`);
    },
  );

  it.each([
    ["after", 'hello<i data-fig-hydration-skip=""></i>'],
    ["before", '<i data-fig-hydration-skip=""></i>hello'],
    ["a separator of", "<!--,-->hello<!--,-->"],
  ])("keeps the node %s hydrated text", (_name, content) => {
    const container = document.createElement("div");
    container.innerHTML = `<p>${content}</p>`;
    const nodes = [...container.firstChild!.childNodes];
    let root!: FigRoot;
    flushSync(() => {
      root = hydrateRoot(container, h("p", null, "hello"));
    });
    roots.push(root);
    expect([...container.firstChild!.childNodes]).toEqual(nodes);
    flushSync(() => root.render(h("p", null, "bye")));
    expect([...container.firstChild!.childNodes]).toEqual(nodes);
    expect(container.innerHTML).toBe(
      `<p>${content.replace("hello", "bye")}</p>`,
    );
  });

  it("keeps the default value of a hydrated textarea with an empty child", () => {
    const container = document.createElement("div");
    container.innerHTML = "<textarea>hello</textarea>";
    flushSync(() =>
      roots.push(hydrateRoot(container, h("textarea", { value: "hello" }, ""))),
    );
    expect(container.querySelector("textarea")!.defaultValue).toBe("hello");
  });

  it("replaces hydrated text without updating unchanged props", () => {
    const container = document.createElement("div");
    container.innerHTML = '<select><option value="a">hello</option></select>';
    const app = (children: FigNode) =>
      h("select", null, h("option", { value: "a" }, children));
    let root!: FigRoot;
    flushSync(() => {
      root = hydrateRoot(container, app("hello"));
    });
    roots.push(root);
    const setAttribute = vi.spyOn(
      container.querySelector("option")!,
      "setAttribute",
    );
    flushSync(() => root.render(app(null)));
    expect(container.querySelector("option")!.textContent).toBe("");
    expect(setAttribute).not.toHaveBeenCalled();
  });

  it("keeps hydrated text when a portal joins and leaves it", () => {
    const container = document.createElement("div");
    const target = document.createElement("div");
    document.body.append(container, target);
    container.innerHTML = "<p>hello</p>";
    let root!: FigRoot;
    flushSync(() => {
      root = hydrateRoot(container, h("p", null, "hello"));
    });
    roots.push(root);
    const portal = createPortal(b("modal"), target);
    flushSync(() => root.render(h("p", null, ["hello", portal])));
    expect(container.innerHTML).toBe("<p>hello</p>");
    expect(target.innerHTML).toBe("<b>modal</b>");
    flushSync(() => root.render(h("p", null, "hello")));
    expect(container.innerHTML).toBe("<p>hello</p>");
    expect(target.innerHTML).toBe("");
  });

  for (const [name, headHtml, loaders] of [
    ["lazy content that resumes immediately", "", [() => null]],
    [
      "a lazy child replayed with existing content",
      "<title>t</title>",
      [() => h("title", null, "t")],
    ],
    ["two lazy children replayed in turn", "", [() => null, () => null]],
  ] as const) {
    it(`hydrates <body> after ${name} in <head>`, async () => {
      const gates = loaders.map(() => {
        let resolve!: () => void;
        const p = new Promise<void>((r) => (resolve = r));
        return { p, resolve };
      });
      const Lazies = loaders.map((render, i) =>
        lazy(async () => {
          await gates[i]!.p;
          return render;
        }),
      );
      const App = () =>
        h(
          "html",
          null,
          h("head", null, ...Lazies.map((L, i) => h(L, { key: i }))),
          h("body", null, h("div", null, "hello")),
        );
      document.head.innerHTML = headHtml;
      document.body.innerHTML = "<div>hello</div>";
      const serverDiv = document.body.firstChild;
      const errors: unknown[] = [];
      transition(() => {
        roots.push(
          hydrateRoot(document, h(App, null), {
            onRecoverableError: (e: unknown) => errors.push(e),
          }),
        );
      });
      for (const gate of gates) {
        await waitForHostTurns(5);
        gate.resolve();
      }
      await waitForHostTurns(20);
      expect(errors.map(String)).toEqual([]);
      expect(document.head.innerHTML).toBe(headHtml);
      expect(document.body.firstChild).toBe(serverDiv);
    });
  }

  for (const inTransition of [false, true]) {
    it(`does not spin when the shell suspends during a ${inTransition ? "transition" : "default"} hydration that spawned a deferred lane`, async () => {
      let suspendOnClient = false;
      let resolveShell!: () => void;
      let shellResolved = false;
      const shellPromise = new Promise<void>((r) => (resolveShell = r)).then(
        () => {
          shellResolved = true;
        },
      );
      let renders = 0;
      function Deferred() {
        renders++;
        if (renders > 500) throw new Error("spin");
        return h("span", null, useDeferredValue("Final", "Initial"));
      }
      function Shell() {
        if (suspendOnClient && !shellResolved) readPromise(shellPromise);
        return h("span", null, "Shell");
      }
      const App = () => h("div", null, h(Deferred, null), h(Shell, null));
      const container = document.createElement("div");
      document.body.appendChild(container);
      container.innerHTML = await renderToHtml(h(App, null));
      suspendOnClient = true;
      const hydrate = () => hydrateRoot(container, h(App, null));
      if (inTransition) transition(() => void roots.push(hydrate()));
      else roots.push(hydrate());
      await waitForHostTurns(20);
      expect(renders).toBeLessThan(20);
      resolveShell();
      await shellPromise;
      await waitForHostTurns(20);
      expect(container.textContent).toBe("FinalShell");
    });
  }

  it("dispatches non-bubbling dialog events on a hydrated dialog", async () => {
    const handlers = {
      beforetoggle: vi.fn<(event: Event) => void>(),
      toggle: vi.fn<(event: Event) => void>(),
      cancel: vi.fn<(event: Event) => void>(),
      close: vi.fn<(event: Event) => void>(),
    };
    let dialog: HTMLDialogElement | null = null;
    const bind: Bind<HTMLDialogElement> = (node) => {
      dialog = node;
    };
    const tree = h("dialog", {
      bind,
      mix: [
        on("beforetoggle", (event) => handlers.beforetoggle(event)),
        on("toggle", (event) => handlers.toggle(event)),
        on("cancel", (event) => handlers.cancel(event)),
        on("close", (event) => handlers.close(event)),
      ],
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = await renderToHtml(tree);
    await act(() => {
      roots.push(hydrateRoot(container, tree));
    });
    for (const type of Object.keys(handlers))
      dialog!.dispatchEvent(new Event(type, { bubbles: false }));
    for (const fn of Object.values(handlers))
      expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("DOM view transition parity", () => {
  type Start = (input: (() => void) | { update: () => void }) => {
    ready: Promise<void>;
    finished: Promise<void>;
    updateCallbackDone: Promise<void>;
    skipTransition(): void;
  };
  const doc = document as unknown as { startViewTransition?: Start };
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });

  function mockStart(defer: boolean) {
    const previous = doc.startViewTransition;
    const previousRect = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "getBoundingClientRect",
    )!;
    Element.prototype.getBoundingClientRect = function () {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 100,
        bottom: 50,
        width: 100,
        height: 50,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const pending: (() => void)[] = [];
    doc.startViewTransition = (input) => {
      const update = typeof input === "function" ? input : input.update;
      let done!: () => void;
      const updateCallbackDone = new Promise<void>((r) => (done = r));
      const run = () => {
        update();
        done();
      };
      if (defer) pending.push(run);
      else run();
      return {
        ready: updateCallbackDone,
        finished: updateCallbackDone,
        updateCallbackDone,
        skipTransition() {},
      };
    };
    restore = () => {
      doc.startViewTransition = previous;
      Object.defineProperty(
        Element.prototype,
        "getBoundingClientRect",
        previousRect,
      );
    };
    return { pending };
  }

  function mountVT() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    return { container, root };
  }

  it("does not drop input while a View Transition is waiting to start", async () => {
    const vt = mockStart(true);
    let setItems!: (items: string[]) => void;
    let text = "";
    function App() {
      const [items, set] = useState(["a"]);
      setItems = set;
      const [value, setValue] = useState("");
      text = value;
      return [
        h("input", {
          key: "i",
          type: "text",
          value,
          mix: on("input", (event: Event) =>
            setValue((event.target as HTMLInputElement).value),
          ),
        }),
        ...items.map((item: string) =>
          h(ViewTransition, { key: item }, h("div", null, item)),
        ),
      ];
    }
    const { container, root } = mountVT();
    await act(() => root.render(h(App, null)));
    transition(() => setItems(["a", "b"]));
    await waitForHostTurns(10);
    expect(vt.pending.length).toBe(1);
    const input = container.querySelector("input")!;
    input.focus();
    input.value = "x";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForHostTurns(10);
    for (const run of vt.pending.splice(0)) run();
    await waitForHostTurns(10);
    for (const run of vt.pending.splice(0)) run();
    await waitForHostTurns(10);
    expect(text).toBe("x");
    expect(input.value).toBe("x");
    expect(container.querySelectorAll("div").length).toBe(2);
  });

  it("fires update when an Activity inside a ViewTransition is revealed or hidden", async () => {
    mockStart(false);
    const calls: string[] = [];
    const onTransition = (event: ViewTransitionEvent) => {
      calls.push(event.phase);
      return undefined;
    };
    let setMode!: (m: "visible" | "hidden") => void;
    function Details() {
      const [mode, set] = useState<"visible" | "hidden">("hidden");
      setMode = set;
      return h(Activity, { mode }, h("div", null, "Details"));
    }
    const { root } = mountVT();
    await act(() =>
      root.render(
        h(
          ViewTransition,
          { onTransition },
          h("div", null, "Title"),
          h(Details, null),
        ),
      ),
    );
    await act(() => transition(() => setMode("visible")));
    await waitForHostTurns(10);
    expect(calls).toEqual(["update"]);
    await act(() => transition(() => setMode("hidden")));
    await waitForHostTurns(10);
    expect(calls).toEqual(["update", "update"]);
  });
});
