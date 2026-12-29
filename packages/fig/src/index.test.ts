import { describe, expect, it, vi } from "vitest";
import {
  assets,
  clientReference,
  createContext,
  createElement,
  createMixin,
  ErrorBoundary,
  Fragment,
  font,
  isValidElement,
  lazy,
  meta,
  modulepreload,
  preload,
  readContext,
  readPromise,
  Suspense,
  stylesheet,
  title,
  transition,
  useActionState,
  useCallback,
  useSyncExternalStore,
  useId,
  useDeferredValue,
  useMemo,
  useOptimistic,
  useState,
  useTransition,
  ViewTransition,
} from "./index.ts";
import {
  Assets,
  assetResourceDestination,
  assetResourceFromHostAttributes,
  assetResourceFromHostProps,
  assetResourceHostProps,
  assetResourceKey,
  clientReferenceAssets,
  createPortalNode,
  isAssets,
  isContext,
  isErrorBoundary,
  isPortal,
  isSuspense,
  isViewTransition,
  preventAssetResourceHoist,
} from "./internal.ts";
import { jsx } from "./jsx-runtime.ts";

describe("@bgub/fig", () => {
  it("creates elements with keys and normalized children", () => {
    const element = createElement("div", { key: "a", id: "root" }, "hello", 1);

    expect(isValidElement(element)).toBe(true);
    expect(isValidElement({})).toBe(false);
    expect(element.type).toBe("div");
    expect(element.key).toBe("a");
    expect(element.props).toEqual({ id: "root", children: ["hello", 1] });
  });

  it("extracts an own enumerable key even when a proxy hides it from in", () => {
    const config = new Proxy({ key: "id" }, { has: () => false });
    const element = createElement("div", config);

    expect(element.key).toBe("id");
    expect(element.props).toEqual({});
  });

  it("ignores a key that a spread would not copy", () => {
    const getKey = vi.fn(() => "hidden");
    const config = Object.defineProperty({ id: "a" }, "key", { get: getKey });
    const element = createElement("div", config);

    expect(element.key).toBe(null);
    expect(element.props).toEqual({ id: "a" });
    expect(getKey).not.toHaveBeenCalled();
  });

  it("accepts primitive configs from JavaScript callers", () => {
    // @ts-expect-error JavaScript callers can supply a primitive config.
    expect(createElement("div", 1).props).toEqual({});
  });

  it("extracts keys from automatic-runtime props", () => {
    const element = jsx("div", { id: "root", key: "spread-key" });
    const explicit = jsx("div", { key: "spread-key" }, "explicit-key");

    expect(element.key).toBe("spread-key");
    expect(element.props).toEqual({ id: "root" });
    expect(explicit.key).toBe("explicit-key");
    expect(explicit.props).toEqual({});
  });

  it("copies keyed element props with object-rest semantics (proto-safe, preserves symbols, ignores inherited keys)", () => {
    const raw = JSON.parse(
      '{"key":1,"id":"safe","__proto__":{"unsafeHTML":"<b>raw</b>"}}',
    ) as Record<string, unknown>;
    const protoElement = createElement("div", raw);
    expect(protoElement.key).toBe(1);
    expect(Object.getPrototypeOf(protoElement.props)).toBe(Object.prototype);
    expect(protoElement.props.unsafeHTML).toBeUndefined();
    expect(protoElement.props.id).toBe("safe");

    const marked = preventAssetResourceHoist({
      href: "/a.css",
      key: "sheet",
      rel: "stylesheet",
    });
    const symbolElement = createElement("link", marked);
    expect(symbolElement.key).toBe("sheet");
    expect(assetResourceFromHostProps("link", symbolElement.props)).toBeNull();

    const inherited = Object.create({
      inheritedProp: "nope",
      key: "inherited-key",
    }) as Record<string, unknown>;
    inherited.id = "own";
    const ownOnlyElement = createElement("div", inherited);
    expect(ownOnlyElement.key).toBeNull();
    expect(ownOnlyElement.props).toEqual({ id: "own" });
    expect(Object.hasOwn(ownOnlyElement.props, "inheritedProp")).toBe(false);
  });

  it("does not show mix to the mixins", () => {
    const keys: string[][] = [];
    const inspect = createMixin((context) => {
      keys.push(Object.keys(context.props));
    });
    const props = { id: "save", mix: inspect() };

    expect(createElement("button", props).props.mix).toBe(props.mix);
    expect(jsx("button", props).props).toEqual(props);
    expect(keys).toEqual([["id"], ["id"]]);
    expect(Object.keys(props)).toEqual(["id", "mix"]);
  });

  it("composes host mixins in order and retains their authored value", () => {
    const label = createMixin((context, value: string) => ({
      "aria-label": value,
      "data-host": context.type,
      role: context.props.role ?? "button",
    }));
    const nested = createMixin(() => [false, label("nested")]);

    const element = jsx("div", {
      mix: [label("first"), nested()],
      role: "link",
    });

    expect(element.props).toEqual({
      "aria-label": "nested",
      "data-host": "div",
      mix: expect.any(Array),
      role: "link",
    });
  });

  it("throws in dev when a mixin calls a hook during resolution", () => {
    const hooky = createMixin(() => {
      useState(0);
      return undefined;
    });

    expect(() => jsx("div", { mix: hooky() })).toThrow(
      "A mixin on <div> (slot 0) called useState.",
    );
    const foreignContext = {
      owns: () => false,
      [Symbol.for("fig.mixin-slot")]: "foreign",
      props: {},
      type: "span",
    };
    expect(() => hooky().type(foreignContext)).toThrow(
      "A mixin on <span> (slot foreign) called useState.",
    );
    expect(() => useState(0)).toThrow(
      "Hooks can only be called while rendering a component.",
    );
  });

  it("lets a mixin intentionally replace an authored host prop", () => {
    const buttonRole = createMixin(() => ({ role: "button" }));

    expect(jsx("div", { mix: buttonRole(), role: "link" }).props.role).toBe(
      "button",
    );
  });

  it("leaves component mix props for the component to forward", () => {
    const behavior = createMixin(() => ({ role: "button" }));
    const mix = behavior();
    const Component = () => null;

    expect(createElement(Component, { mix }).props.mix).toBe(mix);
  });

  it("rejects mixins that replace host tree props", () => {
    const invalid = createMixin(() => ({ children: "replacement" }));

    expect(() => jsx("div", { mix: invalid() })).toThrow(
      "A mixin on <div> cannot return children, key, or unsafeHTML.",
    );
  });

  it("supports fragments as element types", () => {
    const element = createElement(Fragment, null, "child");

    expect(element.type).toBe(Fragment);
    expect(element.props.children).toBe("child");
  });

  it("supports Suspense as a special element type", () => {
    const element = createElement(Suspense, { fallback: "Loading" }, "Loaded");
    const emptyFallback = createElement(Suspense, null, "Loaded");

    expect(isSuspense(Suspense)).toBe(true);
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(Suspense);
    expect(element.props).toEqual({
      fallback: "Loading",
      children: "Loaded",
    });
    expect(emptyFallback.props).toEqual({ children: "Loaded" });
  });

  it("supports ViewTransition as a special element type", () => {
    const element = createElement(
      ViewTransition,
      { default: "fade", name: "card" },
      "Loaded",
    );

    expect(isViewTransition(ViewTransition)).toBe(true);
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(ViewTransition);
    expect(element.props).toEqual({
      default: "fade",
      name: "card",
      children: "Loaded",
    });
  });

  it("supports ErrorBoundary as a special element type", () => {
    const element = createElement(
      ErrorBoundary,
      { fallback: "Crashed" },
      "Loaded",
    );

    expect(isErrorBoundary(ErrorBoundary)).toBe(true);
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(ErrorBoundary);
    expect(element.props).toEqual({
      fallback: "Crashed",
      children: "Loaded",
    });
  });

  it("creates lazy component types", () => {
    function Message({ label }: { label: string }) {
      return createElement("span", null, label);
    }

    const LazyMessage = lazy(() => Promise.resolve(Message));
    const element = createElement(LazyMessage, { label: "Ready" });

    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(LazyMessage);
    expect(element.props).toEqual({ label: "Ready" });
  });

  it("keeps lazy loaders and client-reference SSR props component-shaped", () => {
    function Message({ label }: { label: string }) {
      return createElement("span", null, label);
    }
    const MarkedMessage = Object.assign(Message, { marker: "implementation" });
    const LazyMarkedMessage = lazy(() => Promise.resolve(MarkedMessage));

    const Reference = clientReference<{ label: string }>({
      id: "./Message.tsx",
      ssr: Message,
    });
    const InferredReference = clientReference({
      id: "./InferredMessage.tsx",
      ssr: Message,
    });

    expect(Reference.ssr).toBe(Message);
    expect(createElement(InferredReference, { label: "Ready" }).props).toEqual({
      label: "Ready",
    });
    expect("marker" in LazyMarkedMessage).toBe(false);
    // @ts-expect-error lazy wrappers preserve props, not implementation statics.
    void LazyMarkedMessage.marker;

    // @ts-expect-error lazy loaders must resolve to components, not host types.
    lazy(() => Promise.resolve("span"));
    clientReference<{ label: string }>({
      id: "./InvalidMessage.tsx",
      // @ts-expect-error the SSR implementation must accept the reference props.
      ssr: (_props: { count: number }) => null,
    });
  });

  it("creates resource wrappers", () => {
    const style = stylesheet("/app.css", { precedence: "app" });
    const element = assets(style, "child");

    expect(isAssets(Assets)).toBe(true);
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(Assets);
    expect(element.props).toEqual({
      children: "child",
      assets: style,
    });
  });

  it("uses native HTML names in asset descriptor options", () => {
    expect(
      preload("/hero.png", "image", {
        crossorigin: "anonymous",
        fetchpriority: "high",
      }),
    ).toEqual({
      as: "image",
      crossorigin: "anonymous",
      fetchpriority: "high",
      href: "/hero.png",
      kind: "preload",
    });
    expect(meta({ "http-equiv": "refresh", content: "30" })).toEqual({
      "http-equiv": "refresh",
      content: "30",
      kind: "meta",
    });

    // @ts-expect-error metadata needs exactly one identity.
    meta({});
    // @ts-expect-error named metadata requires content.
    meta({ name: "description" });
    // @ts-expect-error metadata identities are mutually exclusive.
    meta({ charset: "utf-8", content: "x", name: "description" });
  });

  it("retains eager asset resources on a client reference", () => {
    const css = stylesheet("/assets/Counter.css");
    const js = preload("/assets/Counter.js", "script");
    const Counter = clientReference({
      id: "./Counter.tsx",
      assets: [css, js],
    });

    expect(Counter.id).toBe("./Counter.tsx");
    expect(clientReferenceAssets(Counter)).toEqual([css, js]);
  });

  it("normalizes a single client-reference resource to a list", () => {
    const css = stylesheet("/assets/Counter.css");
    const Counter = clientReference({
      id: "./Counter.tsx",
      assets: css,
    });

    expect(clientReferenceAssets(Counter)).toEqual([css]);
  });

  it("resolves lazy client-reference resources at read time", () => {
    let calls = 0;
    const Counter = clientReference({
      id: "./Counter.tsx",
      assets: () => {
        calls += 1;
        return [stylesheet(`/assets/Counter.${calls}.css`)];
      },
    });

    // Not resolved until read, then resolved on each call (a manifest may load
    // after the reference is defined).
    expect(calls).toBe(0);
    expect(clientReferenceAssets(Counter)).toEqual([
      stylesheet("/assets/Counter.1.css"),
    ]);
    expect(clientReferenceAssets(Counter)).toEqual([
      stylesheet("/assets/Counter.2.css"),
    ]);
    expect(calls).toBe(2);
  });

  it("normalizes a lazy resource thunk that yields nothing to an empty list", () => {
    const Counter = clientReference({
      id: "./Counter.tsx",
      // A missing manifest entry can make a typed thunk return undefined at
      // runtime; the resolver must not leak a non-array.
      assets: () => undefined as never,
    });

    expect(clientReferenceAssets(Counter)).toEqual([]);
  });

  it("defaults client-reference resources to an empty list", () => {
    const Counter = clientReference({
      id: "./Counter.tsx",
    });

    expect(Counter.assets).toBeUndefined();
    expect(clientReferenceAssets(Counter)).toEqual([]);
  });

  it("keys a font in the shared preload-font space", () => {
    // A font is loaded as <link rel="preload" as="font">, so it must key
    // identically to an equivalent preload across every package.
    expect(assetResourceKey(font("/a.woff2", "font/woff2"))).toBe(
      "preload:font:/a.woff2",
    );
    expect(assetResourceKey(preload("/a.woff2", "font"))).toBe(
      "preload:font:/a.woff2",
    );
  });

  it("keys modulepreloads separately from classic script preloads", () => {
    expect(assetResourceKey(modulepreload("/chunk.js"))).toBe(
      "modulepreload:/chunk.js",
    );
    expect(assetResourceKey(preload("/chunk.js", "script"))).toBe(
      "preload:script:/chunk.js",
    );
  });

  it("keys responsive image preloads by srcset and sizes", () => {
    expect(
      assetResourceKey(
        preload("/fallback.jpg", "image", {
          imagesizes: "100vw",
          imagesrcset: "/small.jpg 400w, /large.jpg 800w",
        }),
      ),
    ).toBe("preload:image:/small.jpg 400w, /large.jpg 800w\n100vw");
  });

  it("applies responsive selection only to non-empty image source sets", () => {
    const resource = preload("/app.js", "script", {
      imagesizes: "100vw",
      imagesrcset: "/small.jpg 400w, /large.jpg 800w",
    });

    expect(assetResourceKey(resource)).toBe("preload:script:/app.js");
    expect(assetResourceHostProps(resource)).toEqual({
      as: "script",
      href: "/app.js",
      imagesizes: "100vw",
      rel: "preload",
    });

    const empty = preload("/fallback.jpg", "image", {
      imagesizes: "100vw",
      imagesrcset: "",
    });
    expect(assetResourceKey(empty)).toBe("preload:image:/fallback.jpg");
    expect(assetResourceHostProps(empty)).toEqual({
      as: "image",
      href: "/fallback.jpg",
      imagesizes: "100vw",
      rel: "preload",
    });
  });

  it("keeps the href of a non-preload link that carries an image source set", () => {
    const sheet = stylesheet("/a.css", { imagesrcset: "/a.png 1x" } as never);

    expect(assetResourceHostProps(sheet)).toEqual({
      href: "/a.css",
      rel: "stylesheet",
    });
  });

  it("reads each meta attribute once", () => {
    const reads: string[] = [];
    const attributes: Record<string, string> = {
      content: "Fig",
      name: "description",
    };

    expect(
      assetResourceFromHostAttributes("meta", (name) => {
        reads.push(name);
        return attributes[name];
      }),
    ).toEqual({ content: "Fig", kind: "meta", name: "description" });
    expect(reads).toEqual([...new Set(reads)]);
  });

  it("fills owned asset host props in place", () => {
    const props: Record<string, string | true> = {
      "data-fig-hydration-skip": true,
    };

    expect(
      assetResourceHostProps(
        stylesheet("/app.css", { media: "screen", precedence: "app" }),
        props,
      ),
    ).toBe(props);
    expect(props).toEqual({
      "data-fig-hydration-skip": true,
      "data-precedence": "app",
      href: "/app.css",
      media: "screen",
      rel: "stylesheet",
    });
  });

  it("collapses every title to the singleton key", () => {
    expect(assetResourceKey(title("A"))).toBe("title");
    // Other kinds still honor an explicit key.
    expect(
      assetResourceKey(meta({ name: "robots", content: "", key: "r" })),
    ).toBe("meta:r");
  });

  it("classifies resource destinations", () => {
    expect(assetResourceDestination(title("Fig"))).toBe("head");
    expect(assetResourceDestination(stylesheet("/app.css"))).toBe("stream");
    expect(assetResourceDestination(modulepreload("/chunk.js"))).toBe("stream");
  });

  it("lowers host resource props", () => {
    expect(
      assetResourceFromHostProps("link", {
        href: "/app.css",
        precedence: "app",
        rel: "stylesheet",
      }),
    ).toEqual({
      href: "/app.css",
      kind: "stylesheet",
      precedence: "app",
    });
    expect(
      assetResourceFromHostProps("title", { children: ["Fig", " ", 1] }),
    ).toEqual({ kind: "title", value: "Fig 1" });
    expect(
      assetResourceFromHostProps("title", {
        children: "Structured name",
        itemprop: "name",
      }),
    ).toBeNull();
    expect(
      assetResourceFromHostProps("meta", {
        content: "Fig",
        name: "description",
      }),
    ).toEqual({ content: "Fig", kind: "meta", name: "description" });
    expect(
      assetResourceFromHostProps("meta", {
        charset: "utf-8",
        content: "Fig",
        name: "description",
      }),
    ).toBeNull();
    expect(
      assetResourceFromHostProps("script", {
        async: true,
        src: "/async.js",
      }),
    ).toEqual({
      async: true,
      crossorigin: undefined,
      defer: false,
      kind: "script",
      module: false,
      src: "/async.js",
    });
    expect(
      assetResourceFromHostProps("script", { src: "/ordered.js" }),
    ).toBeNull();
    expect(
      assetResourceFromHostProps("link", {
        fetchpriority: "high",
        href: "/chunk.js",
        rel: "modulepreload",
      }),
    ).toEqual({
      fetchpriority: "high",
      href: "/chunk.js",
      kind: "modulepreload",
    });
    expect(
      assetResourceFromHostProps("link", {
        as: "image",
        imagesizes: "100vw",
        imagesrcset: "/small.jpg 400w, /large.jpg 800w",
        rel: "preload",
      }),
    ).toEqual({
      as: "image",
      crossorigin: undefined,
      fetchpriority: undefined,
      href: undefined,
      imagesizes: "100vw",
      imagesrcset: "/small.jpg 400w, /large.jpg 800w",
      kind: "preload",
      referrerpolicy: undefined,
      type: undefined,
    });
    expect(
      assetResourceFromHostProps(
        "link",
        preventAssetResourceHoist({ href: "/route.css", rel: "stylesheet" }),
      ),
    ).toBeNull();
  });

  it("reads host resources from attributes", () => {
    const attributes = new Map([
      ["rel", "stylesheet"],
      ["href", "/app.css"],
    ]);

    expect(
      assetResourceFromHostAttributes("link", (name) => attributes.get(name)),
    ).toEqual({ href: "/app.css", kind: "stylesheet" });

    const scriptAttributes = new Map([
      ["async", ""],
      ["src", "/async.js"],
    ]);
    expect(
      assetResourceFromHostAttributes("script", (name) =>
        scriptAttributes.get(name),
      ),
    ).toEqual({
      async: true,
      crossorigin: undefined,
      defer: false,
      kind: "script",
      module: false,
      src: "/async.js",
    });

    expect(
      assetResourceFromHostAttributes("script", (name) =>
        name === "src" ? "/ordered.js" : undefined,
      ),
    ).toEqual({
      async: false,
      crossorigin: undefined,
      defer: false,
      kind: "script",
      module: false,
      src: "/ordered.js",
    });
  });

  it("creates portal nodes", () => {
    const target = {};
    const portal = createPortalNode("child", target, "modal");

    expect(isPortal(portal)).toBe(true);
    expect(portal.children).toBe("child");
    expect(portal.key).toBe("modal");
    expect(portal.target).toBe(target);
  });

  it("creates callable contexts", () => {
    const Theme = createContext("light");
    const element = createElement(Theme, { value: "dark" }, "child");

    expect(isContext(Theme)).toBe(true);
    expect(Theme.defaultValue).toBe("light");
    expect(element.type).toBe(Theme);
    expect(element.props).toEqual({ value: "dark", children: "child" });
  });

  it("throws when hooks are called outside render", () => {
    expect(() => useState(0)).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() => useOptimistic("value")).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() =>
      useActionState((state: number, _signal: AbortSignal) => state, 0),
    ).toThrow("Hooks can only be called while rendering a component.");
    expect(() => useMemo(() => 1, [])).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() => useCallback(() => undefined, [])).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() => useId()).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() => useDeferredValue("value")).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() => useTransition()).toThrow(
      "Hooks can only be called while rendering a component.",
    );
    expect(() =>
      useSyncExternalStore(
        () => () => undefined,
        () => "snapshot",
      ),
    ).toThrow("Hooks can only be called while rendering a component.");
  });

  it("throws when read APIs are called outside render", () => {
    const Theme = createContext("light");

    expect(() => readContext(Theme)).toThrow(
      "readContext can only be called while rendering a component.",
    );
    expect(() => readPromise(Promise.resolve("done"))).toThrow(
      "readPromise can only be called while rendering a component.",
    );
  });

  it("runs transition callbacks without a renderer", () => {
    expect(transition(() => "done")).toBe("done");
  });
});

describe("mixin property ownership", () => {
  it("tracks the last writer even when a later mixin writes the same value", () => {
    const owners: Array<(prop: string) => boolean> = [];
    const write = createMixin((context, props: Record<string, unknown>) => {
      owners.push(context.owns);
      return props;
    });
    jsx("div", {
      mix: [
        write({ "aria-labelledby": "title", id: "host" }),
        write({ "aria-labelledby": "title" }),
      ],
    });
    expect(owners[0]!("aria-labelledby")).toBe(false);
    expect(owners[1]!("aria-labelledby")).toBe(true);
    expect(owners[0]!("id")).toBe(true);
    expect(owners[1]!("id")).toBe(false);
  });

  it("attributes nested returned props to their own mixin and preserves explicit removals", () => {
    const owners: Array<(prop: string) => boolean> = [];
    const remove = createMixin((context) => {
      owners.push(context.owns);
      return { id: undefined };
    });
    const parent = createMixin((context) => {
      owners.push(context.owns);
      return { id: "parent", mix: remove() };
    });
    const element = jsx("div", { mix: parent() });
    expect(element.props.id).toBeUndefined();
    expect(owners[0]!("id")).toBe(false);
    expect(owners[1]!("id")).toBe(true);
  });

  it("keeps ownership isolated between host resolutions", () => {
    const owns: Array<(prop: string) => boolean> = [];
    const write = createMixin((context) => {
      owns.push(context.owns);
      return { id: "owned" };
    });
    const override = createMixin(() => ({ id: "other" }));
    jsx("div", { mix: write() });
    jsx("div", { mix: [write(), override()] });
    expect(owns[0]!("id")).toBe(true);
    expect(owns[1]!("id")).toBe(false);
  });
});
