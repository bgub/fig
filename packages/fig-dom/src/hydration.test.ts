import {
  Activity,
  createElement,
  readPromise,
  Suspense,
  useSyncExternalStore,
  useId,
  useState,
  ViewTransition,
} from "@bgub/fig";
import {
  VIEW_TRANSITION_CLASS_ATTRIBUTE,
  VIEW_TRANSITION_NAME_ATTRIBUTE,
} from "@bgub/fig/internal";
import { prerender, renderToHtml } from "@bgub/fig-server";
import type { DehydratedSuspenseBoundary } from "@bgub/fig-reconciler";
import { describe, expect, it, vi } from "vitest";
import { type Bind, createRoot, flushSync, hydrateRoot, on } from "./index.ts";
import { hydrateElement } from "./props.ts";
import {
  enclosingSuspenseBoundaryStart,
  isWithinSuspenseBoundary,
} from "./suspense-markers.ts";
import {
  deferred,
  waitForHostTurns,
  FakeComment,
  FakeElement,
  FakeText,
  installFakeDocument,
} from "./test-utils.ts";
import { enableViewTransitions } from "./view-transitions.ts";
import { requestPaint } from "../../fig-reconciler/src/scheduler.ts";

installFakeDocument();

function display(node: FakeElement): string {
  return node.style.display ?? "";
}

describe("@bgub/fig-dom hydration", () => {
  it("removes hydration listeners when the root has no dehydrated Suspense boundaries", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    span.appendChild(new FakeText("Client"));
    container.appendChild(span);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("span", null, "Client"),
      ),
    );

    expect(Object.keys(container.listenerSets)).toEqual([]);
  });

  it("hydrates existing host elements without duplicating nodes", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");
    button.setAttribute("id", "server");
    button.setAttribute("data-server", "preserve");
    button.style.color = "red";
    button.style.fontWeight = "bold";
    button.appendChild(new FakeText("Client"));
    container.appendChild(button);
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "button",
          {
            mix: [on("click", () => calls.push("click"))],
            id: "client",
          },
          "Client",
        ),
      ),
    );

    expect(container.childNodes).toEqual([button]);
    expect(button.textContent).toBe("Client");
    expect(button.attributes).toEqual({
      "data-server": "preserve",
      id: "client",
    });
    expect(button.style.color).toBe("red");
    expect(button.style.fontWeight).toBe("bold");

    button.dispatch("click");
    expect(calls).toEqual(["click"]);
  });

  it("hydrates trees that render hoisted asset resources", () => {
    const container = new FakeElement("root");
    const div = new FakeElement("div");
    div.appendChild(new FakeText("Hello"));
    container.appendChild(div);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "div",
          null,
          createElement("link", {
            href: "/x.css",
            precedence: "app",
            rel: "stylesheet",
          }),
          "Hello",
        ),
      ),
    );

    // The resource fiber must not consume the hydration cursor: the server
    // emitted nothing at its position, so a match attempt would mismatch the
    // root into a client render and replace the server nodes.
    expect(container.childNodes[0]).toBe(div);
    expect(div.textContent).toBe("Hello");
  });

  it("hydrates an SVG title as an in-tree SVG element", () => {
    const container = new FakeElement("root");
    const svg = new FakeElement("svg", "http://www.w3.org/2000/svg");
    const title = new FakeElement("title", "http://www.w3.org/2000/svg");
    title.appendChild(new FakeText("Accessible icon"));
    svg.appendChild(title);
    container.appendChild(svg);
    const head = document.head as unknown as FakeElement;
    const previousHeadChildren = head.childNodes.length;

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "svg",
          null,
          createElement("title", null, "Accessible icon"),
        ),
      ),
    );

    expect(container.childNodes).toEqual([svg]);
    expect(svg.childNodes).toEqual([title]);
    expect(title.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(head.childNodes).toHaveLength(previousHeadChildren);
  });

  it("hydrates around hoisted resources with fresh children", () => {
    const container = new FakeElement("root");
    const div = new FakeElement("div");
    div.appendChild(new FakeText("Hello"));
    container.appendChild(div);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "div",
          null,
          createElement("title", null, "Page"),
          "Hello",
        ),
      ),
    );

    // The title's text child renders fresh into the adopted element instead
    // of claiming the server's "Hello" text node.
    expect(container.childNodes[0]).toBe(div);
    expect(div.textContent).toBe("Hello");
  });

  it("accepts a controlled select's server-selected option", () => {
    const container = new FakeElement("root");
    const select = new FakeElement("select");
    const optionA = new FakeElement("option");
    optionA.setAttribute("value", "a");
    const optionB = new FakeElement("option");
    optionB.setAttribute("value", "b");
    optionB.setAttribute("selected", "");
    optionB.selected = true;
    select.appendChild(optionA);
    select.appendChild(optionB);
    container.appendChild(select);
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
      flushSync(() => {
        root = hydrateRoot(
          container as unknown as Element,
          createElement(
            "select",
            { value: "b" },
            createElement("option", { value: "a" }),
            createElement("option", { value: "b" }),
          ),
        );
      });
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([]);
    expect(optionA.selected).toBe(false);
    expect(optionB.selected).toBe(true);

    flushSync(() =>
      root?.render(
        createElement(
          "select",
          { value: "a" },
          createElement("option", { value: "a" }),
          createElement("option", { value: "b" }),
        ),
      ),
    );

    expect(optionA.selected).toBe(true);
    expect(optionB.selected).toBe(false);
  });

  it("accepts server-selected options in a controlled multiple select", () => {
    const container = new FakeElement("root");
    const select = new FakeElement("select");
    select.setAttribute("multiple", "");
    select.multiple = true;
    const options = ["a", "b", "c"].map((value) => {
      const option = new FakeElement("option");
      option.setAttribute("value", value);
      if (value !== "b") {
        option.setAttribute("selected", "");
        option.selected = true;
      }
      select.appendChild(option);
      return option;
    });
    container.appendChild(select);
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement(
            "select",
            { multiple: true, value: ["a", "c"] },
            createElement("option", { value: "a" }),
            createElement("option", { value: "b" }),
            createElement("option", { value: "c" }),
          ),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([]);
    expect(options.map((option) => option.selected)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("preserves pre-hydration select changes for uncontrolled selects", () => {
    const container = new FakeElement("root");
    const select = new FakeElement("select");
    const optionA = new FakeElement("option");
    optionA.setAttribute("value", "a");
    optionA.setAttribute("selected", "");
    const optionB = new FakeElement("option");
    optionB.setAttribute("value", "b");
    select.appendChild(optionA);
    select.appendChild(optionB);
    container.appendChild(select);

    // The server rendered defaultValue "a", but the user changed the
    // selection to "b" before hydration (selects work without JS).
    optionA.selected = false;
    optionB.selected = true;
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement(
            "select",
            { defaultValue: "a" },
            createElement("option", { value: "a" }),
            createElement("option", { value: "b" }),
          ),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([]);
    expect(optionA.selected).toBe(false);
    expect(optionB.selected).toBe(true);
  });

  it("warns about a selected option that does not match the client select", () => {
    const container = new FakeElement("root");
    const select = new FakeElement("select");
    const optionA = new FakeElement("option");
    optionA.setAttribute("value", "a");
    optionA.setAttribute("selected", "");
    optionA.selected = true;
    const optionB = new FakeElement("option");
    optionB.setAttribute("value", "b");
    select.appendChild(optionA);
    select.appendChild(optionB);
    container.appendChild(select);
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement(
            "select",
            { value: "b" },
            createElement("option", { value: "a" }),
            createElement("option", { value: "b" }),
          ),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(optionA.selected).toBe(false);
    expect(optionB.selected).toBe(true);
    expect(errors).toEqual([
      "Hydration preserved extra server attributes or styles on <option>: " +
        "selected. They were preserved, so this element now differs from " +
        "a pure client render.",
    ]);
  });

  it("warns about server-only attributes preserved during hydration", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");
    button.setAttribute("data-server", "extra");
    button.setAttribute("data-fig-resource-key", "internal");
    container.appendChild(button);

    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement("button", { id: "client" }),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([
      "Hydration preserved extra server attributes or styles on <button>: " +
        "data-server. They were preserved, so this element now differs " +
        "from a pure client render.",
    ]);
  });

  it("suppresses one-level hydration warnings on host elements", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");
    button.setAttribute("data-server", "extra");
    container.appendChild(button);

    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement("button", {
            id: "client",
            suppressHydrationWarning: true,
          }),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(button.attributes["data-server"]).toBe("extra");
    expect(button.attributes.suppressHydrationWarning).toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("does not suppress hydration warnings on descendants", () => {
    const container = new FakeElement("root");
    const div = new FakeElement("div");
    const span = new FakeElement("span");
    span.setAttribute("data-server", "extra");
    div.appendChild(span);
    container.appendChild(div);

    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement(
            "div",
            { suppressHydrationWarning: true },
            createElement("span", { id: "client" }),
          ),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([
      "Hydration preserved extra server attributes or styles on <span>: " +
        "data-server. They were preserved, so this element now differs " +
        "from a pure client render.",
    ]);
  });

  it("does not warn about attributes set by a bind during hydration", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");
    container.appendChild(button);

    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    const bind: Bind = (node, signal) => {
      node.setAttribute("data-bound", "true");
      signal.addEventListener(
        "abort",
        () => node.removeAttribute("data-bound"),
        { once: true },
      );
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement("button", { bind }),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(button.attributes["data-bound"]).toBe("true");
    expect(errors).toEqual([]);
  });

  it("patches hydrated styles without deleting server-only styles", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");
    button.style.color = "red";
    button.style.fontWeight = "bold";
    container.appendChild(button);
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement("button", {
            style: { color: "blue" },
          }),
        ),
      );
    } finally {
      console.error = originalError;
    }

    expect(container.childNodes).toEqual([button]);
    expect(button.style.color).toBe("blue");
    expect(button.style.fontWeight).toBe("bold");
    expect(errors).toEqual([
      "Hydration preserved extra server attributes or styles on <button>: " +
        "style.fontWeight. They were preserved, so this element now differs " +
        "from a pure client render.",
    ]);
  });

  it("ignores streamed View Transition capture styles during hydration", () => {
    const section = new FakeElement("section");
    section.setAttribute(VIEW_TRANSITION_NAME_ATTRIBUTE, "card name");
    section.setAttribute(VIEW_TRANSITION_CLASS_ATTRIBUTE, "fade");
    section.setAttribute(
      "style",
      "view-transition-name: card\\ name; view-transition-class: fade",
    );
    section.style.viewTransitionName = "card\\ name";
    section.style.viewTransitionClass = "fade";
    const errors: string[] = [];
    const originalError = console.error;
    const originalCSS = globalThis.CSS;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };
    globalThis.CSS = {
      escape: (value) => value.replaceAll(" ", "\\ "),
    } as typeof CSS;

    try {
      hydrateElement(section as unknown as Element, {});
    } finally {
      console.error = originalError;
      globalThis.CSS = originalCSS;
    }

    expect(errors).toEqual([]);
  });

  it("still reports authored server styles beside capture styles", () => {
    const section = new FakeElement("section");
    section.setAttribute(VIEW_TRANSITION_NAME_ATTRIBUTE, "card");
    section.setAttribute(VIEW_TRANSITION_CLASS_ATTRIBUTE, "fade");
    section.setAttribute(
      "style",
      "font-weight: bold; view-transition-name: card; " +
        "view-transition-class: authored",
    );
    section.style.fontWeight = "bold";
    section.style.viewTransitionName = "card";
    section.style.viewTransitionClass = "authored";
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    };

    try {
      hydrateElement(section as unknown as Element, {});
    } finally {
      console.error = originalError;
    }

    expect(errors).toEqual([
      "Hydration preserved extra server attributes or styles on <section>: " +
        "style, style.fontWeight, style.viewTransitionClass. They were " +
        "preserved, so this element now differs from a pure client render.",
    ]);
  });

  it("keeps hydrated host text content after a same-value update", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    span.appendChild(new FakeText("Hello"));
    container.appendChild(span);
    let root: ReturnType<typeof hydrateRoot> | undefined;

    flushSync(() => {
      root = hydrateRoot(
        container as unknown as Element,
        createElement("span", null, "Hello"),
      );
    });
    flushSync(() => root?.render(createElement("span", null, "Hello")));

    expect(container.childNodes).toEqual([span]);
    expect(span.textContent).toBe("Hello");
    expect(span.childNodes).toHaveLength(1);
  });

  it("uses server external-store snapshots during hydration", async () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    span.appendChild(new FakeText("Server"));
    container.appendChild(span);
    const listeners = new Set<() => void>();
    const value = "Client";

    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };

    function App() {
      const snapshot = useSyncExternalStore(
        subscribe,
        () => value,
        () => "Server",
      );
      return createElement("span", null, snapshot);
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null)),
    );

    expect(container.childNodes).toEqual([span]);
    expect(span.textContent).toBe("Server");

    await waitForHostTurns();

    expect(container.childNodes).toEqual([span]);
    expect(span.textContent).toBe("Client");
  });

  it("generates matching ids during hydration", () => {
    const container = new FakeElement("root");
    const label = new FakeElement("label");
    const input = new FakeElement("input");
    label.setAttribute("for", "hydr-fig-0-0");
    input.setAttribute("id", "hydr-fig-0-0");
    label.appendChild(new FakeText("Name"));
    label.appendChild(input);
    container.appendChild(label);

    function Field() {
      const id = useId();

      return createElement(
        "label",
        { for: id },
        "Name",
        createElement("input", { id }),
      );
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(Field, null), {
        identifierPrefix: "hydr-",
      }),
    );

    expect(container.childNodes).toEqual([label]);
    expect(label.attributes.for).toBe("hydr-fig-0-0");
    expect(input.attributes.id).toBe("hydr-fig-0-0");
  });

  it("keeps ids stable inside selectively hydrated Suspense", async () => {
    function Field() {
      const id = useId();

      return createElement(
        "label",
        { for: id },
        "Name",
        createElement("input", { id }),
      );
    }

    const app = createElement(
      Suspense,
      { fallback: null },
      createElement(Suspense, { fallback: null }, createElement(Field, null)),
    );
    const container = containerFromHtml(await renderToHtml(app));
    const label = container.childNodes[2] as FakeElement;
    const input = label.childNodes[1] as FakeElement;
    const serverId = input.attributes.id;
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );
    await waitForHostTurns();

    expect(container.childNodes).toEqual([label]);
    expect(label.attributes.for).toBe(serverId);
    expect(input.attributes.id).toBe(serverId);
    expect(recoverable.errors).toEqual([]);
  });

  it("restores a dehydrated boundary's id path after sibling insertion", async () => {
    function Field({ label }: { label: string }) {
      const id = useId();

      return createElement(
        "label",
        { for: id },
        label,
        createElement("input", { id }),
      );
    }

    let clientId: string | null = null;
    function ClientOnly() {
      clientId = useId();
      return null;
    }

    function App({ extra = false }: { extra?: boolean }) {
      return createElement(
        "main",
        null,
        createElement(
          Suspense,
          { fallback: null, key: "first" },
          createElement(Field, { label: "First" }),
        ),
        extra ? createElement(ClientOnly, { key: "extra" }) : null,
        createElement(
          Suspense,
          { fallback: null, key: "second" },
          createElement(Field, { label: "Second" }),
        ),
      );
    }

    const container = containerFromHtml(
      await renderToHtml(createElement(App, null)),
    );
    const main = container.childNodes[0] as FakeElement;
    const firstLabel = main.childNodes[1] as FakeElement;
    const secondLabel = main.childNodes[4] as FakeElement;
    const secondInput = secondLabel.childNodes[1] as FakeElement;
    const serverId = secondInput.attributes.id;
    const recoverable = captureRecoverableErrors();
    let root: ReturnType<typeof hydrateRoot> | null = null;

    flushSync(() => {
      root = hydrateRoot(container as unknown as Element, createElement(App), {
        onRecoverableError: recoverable.capture,
      });
    });
    flushSync(() => root?.render(createElement(App, { extra: true })));
    await waitForHostTurns();

    expect(main.childNodes).toEqual([firstLabel, secondLabel]);
    expect(clientId).toBe("fig-C-0");
    expect(secondInput.attributes.id).toBe(serverId);
    expect(recoverable.errors).toEqual([]);
  });

  it("restores a shifted boundary's id path after hydration suspends", async () => {
    const pending = deferred<string>();
    let clientId: string | null = null;
    let hydratedId: string | null = null;

    function ClientOnly() {
      clientId = useId();
      return null;
    }

    function Field({ value }: { value: string | Promise<string> }) {
      const id = useId();
      hydratedId = id;
      const label = typeof value === "string" ? value : readPromise(value);

      return createElement(
        "label",
        { for: id },
        label,
        createElement("input", { id }),
      );
    }

    function App({
      extra = false,
      value,
    }: {
      extra?: boolean;
      value: string | Promise<string>;
    }) {
      return createElement(
        "main",
        null,
        extra ? createElement(ClientOnly, { key: "extra" }) : null,
        createElement(
          Suspense,
          { fallback: null, key: "field" },
          createElement(Field, { value }),
        ),
      );
    }

    const container = containerFromHtml(
      await renderToHtml(createElement(App, { value: "Name" })),
    );
    const main = container.childNodes[0] as FakeElement;
    const label = main.childNodes[1] as FakeElement;
    const input = label.childNodes[1] as FakeElement;
    const serverId = input.attributes.id;
    const recoverable = captureRecoverableErrors();
    let root: ReturnType<typeof hydrateRoot> | null = null;

    flushSync(() => {
      root = hydrateRoot(
        container as unknown as Element,
        createElement(App, { value: pending.promise }),
        { onRecoverableError: recoverable.capture },
      );
    });
    await waitForHostTurns();

    expect(input.attributes.id).toBe(serverId);
    expect(hydratedId).toBe(serverId);

    flushSync(() =>
      root?.render(createElement(App, { extra: true, value: pending.promise })),
    );
    pending.resolve("Name");
    await waitForHostTurns();

    expect(main.childNodes).toEqual([label]);
    expect(clientId).toBe("fig-C-0");
    expect(hydratedId).toBe(serverId);
    expect(label.attributes.for).toBe(serverId);
    expect(input.attributes.id).toBe(serverId);
    expect(recoverable.errors).toEqual([]);
  });

  it("runs binds for hydrated host elements", () => {
    const container = new FakeElement("root");
    const input = new FakeElement("input");
    const calls: Array<[FakeElement, AbortSignal]> = [];
    const bind: Bind = (node, signal) => {
      calls.push([node as unknown as FakeElement, signal]);
    };
    container.appendChild(input);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("input", {
          bind,
        }),
      ),
    );

    expect(container.childNodes).toEqual([input]);
    // First-time binds strict-run twice in development.
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toBe(input);
    expect(calls[0][1].aborted).toBe(true);
    expect(calls[1][0]).toBe(input);
    expect(calls[1][1].aborted).toBe(false);
  });

  // These cases build the container by PARSING real server output, so the
  // browser's text-node merging is exercised: adjacent text from different
  // fibers reads back as one DOM text node unless the server separates it.

  it("hydrates parsed server output where text meets component text", async () => {
    function Name() {
      return "Ben";
    }

    const app = createElement("div", null, "Hi ", createElement(Name, null));
    const container = containerFromHtml(await renderToHtml(app));
    const server = container.childNodes[0];
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    // The server DOM was claimed, not wiped and client re-rendered.
    expect(container.childNodes[0]).toBe(server);
    expect(container.textContent).toBe("Hi Ben");
  });

  it("hydrates parsed server output around a component that renders nothing", async () => {
    function Nothing() {
      return null;
    }

    const app = createElement(
      "div",
      null,
      "a",
      createElement(Nothing, null),
      "b",
    );
    const container = containerFromHtml(await renderToHtml(app));
    const server = container.childNodes[0];
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    expect(container.childNodes[0]).toBe(server);
    expect(container.textContent).toBe("ab");
  });

  it("hydrates parsed server output with text seams beside Suspense", async () => {
    function Name() {
      return "Ben";
    }

    const app = [
      "Hi ",
      createElement(Name, null),
      createElement(
        Suspense,
        { fallback: "Loading" },
        createElement("p", null, "Content"),
      ),
      "After",
    ];
    const { html } = await prerender(app);
    const container = containerFromHtml(html);
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );
    // Cursor skipping must not swallow the boundary's own marker comments.
    await waitForHostTurns();

    expect(recoverable.errors).toEqual([]);
    expect(container.textContent).toBe("Hi BenContentAfter");
  });

  it("hydrates parsed single-text content without separators", async () => {
    const app = createElement("div", null, "only");
    const html = await renderToHtml(app);
    expect(html).toBe("<div>only</div>");

    const container = containerFromHtml(html);
    const server = container.childNodes[0];
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    expect(container.childNodes[0]).toBe(server);
    expect(container.textContent).toBe("only");
  });

  it("hydrates nested empty text children without recovering the root", async () => {
    const app = createElement(
      "pre",
      null,
      createElement(
        "code",
        null,
        createElement("span", { class: "token" }, ""),
      ),
    );
    const html = await renderToHtml(app);
    expect(html).toBe('<pre><code><span class="token"></span></code></pre>');

    const container = containerFromHtml(html);
    const server = container.childNodes[0];
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    expect(container.childNodes[0]).toBe(server);
  });

  it("hydrates text seams around a fulfilled promise child", async () => {
    const child = Promise.resolve("middle");
    const app = createElement(
      Suspense,
      { fallback: "Loading" },
      createElement("div", null, "before", child, "after"),
    );
    const result = await prerender(app);
    expect(result.html).toBe(
      "<!--fig:suspense:completed--><div>before<!--,-->middle<!--,-->after</div><!--/fig:suspense-->",
    );

    const container = containerFromHtml(result.html);
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    expect(container.textContent).toBe("beforemiddleafter");
  });

  it("keeps useId paths stable after an empty promise child", async () => {
    const pending = deferred<null>();
    const ids: string[] = [];

    function IdentifiedChild() {
      const id = useId();
      ids.push(id);
      return createElement("span", { id }, "child");
    }

    const app = createElement(
      "div",
      null,
      pending.promise,
      createElement(IdentifiedChild, null),
    );
    const rendering = prerender(app);
    await Promise.resolve();
    pending.resolve(null);

    const { html } = await rendering;
    const container = containerFromHtml(html);
    const serverId = (
      (container.childNodes[0] as FakeElement).childNodes[0] as FakeElement
    ).attributes.id;
    ids.length = 0;
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(container as unknown as Element, app, {
        onRecoverableError: recoverable.capture,
      }),
    );

    expect(recoverable.errors).toEqual([]);
    expect(ids).not.toHaveLength(0);
    expect(ids.every((id) => id === serverId)).toBe(true);
  });

  it("hydrates component children followed by host siblings", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    const paragraph = new FakeElement("p");

    span.appendChild(new FakeText("Component"));
    paragraph.appendChild(new FakeText("Sibling"));
    container.appendChild(span);
    container.appendChild(paragraph);

    function Label() {
      return createElement("span", null, "Component");
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, [
        createElement(Label, null),
        createElement("p", null, "Sibling"),
      ]),
    );

    expect(container.childNodes).toEqual([span, paragraph]);
    expect(container.textContent).toBe("ComponentSibling");
  });

  it("selectively hydrates completed Suspense boundaries on interaction", () => {
    const {
      container,
      content: button,
      end,
      start,
    } = suspenseDom("completed", "button", "Client");
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
      ),
    );

    expect(container.childNodes).toEqual([start, button, end]);
    expect(button.textContent).toBe("Client");

    button.dispatch("click");

    expect(container.childNodes).toEqual([button]);
    expect(button.textContent).toBe("Client");
    expect(calls).toEqual(["click"]);
  });

  it("hydrates completed Suspense boundaries in background work", async () => {
    const { container, content: button } = suspenseDom(
      "completed",
      "button",
      "Client",
    );
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
      ),
    );

    expect(container.listenerSets.mousemove).toHaveLength(1);

    await waitForHostTurns();

    expect(container.listenerSets.mousemove).toBeUndefined();
    expect(container.childNodes).toEqual([button]);
    expect(button.textContent).toBe("Client");

    button.dispatch("click");
    expect(calls).toEqual(["click"]);
  });

  it("restarts interrupted completed Suspense hydration without root DOM loss", async () => {
    const shell = element("span", "Shell 0");
    const {
      content: button,
      end,
      start,
    } = suspenseDom("completed", "button", "Client");
    const container = new FakeElement("root");
    const recoverable = captureRecoverableErrors();
    let setShell: ((updater: (count: number) => number) => void) | null = null;
    let shouldYield = false;
    let resolveFlushed: () => void = () => undefined;
    const flushed = new Promise<void>((resolve) => {
      resolveFlushed = resolve;
    });

    container.appendChild(shell);
    container.appendChild(start);
    container.appendChild(button);
    container.appendChild(end);

    function Yielding() {
      if (shouldYield) {
        shouldYield = false;
        requestPaint();
        queueMicrotask(() => {
          flushSync(() => setShell?.((count) => count + 1));
          resolveFlushed();
        });
      }
      return null;
    }

    function App() {
      const [count, setCount] = useState(0);
      setShell = setCount;
      return [
        createElement("span", null, `Shell ${count}`),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(
            "button",
            null,
            createElement(Yielding, null),
            "Client",
          ),
        ),
      ];
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null), {
        onRecoverableError: recoverable.capture,
      }),
    );

    shouldYield = true;
    await flushed;
    await waitForHostTurns();

    expect(container.textContent).toBe("Shell 1Client");
    expect(recoverable.messages()).toEqual([]);
  });

  it("preserves hydrated Suspense primary content across re-suspension", async () => {
    const { container, content: button } = suspenseDom(
      "completed",
      "button",
      "PONE",
    );
    button.textContent = "";
    button.appendChild(new FakeText("P"));
    button.appendChild(new FakeText("ONE"));
    let setGate: ((value: string | Promise<string>) => void) | null = null;

    function Slow({ value }: { value: string | Promise<string> }) {
      return typeof value === "string" ? value : readPromise(value);
    }

    function App() {
      const [gate, set] = useState<string | Promise<string>>("ONE");
      setGate = set;
      return createElement(
        Suspense,
        { fallback: createElement("span", null, "Loading") },
        createElement(
          "button",
          null,
          "P",
          createElement(Slow, { value: gate }),
        ),
      );
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null)),
    );

    await waitForHostTurns();
    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).toBe(button);
    expect(button.textContent).toBe("PONE");

    const second = deferred<string>();
    flushSync(() => setGate?.(second.promise));

    const fallback = container.childNodes[1] as FakeElement;
    expect(container.childNodes).toEqual([button, fallback]);
    expect(display(button)).toBe("none");
    expect(fallback.textContent).toBe("Loading");

    second.resolve("TWO");
    await waitForHostTurns();
    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).toBe(button);
    expect(display(button)).toBe("");
    expect(button.textContent).toBe("PTWO");
  });

  it("keeps completed Suspense boundaries dehydrated when hydration suspends", async () => {
    const { container, content, end, start } = suspenseDom(
      "completed",
      "button",
      "Server",
    );
    let resolve: (value: string) => void = () => undefined;
    const promise = new Promise<string>((done) => {
      resolve = done;
    });
    const errors: string[] = [];

    function Content() {
      return createElement("button", null, readPromise(promise));
    }

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(Content, null),
        ),
        {
          onRecoverableError(error) {
            errors.push((error as Error).message);
          },
        },
      ),
    );

    await waitForHostTurns();

    expect(container.childNodes).toEqual([start, content, end]);
    expect(content.textContent).toBe("Server");
    expect(errors).toEqual([]);

    resolve("Server");
    await waitForHostTurns();

    expect(container.childNodes).toEqual([content]);
    expect(content.textContent).toBe("Server");
    expect(errors).toEqual([]);
  });

  it("does not animate ViewTransition boundaries hydrated by a retry", async () => {
    enableViewTransitions();
    const { container, content } = suspenseDom("completed", "button", "Server");
    let resolve: (value: string) => void = () => undefined;
    const promise = new Promise<string>((done) => {
      resolve = done;
    });
    let starts = 0;
    // Retries ride retry lanes, which are view-transition eligible so client
    // reveals animate — but a retry that finishes HYDRATION adopts pixels
    // that are already on screen and must not play an enter animation.
    (
      document as unknown as {
        startViewTransition?: (update: () => void) => {
          finished: Promise<unknown>;
          ready: Promise<unknown>;
        };
      }
    ).startViewTransition = (update) => {
      starts += 1;
      update();
      return { finished: Promise.resolve(), ready: Promise.resolve() };
    };

    function Content() {
      const value = readPromise(promise);
      return createElement(
        ViewTransition,
        { enter: "reveal", name: "card" },
        createElement("button", null, value),
      );
    }

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(Content, null),
        ),
      ),
    );

    await waitForHostTurns();
    resolve("Server");
    await waitForHostTurns();

    expect(container.textContent).toBe("Server");
    expect(content.textContent).toBe("Server");
    expect(starts).toBe(0);
  });

  it("keeps pending Suspense boundaries dehydrated when interaction selects them", () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "button", "Loading");

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement("button", null, "Client"),
        ),
      ),
    );

    fallback.dispatch("click");

    expect(container.childNodes).toEqual([start, placeholder, fallback, end]);
    expect(container.textContent).toBe("Loading");
  });

  it("keeps pending Suspense boundaries dehydrated when continuous events select them", async () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "button", "Loading");

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement("button", null, "Client"),
        ),
      ),
    );

    fallback.dispatch("mousemove");
    await waitForHostTurns();

    expect(container.listenerSets.mousemove).toHaveLength(1);
    expect(container.childNodes).toEqual([start, placeholder, fallback, end]);
    expect(container.textContent).toBe("Loading");
  });

  it("replays blocked clicks after pending Suspense boundaries hydrate", async () => {
    const boundary = suspenseDom("pending", "button", "Loading");
    const container = new FakeElement("root");
    const parent = new FakeElement("section");
    const calls: string[] = [];

    container.appendChild(parent);
    parent.appendChild(boundary.start);
    if (boundary.placeholder !== null) parent.appendChild(boundary.placeholder);
    parent.appendChild(boundary.content);
    parent.appendChild(boundary.end);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "section",
          { mix: [on("click", () => calls.push("parent"))] },
          createElement(
            Suspense,
            { fallback: createElement("button", null, "Loading") },
            createElement(
              "button",
              {
                mix: [
                  on("click", (event) => {
                    calls.push(
                      `child:${(event.currentTarget as unknown as FakeElement).tagName}`,
                    );
                    event.stopPropagation();
                  }),
                ],
              },
              "Client",
            ),
          ),
        ),
      ),
    );

    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    completePendingBoundary(parent, boundary);

    await waitForHostTurns();

    expect(parent.childNodes).toEqual([boundary.content]);
    expect(boundary.content.textContent).toBe("Client");
    expect(calls).toEqual(["child:button"]);
  });

  it("resolves the targeted boundary without scanning unrelated dehydrated boundaries", async () => {
    const first = suspenseDom("pending", "span", "First loading");
    const second = suspenseDom("pending", "button", "Second loading");
    second.start.data = "fig:suspense:pending:1";
    const container = new FakeElement("root");
    const parent = new FakeElement("section");
    const calls: string[] = [];

    container.appendChild(parent);
    for (const boundary of [first, second]) {
      parent.appendChild(boundary.start);
      if (boundary.placeholder !== null) {
        parent.appendChild(boundary.placeholder);
      }
      parent.appendChild(boundary.content);
      parent.appendChild(boundary.end);
    }

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "section",
          null,
          createElement(
            Suspense,
            { fallback: createElement("span", null, "First loading") },
            createElement("span", null, "First done"),
          ),
          createElement(
            Suspense,
            { fallback: createElement("button", null, "Second loading") },
            createElement(
              "button",
              { mix: [on("click", () => calls.push("second"))] },
              "Second done",
            ),
          ),
        ),
      ),
    );

    // Blocked-boundary lookup walks the markers around the target; reading
    // an unrelated boundary's children means it regressed to tree scanning.
    let firstContentReads = 0;
    const firstContentChildren = first.content.childNodes;
    Object.defineProperty(first.content, "childNodes", {
      configurable: true,
      get() {
        firstContentReads += 1;
        return firstContentChildren;
      },
    });

    second.content.dispatch("click");
    expect(calls).toEqual([]);

    second.content.textContent = "Second done";
    completePendingBoundary(parent, second);

    await waitForHostTurns();

    expect(calls).toEqual(["second"]);
    expect(firstContentReads).toBe(0);
    // The untargeted boundary is untouched and still dehydrated.
    expect(parent.childNodes.slice(0, 3)).toEqual([
      first.start,
      first.placeholder,
      first.content,
    ]);
  });

  it("replays blocked clicks when a completed pending boundary preserves the fallback target", async () => {
    const boundary = suspenseDom("pending", "button", "Pending target");
    const container = new FakeElement("root");
    const parent = new FakeElement("section");
    const calls: string[] = [];

    container.appendChild(parent);
    parent.appendChild(boundary.start);
    if (boundary.placeholder !== null) parent.appendChild(boundary.placeholder);
    parent.appendChild(boundary.content);
    parent.appendChild(boundary.end);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "section",
          { mix: [on("click", () => calls.push("parent"))] },
          createElement(
            Suspense,
            { fallback: createElement("button", null, "Pending target") },
            createElement(
              "button",
              {
                mix: [
                  on("click", (event) => {
                    calls.push("child");
                    event.stopPropagation();
                  }),
                ],
              },
              "Hydrated target",
            ),
          ),
        ),
      ),
    );

    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    completePendingBoundary(parent, boundary);

    await waitForHostTurns();

    expect(parent.childNodes).toEqual([boundary.content]);
    expect(boundary.content.textContent).toBe("Hydrated target");
    expect(calls).toEqual(["child"]);
  });

  it("resolves selective hydration per root for nested hydrated roots", async () => {
    const outerContainer = new FakeElement("root");
    const section = new FakeElement("section");
    section.appendChild(new FakeText("Outer"));
    outerContainer.appendChild(section);
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        outerContainer as unknown as Element,
        createElement("section", null, "Outer"),
      ),
    );

    // A nested app hydrates later inside the outer root's DOM.
    const innerContainer = new FakeElement("div");
    const boundary = suspenseDom("pending", "button", "Loading");
    outerContainer.appendChild(innerContainer);
    innerContainer.appendChild(boundary.start);
    if (boundary.placeholder !== null) {
      innerContainer.appendChild(boundary.placeholder);
    }
    innerContainer.appendChild(boundary.content);
    innerContainer.appendChild(boundary.end);

    flushSync(() =>
      hydrateRoot(
        innerContainer as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("inner"))] },
            "Client",
          ),
        ),
      ),
    );

    // The outer root's capture listener sees the click first and resolves
    // "none" against its own tree; that must not shadow the inner root's
    // "blocked" decision for the same native event.
    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    completePendingBoundary(innerContainer, boundary);
    await waitForHostTurns();

    expect(calls).toEqual(["inner"]);
  });

  it("tears down hydration listeners and queued events on unmount", () => {
    const boundary = suspenseDom("pending", "button", "Loading");
    const container = new FakeElement("root");
    const calls: string[] = [];

    container.appendChild(boundary.start);
    if (boundary.placeholder !== null) {
      container.appendChild(boundary.placeholder);
    }
    container.appendChild(boundary.content);
    container.appendChild(boundary.end);

    let root: ReturnType<typeof hydrateRoot> | undefined;
    flushSync(() => {
      root = hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
      );
    });

    expect(Object.keys(container.listenerSets)).not.toHaveLength(0);

    // Blocked by the pending boundary: the click queues for replay.
    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    root?.unmount();

    // Every root listener (hydration capture listeners and delegated slot
    // listeners) is removed with the root.
    expect(Object.keys(container.listenerSets)).toHaveLength(0);
  });

  it("replays queued events in input order within a root", async () => {
    const first = suspenseDom("pending", "button", "LoadingA");
    const second = suspenseDom("pending", "button", "LoadingB");
    second.start.data = "fig:suspense:pending:1";
    const container = new FakeElement("root");
    const calls: string[] = [];

    for (const boundary of [first, second]) {
      container.appendChild(boundary.start);
      if (boundary.placeholder !== null) {
        container.appendChild(boundary.placeholder);
      }
      container.appendChild(boundary.content);
      container.appendChild(boundary.end);
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, [
        createElement(
          Suspense,
          { fallback: createElement("button", null, "LoadingA"), key: "a" },
          createElement(
            "button",
            { mix: [on("keydown", () => calls.push("keydown"))] },
            "ClientA",
          ),
        ),
        createElement(
          Suspense,
          { fallback: createElement("button", null, "LoadingB"), key: "b" },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
      ]),
    );

    first.content.dispatch("keydown");
    second.content.dispatch("click");
    expect(calls).toEqual([]);

    // The second boundary completes first: its click must wait for the
    // still-blocked keydown so replayed input keeps its order.
    second.content.textContent = "Client";
    completePendingBoundary(container, second);
    await waitForHostTurns();
    expect(calls).toEqual([]);

    first.content.textContent = "ClientA";
    completePendingBoundary(container, first);
    await waitForHostTurns();
    expect(calls).toEqual(["keydown", "click"]);
  });

  it("replays events despite third-party propagation state", async () => {
    const boundary = suspenseDom("pending", "button", "Loading");
    const container = new FakeElement("root");
    const calls: string[] = [];

    container.appendChild(boundary.start);
    if (boundary.placeholder !== null) {
      container.appendChild(boundary.placeholder);
    }
    container.appendChild(boundary.content);
    container.appendChild(boundary.end);

    // A non-Fig listener stops propagation during the original (blocked)
    // dispatch, leaving cancelBubble set on the spent native event.
    boundary.content.addEventListener("click", (event) =>
      event.stopPropagation(),
    );

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement(
            "button",
            {
              mix: [
                on("click", (event) =>
                  calls.push(`replayed:${event.cancelBubble}`),
                ),
              ],
            },
            "Client",
          ),
        ),
      ),
    );

    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    completePendingBoundary(container, boundary);
    await waitForHostTurns();

    // The replay tracks its own propagation state: the stale cancelBubble
    // must not drop the replayed handlers, and handler-visible reads of
    // event.cancelBubble must reflect the replay, not the spent dispatch.
    expect(calls).toEqual(["replayed:false"]);
  });

  it("reports replayed handler errors without aborting remaining phases or queued events", async () => {
    const first = suspenseDom("pending", "button", "LoadingA");
    const second = suspenseDom("pending", "button", "LoadingB");
    second.start.data = "fig:suspense:pending:1";
    const container = new FakeElement("root");
    const error = new Error("Replay handler failed");
    const report = vi.fn();
    const calls: string[] = [];

    for (const boundary of [first, second]) {
      container.appendChild(boundary.start);
      if (boundary.placeholder !== null) {
        container.appendChild(boundary.placeholder);
      }
      container.appendChild(boundary.content);
      container.appendChild(boundary.end);
    }

    vi.stubGlobal("reportError", report);
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      root = flushSync(() =>
        hydrateRoot(container as unknown as Element, [
          createElement(
            Suspense,
            { fallback: createElement("button", null, "LoadingA"), key: "a" },
            createElement(
              "button",
              {
                mix: [
                  on(
                    "click",
                    () => {
                      throw error;
                    },
                    { capture: true },
                  ),
                  on("click", () => calls.push("first:bubble")),
                ],
              },
              "ClientA",
            ),
          ),
          createElement(
            Suspense,
            { fallback: createElement("button", null, "LoadingB"), key: "b" },
            createElement(
              "button",
              { mix: [on("click", () => calls.push("second:click"))] },
              "ClientB",
            ),
          ),
        ]),
      );

      first.content.dispatch("click");
      second.content.dispatch("click");
      expect(calls).toEqual([]);

      first.content.textContent = "ClientA";
      completePendingBoundary(container, first);
      second.content.textContent = "ClientB";
      completePendingBoundary(container, second);
      await waitForHostTurns();

      expect(report).toHaveBeenCalledExactlyOnceWith(error);
      expect(calls).toEqual(["first:bubble", "second:click"]);
    } finally {
      flushSync(() => root?.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("honors legacy cancelBubble assignment during replay", async () => {
    const boundary = suspenseDom("pending", "button", "Loading");
    const container = new FakeElement("root");
    const parent = new FakeElement("section");
    const calls: string[] = [];

    container.appendChild(parent);
    parent.appendChild(boundary.start);
    if (boundary.placeholder !== null) {
      parent.appendChild(boundary.placeholder);
    }
    parent.appendChild(boundary.content);
    parent.appendChild(boundary.end);

    // Stale propagation state from before the event was queued.
    boundary.content.addEventListener("click", (event) =>
      event.stopPropagation(),
    );

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "section",
          { mix: [on("click", () => calls.push("parent"))] },
          createElement(
            Suspense,
            { fallback: createElement("button", null, "Loading") },
            createElement(
              "button",
              {
                mix: [
                  on("click", (event) => {
                    calls.push("child");
                    // Legacy property assignment must stop the parent even
                    // though the spent event's cancelBubble is already true.
                    event.cancelBubble = true;
                  }),
                ],
              },
              "Client",
            ),
          ),
        ),
      ),
    );

    boundary.content.dispatch("click");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    completePendingBoundary(parent, boundary);
    await waitForHostTurns();

    expect(calls).toEqual(["child"]);
  });

  it("does not replay hydrate-only events after pending Suspense hydrates", async () => {
    const boundary = suspenseDom("pending", "textarea", "Loading");
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        boundary.container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("textarea", null, "Loading") },
          createElement(
            "textarea",
            { mix: [on("input", () => calls.push("input"))] },
            "Client",
          ),
        ),
      ),
    );

    boundary.content.dispatch("input");
    expect(calls).toEqual([]);

    boundary.content.textContent = "Client";
    completePendingBoundary(boundary.container, boundary);

    await waitForHostTurns();

    expect(boundary.container.childNodes).toEqual([boundary.content]);
    expect(boundary.content.textContent).toBe("Client");
    expect(calls).toEqual([]);
  });

  it("hydrates pending Suspense boundaries after the server completes them", async () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "button", "Loading");
    const calls: string[] = [];

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
      ),
    );

    fallback.dispatch("click");

    const serverContent = element("button", "Client");
    if (placeholder === null) throw new Error("Expected pending placeholder.");
    start.data = "fig:suspense:completed";
    container.removeChild(placeholder);
    container.removeChild(fallback);
    container.insertBefore(serverContent, end);
    (start as RetriableFakeComment).__figRetry?.();

    await waitForHostTurns();

    expect(container.childNodes).toEqual([serverContent]);
    expect(serverContent.textContent).toBe("Client");
    expect(calls).toEqual([]);

    serverContent.dispatch("click");

    expect(calls).toEqual(["click"]);
  });

  it("client-renders server-recovered Suspense boundaries in background work", async () => {
    const {
      container,
      content: fallback,
      placeholder,
    } = suspenseDom("client-rendered", "button", "Loading");
    const calls: string[] = [];
    const recoverable = captureRecoverableErrors();
    if (placeholder === null) throw new Error("Expected client placeholder.");
    placeholder.dataset.dgst = "digest-1";
    placeholder.dataset.msg = "Server failed";

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement(
            "button",
            { mix: [on("click", () => calls.push("click"))] },
            "Client",
          ),
        ),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.textContent).toBe("Loading");

    await waitForHostTurns();

    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).not.toBe(fallback);
    expect(container.textContent).toBe("Client");

    (container.childNodes[0] as FakeElement).dispatch("click");
    expect(calls).toEqual(["click"]);
    expect((recoverable.errors[0] as Error).message).toBe("Server failed");
    expect((recoverable.errors[0] as Error & { digest?: string }).digest).toBe(
      "digest-1",
    );
    expect(recoverable.infos[0]).toMatchObject({
      digest: "digest-1",
      recovery: "suspense",
      source: "server",
    });
    expect(
      (recoverable.infos[0] as { componentStack?: string }).componentStack,
    ).toContain("at Suspense");
  });

  it("client-renders browser-only Suspense boundaries without a recoverable error", async () => {
    const { container, content: fallback } = suspenseDom(
      "browser-rendered",
      "button",
      "Loading",
    );
    const recoverable = captureRecoverableErrors();

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement("button", null, "Client"),
        ),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.textContent).toBe("Loading");
    await waitForHostTurns();

    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).not.toBe(fallback);
    expect(container.textContent).toBe("Client");
    expect(recoverable.errors).toEqual([]);
  });

  it("client-renders pending Suspense boundaries when the server marks them recovered", async () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "button", "Loading");
    const recoverable = captureRecoverableErrors();
    if (placeholder === null) throw new Error("Expected pending placeholder.");

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("button", null, "Loading") },
          createElement("button", null, "Client"),
        ),
        { onRecoverableError: recoverable.capture },
      ),
    );

    start.data = "fig:suspense:client";
    placeholder.dataset.msg = "Server failed after shell";
    (start as RetriableFakeComment).__figRetry?.();

    await waitForHostTurns();

    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes).not.toEqual([
      start,
      placeholder,
      fallback,
      end,
    ]);
    expect(container.textContent).toBe("Client");
    expect((recoverable.errors[0] as Error).message).toBe(
      "Server failed after shell",
    );
    expect(recoverable.infos[0]).toMatchObject({
      recovery: "suspense",
      source: "server",
    });
  });

  it("leaves pending Suspense boundaries dehydrated during background work", async () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "span", "Loading");

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement("span", null, "Client"),
        ),
      ),
    );

    await waitForHostTurns();

    expect(container.childNodes).toEqual([start, placeholder, fallback, end]);
    expect(container.textContent).toBe("Loading");
  });

  it("does not hydrate completed Suspense boundaries during unrelated updates", () => {
    const {
      container,
      content: fallback,
      end,
      placeholder,
      start,
    } = suspenseDom("pending", "span", "Loading");
    const shell = new FakeElement("button");
    shell.appendChild(new FakeText("Shell 0"));
    container.insertBefore(shell, start);
    let increment: (() => void) | null = null;

    function App() {
      const [count, setCount] = useState(0);
      increment = () => setCount((value) => value + 1);

      return [
        createElement("button", null, `Shell ${count}`),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement("span", null, "Client"),
        ),
      ];
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App)),
    );

    start.data = "fig:suspense:completed";

    flushSync(() => increment?.());

    expect(container.childNodes).toEqual([
      shell,
      start,
      placeholder,
      fallback,
      end,
    ]);
    expect(shell.textContent).toBe("Shell 1");
    expect(fallback.textContent).toBe("Loading");
  });

  it("recovers Suspense hydration mismatches at the boundary", () => {
    const container = new FakeElement("root");
    const before = element("p", "Before");
    const after = element("p", "After");
    const {
      content: server,
      end,
      start,
    } = suspenseDom("completed", "span", "Server");
    const recoverable = captureRecoverableErrors();

    container.appendChild(before);
    container.appendChild(start);
    container.appendChild(server);
    container.appendChild(end);
    container.appendChild(after);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        [
          createElement("p", null, "Before"),
          createElement(
            Suspense,
            { fallback: createElement("span", null, "Loading") },
            createElement("div", null, "Client"),
          ),
          createElement("p", null, "After"),
        ],
        { onRecoverableError: recoverable.capture },
      ),
    );

    server.dispatch("click");

    expect(container.childNodes[0]).toBe(before);
    expect(container.childNodes.at(-1)).toBe(after);
    expect(container.textContent).toBe("BeforeClientAfter");
    expect(recoverable.messages()).toEqual([
      "Hydration mismatch: expected <div>.",
    ]);
    expect(recoverable.infos[0]).toMatchObject({
      actual: "different DOM node",
      expected: "<div>",
      recovery: "suspense",
      source: "hydration",
    });
    expect(
      (recoverable.infos[0] as { componentStack?: string }).componentStack,
    ).toContain("at Suspense");
  });

  it("removes dehydrated Suspense ranges when they unmount", () => {
    const { container } = suspenseDom("completed", "span", "Server");
    let root: ReturnType<typeof hydrateRoot> | undefined;

    flushSync(() => {
      root = hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement("span", null, "Client"),
        ),
      );
    });
    flushSync(() => root?.render(null));

    expect(container.childNodes).toEqual([]);
  });

  it("matches nested dehydrated Suspense ranges when they unmount", () => {
    const container = new FakeElement("root");
    const outerStart = new FakeComment("fig:suspense:completed");
    const outerEnd = new FakeComment("/fig:suspense");
    const inner = suspenseDom("pending", "span", "Inner loading");
    let root: ReturnType<typeof hydrateRoot> | undefined;
    if (inner.placeholder === null) throw new Error("Expected pending marker.");

    for (const node of [
      outerStart,
      inner.start,
      inner.placeholder,
      inner.content,
      inner.end,
      outerEnd,
    ]) {
      container.appendChild(node);
    }

    flushSync(() => {
      root = hydrateRoot(
        container as unknown as Element,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Outer loading") },
          createElement(
            Suspense,
            { fallback: createElement("span", null, "Inner loading") },
            createElement("span", null, "Inner client"),
          ),
        ),
      );
    });
    flushSync(() => root?.render(null));

    expect(container.childNodes).toEqual([]);
  });

  it("preserves server-only attributes and styles during hydration", () => {
    const container = new FakeElement("root");
    const button = new FakeElement("button");

    button.setAttribute("class", "server");
    button.setAttribute("data-server", "extra");
    button.setAttribute("id", "stale");
    button.setAttribute("style", "color: red; font-weight: bold;");
    button.style.color = "red";
    button.style.fontWeight = "bold";
    container.appendChild(button);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("button", {
          class: "client",
          style: { color: "blue" },
        }),
      ),
    );

    expect(container.childNodes).toEqual([button]);
    expect(button.attributes).toEqual({
      class: "client",
      "data-server": "extra",
      id: "stale",
      style: "color: red; font-weight: bold;",
    });
    expect(button.style.color).toBe("blue");
    expect(button.style.fontWeight).toBe("bold");
  });

  it("hydrates unsafe HTML without reconciling its children", () => {
    const container = new FakeElement("root");
    const article = new FakeElement("article");
    article.innerHTML = "<strong>Client</strong>";
    container.appendChild(article);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("article", {
          unsafeHTML: "<strong>Client</strong>",
        }),
      ),
    );

    expect(container.childNodes).toEqual([article]);
    expect(article.innerHTML).toBe("<strong>Client</strong>");
    expect(article.childNodes).toEqual([]);
  });

  it("hydrates non-canonical unsafe HTML without comparing raw strings", () => {
    const container = new FakeElement("root");
    const article = new FakeElement("article");
    const recoverable = captureRecoverableErrors();
    article.innerHTML = "<br>";
    container.appendChild(article);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("article", {
          unsafeHTML: "<br/>",
        }),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.childNodes).toEqual([article]);
    expect(article.innerHTML).toBe("<br>");
    expect(recoverable.errors).toEqual([]);
  });

  it("preserves hydrated unsafe HTML without reconciling raw mismatches", () => {
    const container = new FakeElement("root");
    const article = new FakeElement("article");
    const recoverable = captureRecoverableErrors();
    article.innerHTML = "<strong>Server</strong>";
    container.appendChild(article);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("article", {
          unsafeHTML: "<strong>Client</strong>",
        }),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.childNodes).toEqual([article]);
    expect(article.innerHTML).toBe("<strong>Server</strong>");
    expect(recoverable.errors).toEqual([]);
  });

  it("recovers from hydrated text mismatches", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    const recoverable = captureRecoverableErrors();
    span.appendChild(new FakeText("Server"));
    container.appendChild(span);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("span", null, "Client"),
        { onRecoverableError: recoverable.capture },
      ),
    );

    const clientSpan = container.childNodes[0] as FakeElement;
    expect(clientSpan).not.toBe(span);
    expect(clientSpan.textContent).toBe("Client");
    expect(recoverable.messages()).toEqual([
      "Hydration mismatch: expected text.",
    ]);
  });

  it("suppresses hydrated text mismatch recovery when requested", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    const recoverable = captureRecoverableErrors();
    span.appendChild(new FakeText("Server"));
    container.appendChild(span);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("span", { suppressHydrationWarning: true }, "Client"),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.childNodes).toEqual([span]);
    expect(span.textContent).toBe("Client");
    expect(recoverable.errors).toEqual([]);
  });

  it("keeps native SVG attributes aligned during hydration", () => {
    const container = new FakeElement("root");
    const svg = new FakeElement("svg", "http://www.w3.org/2000/svg");
    const use = new FakeElement("use", "http://www.w3.org/2000/svg");

    use.setAttribute("aria-label", "Icon");
    use.setAttribute("data-id", "icon");
    use.setAttribute("tabindex", "0");
    use.setAttribute("xlink:href", "#icon");
    use.setAttribute("style", "--accent: red; color: blue;");
    use.style["--accent"] = "red";
    use.style.color = "blue";
    svg.appendChild(use);
    container.appendChild(svg);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement(
          "svg",
          null,
          createElement("use", {
            "aria-label": "Icon",
            "data-id": "icon",
            style: { "--accent": "red", color: "blue" },
            tabindex: 0,
            "xlink:href": "#icon",
          }),
        ),
      ),
    );

    expect(container.childNodes).toEqual([svg]);
    expect(svg.childNodes).toEqual([use]);
    expect(use.attributes).toEqual({
      "aria-label": "Icon",
      "data-id": "icon",
      style: "--accent: red; color: blue;",
      tabindex: "0",
      "xlink:href": "#icon",
    });
    expect(use.style["--accent"]).toBe("red");
    expect(use.style.color).toBe("blue");
  });

  it("keeps native HTML attributes aligned during hydration", () => {
    const container = new FakeElement("root");
    const input = new FakeElement("input");

    input.setAttribute("data-server", "extra");
    input.setAttribute("maxlength", "20");
    input.setAttribute("readonly", "");
    container.appendChild(input);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("input", {
          maxlength: 20,
          readonly: true,
        }),
      ),
    );

    expect(container.childNodes).toEqual([input]);
    expect(input.attributes).toEqual({
      "data-server": "extra",
      maxlength: "20",
      readonly: "true",
    });
  });

  it("hydrates controlled form values", () => {
    const container = new FakeElement("root");
    const input = new FakeElement("input");
    input.setAttribute("value", "Server");
    input.defaultValue = "Server";
    input.value = "User typed";
    container.appendChild(input);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("input", { value: "Client" }),
      ),
    );

    expect(container.childNodes).toEqual([input]);
    expect(input.value).toBe("Client");
    expect(input.defaultValue).toBe("Server");
    expect(input.attributes.value).toBe("Server");
  });

  it("preserves uncontrolled form edits during hydration", () => {
    const container = new FakeElement("root");
    const input = new FakeElement("input");
    input.setAttribute("value", "Server");
    input.defaultValue = "Server";
    input.value = "User typed";
    container.appendChild(input);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("input", { defaultValue: "Server" }),
      ),
    );

    expect(input.value).toBe("User typed");
    expect(input.defaultValue).toBe("Server");
    expect(input.attributes.value).toBe("Server");
  });

  it("preserves uncontrolled checked edits during hydration", () => {
    const container = new FakeElement("root");
    const input = new FakeElement("input");
    input.setAttribute("checked", "true");
    input.defaultChecked = true;
    input.checked = false;
    container.appendChild(input);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("input", { defaultChecked: true, type: "checkbox" }),
      ),
    );

    expect(input.checked).toBe(false);
    expect(input.defaultChecked).toBe(true);
    expect(input.attributes.checked).toBe("true");
  });

  it("hydrates textarea default content without extra text mismatches", () => {
    const container = new FakeElement("root");
    const textarea = new FakeElement("textarea");
    textarea.appendChild(new FakeText("Server draft"));
    textarea.defaultValue = "Server draft";
    textarea.value = "Server draft";
    container.appendChild(textarea);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("textarea", { defaultValue: "Server draft" }),
      ),
    );

    expect(container.childNodes).toEqual([textarea]);
    expect(textarea.value).toBe("Server draft");
    expect(textarea.textContent).toBe("Server draft");
  });

  it("preserves uncontrolled textarea edits during hydration", () => {
    const container = new FakeElement("root");
    const textarea = new FakeElement("textarea");
    textarea.appendChild(new FakeText("Server draft"));
    textarea.defaultValue = "Server draft";
    textarea.value = "User typed";
    container.appendChild(textarea);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("textarea", { defaultValue: "Server draft" }),
      ),
    );

    expect(textarea.value).toBe("User typed");
    expect(textarea.defaultValue).toBe("Server draft");
    expect(textarea.textContent).toBe("Server draft");
  });

  it("reports recoverable hydration mismatches while client-rendering", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    const recoverable = captureRecoverableErrors();
    container.appendChild(span);

    flushSync(() =>
      hydrateRoot(
        container as unknown as Element,
        createElement("div", null, "Client"),
        { onRecoverableError: recoverable.capture },
      ),
    );

    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).not.toBe(span);
    expect((container.childNodes[0] as FakeElement).tagName).toBe("div");
    expect(container.textContent).toBe("Client");
    expect(recoverable.errors).toHaveLength(1);
    expect(recoverable.errors[0]).toBeInstanceOf(Error);
    expect((recoverable.errors[0] as Error).message).toBe(
      "Hydration mismatch: expected <div>.",
    );
    expect(recoverable.infos[0]).toMatchObject({
      actual: "different DOM node",
      expected: "<div>",
      recovery: "root",
      source: "hydration",
    });
  });

  it("ignores recoverable error callback failures after recovery", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    let calls = 0;
    container.appendChild(span);

    expect(() =>
      flushSync(() =>
        hydrateRoot(
          container as unknown as Element,
          createElement("div", null, "Client"),
          {
            onRecoverableError: () => {
              calls += 1;
              throw new Error("report failed");
            },
          },
        ),
      ),
    ).not.toThrow();

    expect(calls).toBe(1);
    expect(container.textContent).toBe("Client");
  });

  it("switches early hydration updates to client rendering", () => {
    const container = new FakeElement("root");
    const span = new FakeElement("span");
    span.appendChild(new FakeText("Server"));
    container.appendChild(span);

    const root = hydrateRoot(
      container as unknown as Element,
      createElement("span", null, "Server"),
    );

    flushSync(() => root.render(createElement("span", null, "Client")));

    expect(container.childNodes).toHaveLength(1);
    expect(container.childNodes[0]).not.toBe(span);
    expect(container.textContent).toBe("Client");
  });

  it("throws clear duplicate-root diagnostics", () => {
    const clientContainer = new FakeElement("root");
    const root = createRoot(clientContainer as unknown as Element);

    expect(() => createRoot(clientContainer as unknown as Element)).toThrow(
      "Cannot call createRoot on a container that already has a Fig root.",
    );
    expect(() =>
      hydrateRoot(clientContainer as unknown as Element, null),
    ).toThrow(
      "Cannot call hydrateRoot on a container that already has a Fig root.",
    );

    flushSync(() => root.render(createElement("span", null, "Client")));
    expect(clientContainer.textContent).toBe("Client");

    const hydrationContainer = new FakeElement("root");
    const hydratedSpan = new FakeElement("span");
    hydratedSpan.appendChild(new FakeText("Server"));
    hydrationContainer.appendChild(hydratedSpan);

    flushSync(() =>
      hydrateRoot(
        hydrationContainer as unknown as Element,
        createElement("span", null, "Server"),
      ),
    );

    expect(() =>
      hydrateRoot(hydrationContainer as unknown as Element, null),
    ).toThrow(
      "Cannot call hydrateRoot on a container that already has a Fig root.",
    );
    expect(() => createRoot(hydrationContainer as unknown as Element)).toThrow(
      "Cannot call createRoot on a container that already has a Fig root.",
    );
  });

  it("suppresses automatic retries after commit without leaking suppression from an interrupted speculative attempt", async () => {
    const first = suspenseDom("completed", "button", "Server");
    const second = suspenseDom("completed", "span", "After");
    let resolveContent!: (value: string) => void;
    const contentPromise = new Promise<string>((resolve) => {
      resolveContent = resolve;
    });
    let attempts = 0;
    let interruptAfterCapture = true;
    let shouldSuspend = true;
    let root!: ReturnType<typeof hydrateRoot>;

    function Content() {
      attempts += 1;
      if (shouldSuspend) {
        readPromise(contentPromise);
      }
      return createElement("button", null, "Server");
    }

    function SecondBoundary() {
      // Runs on the same DefaultHydrationLane pass right after the first
      // boundary captures suspension on its WIP fiber. Yielding and firing
      // flushSync discards the attempt before publication.
      if (interruptAfterCapture && attempts > 0) {
        interruptAfterCapture = false;
        requestPaint();
        queueMicrotask(() => {
          flushSync(() => root.render(createElement(App, { tick: 1 })));
        });
      }
      return createElement("span", null, "After");
    }

    function App({ tick }: { tick: number }) {
      return createElement(
        "main",
        null,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(Content, null),
        ),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading2") },
          createElement(SecondBoundary, null),
        ),
        createElement("span", null, `tick:${tick}`),
      );
    }

    const rootContainer = new FakeElement("root");
    const main = new FakeElement("main");
    for (const child of Array.from(first.container.childNodes)) {
      main.appendChild(child);
    }
    for (const child of Array.from(second.container.childNodes)) {
      main.appendChild(child);
    }
    const tickSpan = element("span", "tick:0");
    main.appendChild(tickSpan);
    rootContainer.appendChild(main);

    flushSync(() => {
      root = hydrateRoot(
        rootContainer as unknown as Element,
        createElement(App, { tick: 0 }),
      );
    });

    // First attempt captures suspension on boundary 1's WIP fiber, then yields
    // in boundary 2 and is discarded by the interrupting sync render. Because
    // retrySuppressed was only on WIP, the committed boundary stays eligible
    // for automatic retry, runs again, commits retrySuppressed: true, and then
    // stops re-running on unrelated commits.
    await waitForHostTurns();
    expect(tickSpan.textContent).toBe("tick:1");
    expect(attempts).toBeGreaterThanOrEqual(2);
    const afterCommittedSuspend = attempts;

    // An unrelated update commits without re-triggering automatic retries on
    // the suppressed dehydrated boundary.
    flushSync(() => root.render(createElement(App, { tick: 2 })));
    await waitForHostTurns();
    expect(attempts).toBe(afterCommittedSuspend);
    expect(tickSpan.textContent).toBe("tick:2");

    // Once the promise settles, the committed boundary retry hydrates cleanly.
    shouldSuspend = false;
    resolveContent("Server");
    await waitForHostTurns();
    expect(attempts).toBeGreaterThan(afterCommittedSuspend);
    expect(first.content.textContent).toBe("Server");
    expect(rootContainer.textContent).toBe("ServerAftertick:2");
  });

  it("recovers without stack overflow when a revealed Activity template has trailing server nodes", () => {
    const recovered = captureRecoverableErrors();
    const container = new FakeElement("root");
    const template = new FakeElement("template");
    template.setAttribute("data-fig-activity", "");
    template.appendChild(element("button", "Keep"));
    template.appendChild(element("span", "Trailing"));
    container.appendChild(template);

    let setMode!: (mode: "hidden" | "visible") => void;
    function App() {
      const [mode, set] = useState<"hidden" | "visible">("hidden");
      setMode = set;
      return createElement(
        Activity,
        { mode },
        createElement("button", null, "Keep"),
      );
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null), {
        onRecoverableError: recovered.capture,
      }),
    );

    expect(() => flushSync(() => setMode("visible"))).not.toThrow();
    expect(container.textContent).toBe("Keep");
    expect(recovered.errors).toHaveLength(1);
    expect(recovered.infos[0]).toMatchObject({
      recovery: "root",
      source: "hydration",
    });
  });

  it("reactivates selective hydration event listeners when revealing an Activity exposes a dehydrated Suspense boundary", async () => {
    const container = new FakeElement("root");
    const template = new FakeElement("template");
    template.setAttribute("data-fig-activity", "");
    const inner = suspenseDom("completed", "button", "Click me");
    for (const child of Array.from(inner.container.childNodes)) {
      template.appendChild(child);
    }
    container.appendChild(template);

    let setMode!: (mode: "hidden" | "visible") => void;
    let clicks = 0;
    function App() {
      const [mode, set] = useState<"hidden" | "visible">("hidden");
      setMode = set;
      return createElement(
        Activity,
        { mode },
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading") },
          createElement(
            "button",
            {
              mix: on("click", () => {
                clicks += 1;
              }),
            },
            "Click me",
          ),
        ),
      );
    }

    // Shell completes with zero dehydrated Suspense boundaries, detaching
    // selective hydration capture listeners.
    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null)),
    );
    await waitForHostTurns();

    // Revealing the Activity synchronously exposes the dehydrated Suspense
    // boundary and must immediately re-enable capture listeners before the
    // automatic retry microtask runs.
    flushSync(() => setMode("visible"));
    const button = inner.content;
    button.dispatch("click");
    expect(clicks).toBe(1);
  });

  it("preserves already-hydrated root DOM when recovering from an Activity hydration mismatch", () => {
    const recovered = captureRecoverableErrors();
    const container = new FakeElement("root");
    const main = new FakeElement("main");
    const header = element("header", "H");
    const template = new FakeElement("template");
    template.setAttribute("data-fig-activity", "");
    template.appendChild(element("button", "Keep"));
    template.appendChild(element("span", "Trailing"));
    const footer = element("footer", "F");
    main.appendChild(header);
    main.appendChild(template);
    main.appendChild(footer);
    container.appendChild(main);

    let setMode!: (mode: "hidden" | "visible") => void;
    function App() {
      const [mode, set] = useState<"hidden" | "visible">("hidden");
      setMode = set;
      return createElement(
        "main",
        null,
        createElement("header", null, "H"),
        createElement(
          Activity,
          { mode },
          createElement("button", null, "Keep"),
        ),
        createElement("footer", null, "F"),
      );
    }

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null), {
        onRecoverableError: recovered.capture,
      }),
    );

    expect(() => flushSync(() => setMode("visible"))).not.toThrow();
    expect(container.childNodes).toEqual([main]);
    expect(main.childNodes[0]).toBe(header);
    expect(main.childNodes[2]).toBe(footer);
    expect(main.childNodes).toHaveLength(3);
    expect(main.textContent).toBe("HKeepF");
    expect(template.parentNode).toBe(null);
    expect(recovered.errors).toHaveLength(1);
    expect(recovered.infos[0]).toMatchObject({
      recovery: "root",
      source: "hydration",
    });
  });

  it("reactivates selective hydration listeners before sibling bind callbacks dispatch on Activity reveal", async () => {
    const container = new FakeElement("root");
    const template = new FakeElement("template");
    template.setAttribute("data-fig-activity", "");
    const inner = suspenseDom("completed", "button", "Click me");
    for (const child of Array.from(inner.container.childNodes)) {
      template.appendChild(child);
    }
    container.appendChild(template);

    let setMode!: (mode: "hidden" | "visible") => void;
    let clicks = 0;
    let dispatched = false;
    const clickRevealed: Bind = () => {
      if (dispatched) return;
      dispatched = true;
      inner.content.dispatch("click");
    };

    function App() {
      const [mode, set] = useState<"hidden" | "visible">("hidden");
      setMode = set;
      return createElement(
        "div",
        null,
        createElement(
          Activity,
          { mode },
          createElement(
            Suspense,
            { fallback: createElement("span", null, "Loading") },
            createElement(
              "button",
              {
                mix: on("click", () => {
                  clicks += 1;
                }),
              },
              "Click me",
            ),
          ),
        ),
        mode === "visible"
          ? createElement("span", { bind: clickRevealed }, "Trigger")
          : null,
      );
    }

    const wrapper = new FakeElement("div");
    wrapper.appendChild(template);
    container.childNodes.length = 0;
    container.appendChild(wrapper);

    flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null)),
    );
    await waitForHostTurns();

    flushSync(() => setMode("visible"));
    await waitForHostTurns();
    expect(clicks).toBe(1);
  });
});

describe("enclosingSuspenseBoundaryStart", () => {
  it("finds the marker pair enclosing a nested target", () => {
    const container = new FakeElement("root");
    const start = new FakeComment("fig:suspense:pending:0");
    const wrapper = new FakeElement("div");
    const target = element("button", "Inside");
    container.appendChild(start);
    container.appendChild(wrapper);
    wrapper.appendChild(target);
    container.appendChild(new FakeComment("/fig:suspense"));

    expect(enclosingSuspenseBoundaryStart(target)).toBe(start);
  });

  it("ignores boundaries closed before the target", () => {
    const container = new FakeElement("root");
    container.appendChild(new FakeComment("fig:suspense:completed"));
    container.appendChild(element("span", "Done"));
    container.appendChild(new FakeComment("/fig:suspense"));
    const target = element("button", "After");
    container.appendChild(target);

    expect(enclosingSuspenseBoundaryStart(target)).toBe(null);
  });

  it("resumes outward from a start marker across nested boundaries", () => {
    const container = new FakeElement("root");
    const outerStart = new FakeComment("fig:suspense:pending:0");
    const innerStart = new FakeComment("fig:suspense:pending:1");
    const target = element("span", "Deep");
    const innerEnd = new FakeComment("/fig:suspense");
    const outerEnd = new FakeComment("/fig:suspense");
    for (const node of [outerStart, innerStart, target, innerEnd, outerEnd]) {
      container.appendChild(node);
    }

    const inner = enclosingSuspenseBoundaryStart(target);
    expect(inner).toBe(innerStart);
    const outer = enclosingSuspenseBoundaryStart(inner);
    expect(outer).toBe(outerStart);
    expect(enclosingSuspenseBoundaryStart(outer)).toBe(null);
  });

  it("returns null for targets outside any boundary", () => {
    const container = new FakeElement("root");
    const target = element("span", "Plain");
    container.appendChild(target);

    expect(enclosingSuspenseBoundaryStart(target)).toBe(null);
    expect(enclosingSuspenseBoundaryStart(null)).toBe(null);
  });
});

describe("isWithinSuspenseBoundary", () => {
  it("checks boundary membership by walking target ancestors", () => {
    const container = new FakeElement("root");
    const start = new FakeComment("fig:suspense:pending:0");
    const wrapper = new FakeElement("div");
    const target = element("button", "Inside");
    const end = new FakeComment("/fig:suspense");
    const after = element("span", "After");

    container.appendChild(start);
    container.appendChild(wrapper);
    wrapper.appendChild(target);
    container.appendChild(end);
    container.appendChild(after);

    const boundary = {
      end,
      forceClientRender: false,
      id: "0",
      start,
      status: "pending" as const,
    } as unknown as DehydratedSuspenseBoundary<Element, Text | Comment>;

    expect(isWithinSuspenseBoundary(target as unknown as Node, boundary)).toBe(
      true,
    );
    expect(isWithinSuspenseBoundary(wrapper as unknown as Node, boundary)).toBe(
      true,
    );
    expect(isWithinSuspenseBoundary(after as unknown as Node, boundary)).toBe(
      false,
    );
    expect(isWithinSuspenseBoundary(start as unknown as Node, boundary)).toBe(
      false,
    );

    const adopted = new FakeElement("adopted");
    adopted.appendChild(start);
    expect(isWithinSuspenseBoundary(target as unknown as Node, boundary)).toBe(
      true,
    );
  });
});

type RetriableFakeComment = FakeComment & { __figRetry?: () => void };

function captureRecoverableErrors(): {
  capture(this: void, error: unknown, info: unknown): void;
  errors: unknown[];
  infos: unknown[];
  messages(): string[];
} {
  const errors: unknown[] = [];
  const infos: unknown[] = [];

  return {
    capture(this: void, error, info) {
      errors.push(error);
      infos.push(info);
    },
    errors,
    infos,
    messages() {
      return errors.map((error) =>
        error instanceof Error ? error.message : String(error),
      );
    },
  };
}

function suspenseDom(
  status: "browser-rendered" | "client-rendered" | "completed" | "pending",
  tagName: string,
  text: string,
): {
  container: FakeElement;
  content: FakeElement;
  end: FakeComment;
  placeholder: FakeElement | null;
  start: FakeComment;
} {
  const container = new FakeElement("root");
  const start = new FakeComment(
    status === "completed"
      ? "fig:suspense:completed"
      : status === "pending"
        ? "fig:suspense:pending:0"
        : status === "browser-rendered"
          ? "fig:suspense:browser"
          : "fig:suspense:client",
  );
  const placeholder =
    status === "completed" ? null : new FakeElement("template");
  const content = element(tagName, text);
  const end = new FakeComment("/fig:suspense");

  container.appendChild(start);
  if (placeholder !== null) container.appendChild(placeholder);
  container.appendChild(content);
  container.appendChild(end);

  return { container, content, end, placeholder, start };
}

const voidTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

// Minimal HTML-to-fake-DOM parser for hydration round trips. Like a browser,
// contiguous character data becomes a single text node — which is exactly the
// merge behavior these tests exercise — while comments split text nodes.
function containerFromHtml(html: string): FakeElement {
  const container = new FakeElement("root");
  const stack: FakeElement[] = [container];
  let index = 0;

  while (index < html.length) {
    const parent = stack[stack.length - 1];

    if (html.startsWith("<!--", index)) {
      const end = html.indexOf("-->", index + 4);
      parent.appendChild(new FakeComment(html.slice(index + 4, end)));
      index = end + 3;
      continue;
    }

    if (html.startsWith("</", index)) {
      index = html.indexOf(">", index) + 1;
      stack.pop();
      continue;
    }

    if (html[index] === "<") {
      const end = html.indexOf(">", index);
      const parsed = parseTag(html.slice(index + 1, end));
      parent.appendChild(parsed);
      if (!voidTags.has(parsed.tagName)) stack.push(parsed);
      index = end + 1;
      continue;
    }

    const next = html.indexOf("<", index);
    const stop = next === -1 ? html.length : next;
    parent.appendChild(new FakeText(unescapeHtml(html.slice(index, stop))));
    index = stop;
  }

  return container;
}

function parseTag(raw: string): FakeElement {
  const match = /^([a-zA-Z][^\s/>]*)\s*(.*)$/s.exec(raw);
  const parsed = new FakeElement(match?.[1] ?? raw);

  for (const attribute of (match?.[2] ?? "").matchAll(
    /([^\s=]+)(?:="([^"]*)")?/g,
  )) {
    parsed.setAttribute(attribute[1], unescapeHtml(attribute[2] ?? ""));
  }

  return parsed;
}

function unescapeHtml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function element(tagName: string, text: string): FakeElement {
  const node = new FakeElement(tagName);
  node.appendChild(new FakeText(text));
  return node;
}

function completePendingBoundary(
  parent: FakeElement,
  boundary: ReturnType<typeof suspenseDom>,
): void {
  if (boundary.placeholder === null) {
    throw new Error("Expected pending placeholder.");
  }

  boundary.start.data = "fig:suspense:completed";
  parent.removeChild(boundary.placeholder);
  (boundary.start as RetriableFakeComment).__figRetry?.();
}
