// @vitest-environment happy-dom
import { createElement } from "@bgub/fig";
import { flushSync, hydrateRoot } from "@bgub/fig-dom";
import { DEV_STYLES_ATTR } from "@tanstack/router-core";
import type { AnyRouteMatch, AnyRouter, Manifest } from "@tanstack/router-core";
import { describe, expect, it } from "vitest";
import { collectRouteAssets, renderRouterHeadTags } from "./route-assets.ts";

describe("TanStack route asset translation", () => {
  it("retires Start's development stylesheet after hydration while keeping route CSS", () => {
    const href = "data:text/css,/*dev-styles*/";
    const { links, resources } = collectRouteAssets(
      { options: {} } as unknown as AnyRouter,
      { routeId: "__root__" } as AnyRouteMatch,
      {
        routes: {
          __root__: { css: [{ href, [DEV_STYLES_ATTR]: true }, "/app.css"] },
        },
      },
    );
    expect(resources).toMatchObject([{ kind: "stylesheet", href: "/app.css" }]);
    expect(links).toMatchObject([{ attrs: { href, [DEV_STYLES_ATTR]: true } }]);

    document.head.innerHTML = `<link rel="stylesheet" href="${href}" ${DEV_STYLES_ATTR}>`;
    const errors: unknown[] = [];
    const root = flushSync(() =>
      hydrateRoot(document.head, renderRouterHeadTags(links), {
        onRecoverableError: (error) => errors.push(error),
      }),
    );
    try {
      expect(errors).toEqual([]);
      expect(document.head.querySelector("link")).toBeNull();
      flushSync(() => root.render(renderRouterHeadTags(links)));
      expect(document.head.querySelector("link")).toBeNull();

      // Shifting the retired dev link past newly added non-hoisted head tags
      // must keep its instance mounted instead of re-inserting the stale sheet.
      let reinserted = 0;
      const appendChild = document.head.appendChild.bind(document.head);
      const insertBefore = document.head.insertBefore.bind(document.head);
      document.head.appendChild = ((node: Node) => {
        if ((node as Element).hasAttribute?.(DEV_STYLES_ATTR)) reinserted += 1;
        return appendChild(node);
      }) as typeof document.head.appendChild;
      document.head.insertBefore = ((node: Node, before: Node | null) => {
        if ((node as Element).hasAttribute?.(DEV_STYLES_ATTR)) reinserted += 1;
        return insertBefore(node, before);
      }) as typeof document.head.insertBefore;
      try {
        flushSync(() =>
          root.render(
            renderRouterHeadTags([
              { tag: "link", attrs: { rel: "icon", href: "/favicon.ico" } },
              ...links,
            ]),
          ),
        );
      } finally {
        document.head.appendChild = appendChild;
        document.head.insertBefore = insertBefore;
      }
      expect(reinserted).toBe(0);
      expect(
        document.head.querySelector(`link[${DEV_STYLES_ATTR}]`),
      ).toBeNull();
    } finally {
      root.unmount();
      document.head.replaceChildren();
    }
  });

  it("adopts server-rendered inline CSS into the hydration placeholder", () => {
    const css = ".app { color: rebeccapurple; }";
    document.head.innerHTML = `<style data-tsr-inline-css>${css}</style>`;
    const recoverableErrors: unknown[] = [];

    const root = flushSync(() =>
      hydrateRoot(
        document.head,
        renderRouterHeadTags([
          {
            tag: "style",
            attrs: { suppressHydrationWarning: true },
            inlineCss: true,
          },
        ]),
        { onRecoverableError: (error) => recoverableErrors.push(error) },
      ),
    );

    try {
      expect(recoverableErrors).toEqual([]);
      expect(document.head.querySelector("style")?.textContent).toBe(css);
    } finally {
      root.unmount();
      document.head.replaceChildren();
    }
  });

  it("retains inline CSS when a non-global document recovers hydration", () => {
    const css = ".app { color: rebeccapurple; }";
    const serverDocument = document.implementation.createHTMLDocument("");
    serverDocument.head.innerHTML = `<style data-tsr-inline-css>${css}</style>`;
    serverDocument.body.innerHTML = "<main>Server</main>";
    const recoverableErrors: unknown[] = [];

    const root = flushSync(() =>
      hydrateRoot(
        serverDocument,
        createElement(
          "html",
          null,
          createElement(
            "head",
            null,
            renderRouterHeadTags(
              [
                {
                  tag: "style",
                  attrs: { suppressHydrationWarning: true },
                  inlineCss: true,
                },
              ],
              serverDocument,
            ),
          ),
          createElement("body", null, createElement("main", null, "Client")),
        ),
        { onRecoverableError: (error) => recoverableErrors.push(error) },
      ),
    );

    try {
      expect(recoverableErrors).toHaveLength(1);
      expect(serverDocument.head.querySelector("style")?.textContent).toBe(css);
      expect(serverDocument.body.textContent).toBe("Client");
    } finally {
      root.unmount();
    }
  });

  it("collects blocking styles before generated module preloads", () => {
    const router = { options: {} } as unknown as AnyRouter;
    const match = {
      links: [{ href: "/route.css", rel: "stylesheet" }],
      routeId: "/route",
    } as unknown as AnyRouteMatch;
    const manifest: Manifest = {
      routes: {
        "/route": {
          css: ["/manifest.css"],
          preloads: ["/manifest.js"],
        },
      },
    };

    const result = collectRouteAssets(router, match, manifest);

    expect(result.resources).toMatchObject([
      { href: "/route.css", kind: "stylesheet" },
      { href: "/manifest.css", kind: "stylesheet" },
      { href: "/manifest.js", kind: "modulepreload" },
    ]);
  });

  it("separates Fig assets from explicitly positioned tags", () => {
    const router = {
      options: {
        assetCrossOrigin: {
          script: "anonymous",
          stylesheet: "use-credentials",
        },
        ssr: { nonce: "route-nonce" },
      },
    } as unknown as AnyRouter;
    const match = {
      headScripts: [
        { async: true, src: "/head-async.js" },
        { id: "head-ordered", src: "/head-ordered.js" },
      ],
      links: [
        { href: "/route.css", precedence: "route", rel: "stylesheet" },
        { href: "https://assets.example", rel: "preconnect" },
        {
          as: "font",
          crossOrigin: "anonymous",
          fetchPriority: "high",
          href: "/font.woff2",
          rel: "preload",
          referrerPolicy: "no-referrer",
          type: "font/woff2",
        },
        { href: "/route.js", rel: "modulepreload" },
        { href: "/favicon.ico", rel: "icon" },
      ],
      routeId: "/route",
      scripts: [
        { async: true, src: "/body-async.js" },
        { id: "body-ordered", src: "/body-ordered.js" },
      ],
    } as unknown as AnyRouteMatch;
    const manifest: Manifest = {
      routes: {
        "/route": {
          css: ["/manifest.css"],
          preloads: ["/manifest.js"],
          scripts: [
            {
              attrs: {
                async: true,
                crossOrigin: "anonymous",
                crossorigin: "use-credentials",
                src: "/manifest-async.js",
              },
            },
            { attrs: { src: "/manifest-ordered.js" } },
          ],
        },
      },
    };

    const result = collectRouteAssets(router, match, manifest);

    expect(result.resources).toMatchObject([
      { href: "/route.css", kind: "stylesheet", precedence: "route" },
      { href: "https://assets.example", kind: "preconnect" },
      {
        as: "font",
        crossorigin: "anonymous",
        fetchpriority: "high",
        href: "/font.woff2",
        kind: "preload",
        referrerpolicy: "no-referrer",
        type: "font/woff2",
      },
      { href: "/route.js", kind: "modulepreload" },
      {
        crossorigin: "use-credentials",
        href: "/manifest.css",
        kind: "stylesheet",
      },
      {
        crossorigin: "anonymous",
        href: "/manifest.js",
        kind: "modulepreload",
      },
      { async: true, kind: "script", src: "/head-async.js" },
      { async: true, kind: "script", src: "/body-async.js" },
      {
        async: true,
        crossorigin: "use-credentials",
        kind: "script",
        src: "/manifest-async.js",
      },
    ]);
    expect(result.links).toEqual([
      {
        attrs: {
          href: "/favicon.ico",
          nonce: "route-nonce",
          rel: "icon",
        },
        tag: "link",
      },
    ]);
    expect(result.headScripts).toEqual([
      {
        attrs: {
          id: "head-ordered",
          nonce: "route-nonce",
          src: "/head-ordered.js",
          suppressHydrationWarning: true,
        },
        children: undefined,
        tag: "script",
      },
    ]);
    expect(result.scripts.map((tag) => tag.attrs?.src)).toEqual([
      "/body-ordered.js",
      "/manifest-ordered.js",
    ]);
  });

  it("omits default fetchPriority on manifest script preloads across module and IIFE formats", () => {
    const router = {
      options: { assetCrossOrigin: { script: "anonymous" } },
    } as unknown as AnyRouter;

    const moduleResult = collectRouteAssets(
      router,
      {
        links: [
          {
            crossOrigin: "anonymous",
            href: "/route.js",
            rel: "modulepreload",
          },
        ],
        routeId: "/route",
      } as unknown as AnyRouteMatch,
      {
        routes: {
          "/route": {
            preloads: ["/route.js", "/manifest-only.js"],
          },
        },
      },
    );

    expect(moduleResult.resources).toEqual([
      {
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/route.js",
        kind: "modulepreload",
      },
      {
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/route.js",
        kind: "modulepreload",
      },
      {
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/manifest-only.js",
        kind: "modulepreload",
      },
    ]);

    const iifeResult = collectRouteAssets(
      router,
      {
        links: [
          {
            as: "script",
            crossOrigin: "anonymous",
            href: "/route.js",
            rel: "preload",
          },
        ],
        routeId: "/route",
      } as unknown as AnyRouteMatch,
      {
        routes: {
          "/route": {
            preloads: ["/route.js", "/manifest-only.js"],
          },
        },
        scriptFormat: "iife",
      },
    );

    expect(iifeResult.resources).toMatchObject([
      {
        as: "script",
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/route.js",
        kind: "preload",
      },
      {
        as: "script",
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/route.js",
        kind: "preload",
      },
      {
        as: "script",
        crossorigin: "anonymous",
        fetchpriority: undefined,
        href: "/manifest-only.js",
        kind: "preload",
      },
    ]);
  });

  it("keeps conflicting authored route preloads intact for registry conflict checks", () => {
    const router = { options: {} } as unknown as AnyRouter;
    const result = collectRouteAssets(
      router,
      {
        links: [
          { fetchPriority: "high", href: "/route.js", rel: "modulepreload" },
          { fetchPriority: "low", href: "/route.js", rel: "modulepreload" },
        ],
        routeId: "/route",
      } as unknown as AnyRouteMatch,
      { routes: {} },
    );

    expect(result.resources).toEqual([
      {
        crossorigin: undefined,
        fetchpriority: "high",
        href: "/route.js",
        kind: "modulepreload",
      },
      {
        crossorigin: undefined,
        fetchpriority: "low",
        href: "/route.js",
        kind: "modulepreload",
      },
    ]);
  });

  it("caches each immutable match asset plan", () => {
    const router = { isServer: true, options: {} } as unknown as AnyRouter;
    const match = { routeId: "/route" } as unknown as AnyRouteMatch;
    const manifest: Manifest = { routes: {} };

    expect(collectRouteAssets(router, match, manifest)).toBe(
      collectRouteAssets(router, match, manifest),
    );
  });

  it("does not cache route asset plans in the browser", () => {
    const router = { isServer: false, options: {} } as unknown as AnyRouter;
    const match = { routeId: "/route" } as unknown as AnyRouteMatch;
    const manifest: Manifest = { routes: {} };

    expect(collectRouteAssets(router, match, manifest)).not.toBe(
      collectRouteAssets(router, match, manifest),
    );
  });

  it("preserves camelCase aliases when the native attribute is undefined in any property order", () => {
    const camelFirst = renderRouterHeadTags([
      {
        tag: "meta",
        attrs: { className: "intro", class: undefined, name: "a" },
      },
    ]) as Array<{ props: Record<string, unknown> }>;
    const nativeFirst = renderRouterHeadTags([
      {
        tag: "meta",
        attrs: { class: undefined, className: "intro", name: "b" },
      },
    ]) as Array<{ props: Record<string, unknown> }>;
    const nativeDefined = renderRouterHeadTags([
      {
        tag: "meta",
        attrs: { className: "intro", class: "native", name: "c" },
      },
    ]) as Array<{ props: Record<string, unknown> }>;

    expect(camelFirst[0]?.props.class).toBe("intro");
    expect(camelFirst[0]?.props.className).toBeUndefined();
    expect(nativeFirst[0]?.props.class).toBe("intro");
    expect(nativeFirst[0]?.props.className).toBeUndefined();
    expect(nativeDefined[0]?.props.class).toBe("native");
    expect(nativeDefined[0]?.props.className).toBeUndefined();
  });
});
