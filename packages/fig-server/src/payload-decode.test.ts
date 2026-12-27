import {
  Activity,
  type AwaitedFigNode,
  assets,
  clientReference,
  createContext,
  createElement,
  dataResource,
  type ElementType,
  type FigElement,
  type FigNode,
  isValidElement,
  readContext,
  readData,
  readPromise,
  stylesheet,
  Suspense,
  useOptimistic,
  useState,
} from "@bgub/fig";
import { readThenable, setCurrentDispatcher } from "@bgub/fig/internal";
import {
  decodePayloadStream,
  type PayloadDecodeCompletion,
  type PayloadDecodeOptions,
} from "@bgub/fig/payload";
import { describe, expect, it } from "vitest";
import { prerender, renderToStream } from "./index.ts";
import { renderToPayloadStream } from "./payload.ts";
import { createStaticDispatcher, deferred } from "./shared.ts";
import { payloadContent, readStream } from "./test-utils.ts";

// Render → decode round trips: the decoder's own row-level semantics are
// unit-tested in @bgub/fig (packages/fig/src/payload.test.ts); these tests
// prove real renderToPayloadStream output decodes into working trees.

function decodeRender(
  node: FigNode,
  options?: PayloadDecodeOptions & {
    render?: Parameters<typeof renderToPayloadStream>[1];
  },
) {
  const { render, ...decodeOptions } = options ?? {};
  const result = renderToPayloadStream(node, render);
  const done = deferred<PayloadDecodeCompletion>();
  return {
    decode: decodePayloadStream(result.stream, {
      ...decodeOptions,
      onStreamDone: done.resolve,
    }),
    done: done.promise,
    result,
  };
}

function withTestDispatcher<T>(run: () => T): T {
  const dispatcher = createStaticDispatcher({
    contextValues: new Map(),
    externalStoreError: "no external store",
    readBrowser: () => undefined,
    readData: () => {
      throw new Error("no data store");
    },
    readPromise: readThenable,
    updateError: "no updates",
    useId: () => "test",
  });
  const previous = setCurrentDispatcher(dispatcher);
  try {
    return run();
  } finally {
    setCurrentDispatcher(previous);
  }
}

function evaluateNode(node: FigNode): FigNode {
  if (Array.isArray(node)) return node.map((child) => evaluateNode(child));
  if (!isValidElement(node)) return node;
  if (typeof node.type === "function") {
    return evaluateNode(
      (node.type as ElementType & ((props: FigElement["props"]) => FigNode))(
        node.props,
      ),
    );
  }
  return {
    ...node,
    props: { ...node.props, children: evaluateNode(node.props.children) },
  };
}

function renderNode(node: FigNode): FigNode {
  return withTestDispatcher(() => evaluateNode(node));
}

describe("renderToPayloadStream → decodePayloadStream", () => {
  it("discards graph definitions from a failed promise prop before encoding its sibling", async () => {
    const Viewer = clientReference<{
      first: Promise<unknown>;
      second: Promise<unknown>;
    }>({ id: "Viewer" });
    const shared = { name: "Ada" };
    const { decode, done } = decodeRender(
      createElement(Viewer, {
        first: Promise.resolve({ shared, bad: () => undefined }),
        second: Promise.resolve(shared),
      }),
      {
        render: { onError: () => ({ message: "invalid prop" }) },
        resolveClientReference: () => "fig-viewer",
      },
    );
    const { props } = payloadContent(await decode) as FigElement;
    await expect(props.first).rejects.toThrow("invalid prop");
    await expect(props.second).resolves.toEqual({ name: "Ada" });
    expect(await done).toEqual({ status: "complete" });
  });

  it("round-trips promise-valued children as thenables in the decoded tree", async () => {
    const pending = deferred<string>();
    const child = pending.promise.then((value) =>
      createElement("span", null, value),
    );
    const { decode, done, result } = decodeRender(
      createElement("div", null, child),
    );

    const root = payloadContent(await decode) as FigElement;
    expect(root.type).toBe("div");
    expect(typeof (root.props.children as PromiseLike<unknown>).then).toBe(
      "function",
    );

    pending.resolve("Ready");
    await result.allReady;
    expect(await done).toEqual({ status: "complete" });

    const resolved = await (root.props.children as PromiseLike<AwaitedFigNode>);
    expect(payloadContent(resolved)).toMatchObject({
      props: { children: "Ready" },
      type: "span",
    });
  });

  it("round-trips a tree with a streamed hole that carries cycles and shared references", async () => {
    const comments = deferred<string[]>();
    const shared: { tag: string; self?: unknown } = { tag: "shared" };
    shared.self = shared;

    // The streaming story: a server component suspends on a pending read, so
    // its subtree outlines as a lazy hole that fills when the row arrives.
    function Comments() {
      const items = readPromise(comments.promise);
      return createElement(
        "ul",
        { meta: shared },
        items.map((item) => createElement("li", { key: item }, item)),
      );
    }

    function Post() {
      return createElement(
        "article",
        { meta: shared },
        createElement("h1", null, "Title"),
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(Comments, null),
        ),
      );
    }

    const { decode, done, result } = decodeRender(createElement(Post, null));

    const root = payloadContent(await decode) as FigElement;
    expect(root.type).toBe("article");
    const [heading, suspense] = root.props.children as [FigElement, FigElement];
    expect(heading.props.children).toBe("Title");
    expect(suspense.type).toBe(Suspense);

    // The hole suspends while its row is outstanding.
    let thrown: unknown;
    try {
      renderNode(suspense.props.children as FigElement);
    } catch (error) {
      thrown = error;
    }
    expect(typeof (thrown as PromiseLike<unknown>)?.then).toBe("function");

    comments.resolve(["first", "second"]);
    await result.allReady;
    expect(await done).toEqual({ status: "complete" });

    const list = renderNode(
      suspense.props.children as FigElement,
    ) as FigElement;
    expect(list.type).toBe("ul");
    expect(
      (list.props.children as FigElement[]).map((item) => item.props.children),
    ).toEqual(["first", "second"]);

    // Shared references and cycles survive across the root and the hole.
    const meta = root.props.meta as { self: unknown };
    expect(meta.self).toBe(meta);
    expect(list.props.meta).toBe(meta);
  });

  it("renders decoded client references as islands", async () => {
    const Island = clientReference<{ label: string }>({
      id: "src/Island.tsx#Island",
    });

    function Page() {
      return createElement(
        "div",
        null,
        createElement(Island, { label: "count" }),
      );
    }

    const loads: string[] = [];
    const { decode, done } = decodeRender(createElement(Page, null), {
      resolveClientReference: (reference) => {
        loads.push(reference.id);
        return Promise.resolve((props: { label: string }) =>
          createElement("button", null, `island:${props.label}`),
        );
      },
    });

    const root = payloadContent(await decode) as FigElement;
    await done;
    expect(loads).toEqual(["src/Island.tsx#Island"]);

    const rendered = renderNode(root) as FigElement;
    const button = rendered.props.children as FigElement;
    expect(button.type).toBe("button");
    expect(button.props.children).toBe("island:count");
  });

  it("delivers reference assets before the segment while the module still loads", async () => {
    const island = deferred<ElementType<{ label: string }>>();
    const Island = clientReference<{ label: string }>({
      id: "src/Island.tsx#Island",
    });

    function Page() {
      return createElement(
        "section",
        { "data-island-page": true },
        createElement(
          Suspense,
          { fallback: createElement("p", null, "island pending") },
          createElement(Island, { label: "count" }),
        ),
      );
    }

    const { decode, done } = decodeRender(createElement(Page, null), {
      render: {
        clientReferenceAssets: () => [
          stylesheet("/island.css", { precedence: "isomorphic" }),
        ],
      },
      resolveClientReference: () => island.promise,
      retainAssets: true,
    });

    const root = (await decode) as FigNode;
    const result = renderToStream(root);
    // A cold module load: the island's chunk settles only after the shell
    // has flushed. Its stylesheet must not wait for the late fill.
    await result.shellReady;
    island.resolve((props: { label: string }) =>
      createElement("button", null, `island:${props.label}`),
    );
    const html = await readStream(result.stream);
    await done;

    const link = html.indexOf('href="/island.css"');
    const hole = html.indexOf("island pending");
    const fill = html.indexOf("island:count");
    expect(link).toBeGreaterThanOrEqual(0);
    // The stylesheet ships with the shell, not with the island's late fill.
    expect(link).toBeLessThan(hole);
    expect(fill).toBeGreaterThan(hole);
  });

  it("hydrates data read by server components through the capability", async () => {
    const userResource = dataResource<[string], { name: string }>({
      key: (id: string) => ["decode-user", id],
      load: () => ({ name: "Grace" }),
    });

    function Profile() {
      const user = readData(userResource, "one");
      return createElement("span", null, user.name);
    }

    const hydrated: unknown[] = [];
    const { decode } = decodeRender(createElement(Profile, null), {
      hydrate: (entries) => {
        hydrated.push(...entries);
        return true;
      },
    });

    const root = payloadContent(await decode) as FigElement;
    expect(root.props.children).toBe("Grace");
    expect(hydrated).toEqual([
      { key: ["decode-user", "one"], value: { name: "Grace" } },
    ]);
  });

  it.each(["hidden", "visible"] as const)(
    "preserves a %s Activity boundary through Payload and HTML rendering",
    async (mode) => {
      const { decode } = decodeRender(
        createElement(
          Activity,
          { key: "panel", mode },
          createElement("span", null, "panel content"),
        ),
      );
      const root = payloadContent(await decode) as FigElement;
      expect(root.type).toBe(Activity);
      expect(root.key).toBe("panel");
      expect(root.props.mode).toBe(mode);
      const { html } = await prerender(root);
      expect(html).toContain("<span>panel content</span>");
      expect(html.includes("<template data-fig-activity")).toBe(
        mode === "hidden",
      );
    },
  );

  it("retains nested Activity boundaries around suspended server children", async () => {
    const pending = deferred<string>();
    function Message() {
      return createElement("span", null, readPromise(pending.promise));
    }
    const { decode, done } = decodeRender(
      createElement(
        Activity,
        { mode: "hidden" },
        createElement(
          Activity,
          { mode: "visible" },
          createElement(
            Suspense,
            { fallback: "loading" },
            createElement(Message, null),
          ),
        ),
      ),
    );
    const root = payloadContent(await decode) as FigElement;
    expect(root.type).toBe(Activity);
    expect((root.props.children as FigElement).type).toBe(Activity);
    pending.resolve("resolved");
    await done;
    const { html } = await prerender(root);
    expect(html).toContain("<template data-fig-activity");
    expect(html).toContain("<span>resolved</span>");
    expect(html).not.toContain("loading");
  });

  it("round-trips request context provided at the render root", async () => {
    const SessionContext = createContext<string>("anonymous");

    function Who() {
      return createElement("span", null, readContext(SessionContext));
    }

    const { decode } = decodeRender(
      createElement(
        SessionContext,
        { value: "ada@example.com" },
        createElement(Who, null),
      ),
    );

    const root = payloadContent(await decode) as FigElement;
    expect(root.props.children).toBe("ada@example.com");
  });

  it("rejects a failed hole with the onError digest while the tree stays fulfilled", async () => {
    const failure = Promise.reject(new Error("secret database details"));
    failure.catch(() => undefined);

    function Failing(): FigNode {
      readPromise(failure);
      return null;
    }

    function Page() {
      return createElement(
        "div",
        null,
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(Failing, null),
        ),
      );
    }

    const { decode, done } = decodeRender(createElement(Page, null), {
      render: { onError: () => ({ digest: "digest-7" }) },
    });

    const root = payloadContent(await decode) as FigElement;
    expect(await done).toEqual({ status: "complete" });

    const suspense = root.props.children as FigElement;
    let thrown: unknown;
    try {
      renderNode(suspense.props.children as FigElement);
    } catch (error) {
      thrown = error;
    }
    expect((thrown as { digest?: string }).digest).toBe("digest-7");
    expect(String(thrown)).not.toContain("secret database details");
  });

  it("passes streamed asset rows to prepareAssets and gates the dependent reveal", async () => {
    const gate = deferred<void>();
    const prepared: unknown[] = [];

    function Styled() {
      return assets(
        [stylesheet("/styled.css", { precedence: "default" })],
        createElement("section", null, "styled content"),
      );
    }

    const { decode } = decodeRender(createElement(Styled, null), {
      prepareAssets: (list) => {
        prepared.push(...list);
        return gate.promise;
      },
    });

    let revealed = false;
    void decode.then(() => {
      revealed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prepared).toMatchObject([
      { href: "/styled.css", kind: "stylesheet", precedence: "default" },
    ]);
    expect(revealed).toBe(false);

    gate.resolve(undefined);
    const root = payloadContent(await decode) as FigElement;
    expect(root.type).toBe("section");
  });

  it("gates the outlined hole — not the enclosing tree — on assets discovered in a suspended subtree", async () => {
    const gate = deferred<void>();
    const content = deferred<string>();
    const prepared: unknown[] = [];

    function Inner(): FigNode {
      return createElement("p", null, readPromise(content.promise));
    }

    function Styled() {
      return assets([stylesheet("/hole.css")], createElement(Inner, null));
    }

    function Page() {
      return createElement(
        "div",
        null,
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(Styled, null),
        ),
      );
    }

    const { decode, done, result } = decodeRender(createElement(Page, null), {
      prepareAssets: (list) => {
        prepared.push(...list);
        return gate.promise;
      },
    });

    // The root reveals ungated, yet the assets row is already on the wire —
    // preload starts before the hole's content settles.
    const root = payloadContent(await decode) as FigElement;
    expect(root.type).toBe("div");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prepared).toMatchObject([{ href: "/hole.css", kind: "stylesheet" }]);

    content.resolve("styled");
    await result.allReady;
    // Ingestion completes while the gate is still held: gates delay reveal,
    // not arrival.
    expect(await done).toEqual({ status: "complete" });

    const suspense = root.props.children as FigElement;
    const hole = suspense.props.children as FigElement;
    let thrown: unknown;
    try {
      renderNode(hole);
    } catch (error) {
      thrown = error;
    }
    expect(typeof (thrown as PromiseLike<unknown>)?.then).toBe("function");

    gate.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const filled = renderNode(hole) as FigElement;
    expect(filled.type).toBe("p");
    expect(filled.props.children).toBe("styled");
  });

  it("rejects unresolved holes when the decode aborts mid-stream", async () => {
    const never = deferred<string>();

    function Hung(): FigNode {
      return createElement("p", null, readPromise(never.promise));
    }

    function Page() {
      return createElement(
        "div",
        null,
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(Hung, null),
        ),
      );
    }

    const controller = new AbortController();
    const { decode, done } = decodeRender(createElement(Page, null), {
      signal: controller.signal,
    });

    const root = payloadContent(await decode) as FigElement;
    controller.abort("superseded");
    expect(await done).toEqual({ status: "aborted" });

    const suspense = root.props.children as FigElement;
    let thrown: unknown;
    try {
      renderNode(suspense.props.children as FigElement);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ name: "PayloadDecodeAbortedError" });
  });

  it("dev-throws client APIs during payload render", async () => {
    function Stateful() {
      const [count] = useState(0);
      return createElement("span", null, count);
    }

    const { decode } = decodeRender(createElement(Stateful, null));

    await expect(decode).rejects.toThrow(
      "useState cannot be used during payload render: serialized components are render-only.",
    );

    function Optimistic() {
      const [value] = useOptimistic("initial");
      return createElement("span", null, value);
    }

    await expect(
      decodeRender(createElement(Optimistic, null)).decode,
    ).rejects.toThrow(
      "useOptimistic cannot be used during payload render: serialized components are render-only.",
    );
  });
});
