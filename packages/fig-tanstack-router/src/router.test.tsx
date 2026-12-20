// @vitest-environment happy-dom
import {
  createElement,
  type FigNode,
  readPromise,
  Suspense,
  transition,
  useState,
  ViewTransition,
} from "@bgub/fig";
import { setTransitionHandler } from "@bgub/fig/internal";
import { createRoot, hydrateRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { enableViewTransitions } from "@bgub/fig-dom/view-transitions";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  type AnyRoute,
  type AnyRouter,
  createFileRoute,
  createLazyFileRoute,
  createMemoryHistory,
  createRouteMask,
  createRootRoute,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  getRouteApi,
  lazyRouteComponent,
  Link,
  linkOptions,
  type LinkProps,
  MatchRoute,
  Navigate,
  Outlet,
  redirect,
  RouterProvider,
  useBlocker,
  useCanGoBack,
  useLocation,
  useMatch,
  useMatches,
  useMatchRoute,
  useParams,
  useRouteContext,
  useRouterState,
  useSearch,
} from "./router.tsx";

enableViewTransitions();

declare module "./router.tsx" {
  interface FileRoutesByPath {
    "/generated": {
      fullPath: "/generated";
      id: "/generated";
      parentRoute: AnyRoute;
      path: "/generated";
      preLoaderRoute: AnyRoute;
    };
  }
}

type TestRouter = ReturnType<typeof makeRouter>;

declare module "@tanstack/router-core" {
  interface Register {
    router: TestRouter;
  }
}

const userRouteApi = getRouteApi("/users/$id");

const mountedRoots: Array<ReturnType<typeof createRoot>> = [];
const externalUrl: string = "https://example.com/";

afterEach(() => {
  vi.useRealTimers();
  for (const root of mountedRoots.splice(0)) root.unmount();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("@bgub/fig-tanstack-router", () => {
  it("creates generated file and lazy route records", () => {
    const route = createFileRoute("/generated")({ component: Home });
    const lazyRoute = createLazyFileRoute("/generated")({ component: User });

    expect(route.isRoot).toBe(false);
    expect(lazyRoute.options).toMatchObject({
      component: User,
      id: "/generated",
    });
  });

  it("validates reusable links and route masks without wrapping them", () => {
    const router = makeRouter();
    const reusableLink = { params: { id: "42" }, to: "/users/$id" } as const;
    const maskOptions = {
      from: "/users/$id",
      routeTree: router.routeTree,
      to: "/",
    } as const;

    expect(linkOptions(reusableLink)).toBe(reusableLink);
    expect(createRouteMask(maskOptions)).toBe(maskOptions);
  });

  it("preloads and suspends for a lazy route component once", async () => {
    let resolveModule:
      | ((module: { RouteComponent: typeof LazyContent }) => void)
      | undefined;
    const modulePromise = new Promise<{ RouteComponent: typeof LazyContent }>(
      (resolve) => {
        resolveModule = resolve;
      },
    );
    const importer = vi.fn(() => modulePromise);
    const Lazy = lazyRouteComponent(importer, "RouteComponent");
    const preload = Lazy.preload?.();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: createElement("span", null, "loading") },
          createElement(Lazy, { label: "loaded" }),
        ),
      ),
    );

    expect(container.textContent).toBe("loading");
    await act(async () => {
      resolveModule?.({ RouteComponent: LazyContent });
      await preload;
    });

    expect(container.textContent).toBe("loaded");
    expect(importer).toHaveBeenCalledOnce();
  });

  it("renders nested code routes and reacts to router navigation", async () => {
    const router = makeRouter();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForMatches(router));

    expect(container.querySelector("h1")?.textContent).toBe("Home at /");

    await act(() =>
      router.navigate({
        params: { id: "42" },
        search: { tab: "profile" },
        to: "/users/$id",
      }),
    );

    expect(container.querySelector("h1")?.textContent).toBe("User 42");
    expect(container.querySelector("p")?.textContent).toBe(
      'Search {"tab":"profile"}',
    );
    expect(container.querySelector("#active-user-route")?.textContent).toBe(
      "active",
    );
    expect(container.querySelector("#route-match-count")?.textContent).toBe(
      "2",
    );
    expect(router.routesById["/users/$id"].notFound().routeId).toBe(
      "/users/$id",
    );
  });

  it("merges RouterProvider options and partial context before loading", async () => {
    interface ProviderContext {
      label: string;
      preserved: string;
    }

    const rootRoute = createRootRouteWithContext<ProviderContext>()({
      component: Outlet,
    });
    const indexRoute = createRoute({
      component: () => createElement("h1", null, "provider"),
      getParentRoute: () => rootRoute,
      loader: ({ context }) => `${context.label}:${context.preserved}`,
      path: "/",
    });
    const router = createRouter({
      context: { label: "router", preserved: "kept" },
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([indexRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() =>
      root.render(
        createElement(RouterProvider, {
          context: { label: "provider" },
          defaultPreload: "render",
          router,
        }),
      ),
    );
    await act(() => waitForRouterIdle(router));

    expect(router.options.context).toEqual({
      label: "provider",
      preserved: "kept",
    });
    expect(router.options.defaultPreload).toBe("render");
    expect(router.stores.getMatchStore("/").get()?.loaderData).toBe(
      "provider:kept",
    );

    await act(() =>
      root.render(
        createElement(RouterProvider, {
          context: { label: "updated" },
          router,
        }),
      ),
    );
    await act(() => router.invalidate());
    await act(() => waitForRouterIdle(router));

    expect(router.options.context).toEqual({
      label: "updated",
      preserved: "kept",
    });
    expect(router.stores.getMatchStore("/").get()?.loaderData).toBe(
      "updated:kept",
    );
  });

  it("settles navigation lifecycle events after the winning transition", async () => {
    let resolveSlow: (() => void) | undefined;
    const slow = new Promise<void>((resolve) => {
      resolveSlow = resolve;
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const slowRoute = createRoute({
      component: () => createElement("h1", null, "slow"),
      getParentRoute: () => rootRoute,
      loader: () => slow,
      path: "slow",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, slowRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));

    const events: string[] = [];
    const unsubscribe = recordNavigationLifecycle(router, events);

    const navigation = router.navigate({ to: "/slow" } as never);
    await act(() => waitForRouterLoading(router));

    expect(container.querySelector("h1")?.textContent).toBe("home");
    expect(router.stores.status.get()).toBe("pending");

    resolveSlow?.();
    await act(() => navigation);
    await act(() => waitForNavigationLifecycle(router, events));

    expect(container.querySelector("h1")?.textContent).toBe("slow");
    expect(events).toEqual(navigationLifecycle);
    expect(router.stores.status.get()).toBe("idle");
    expect(router.stores.resolvedLocation.get()?.pathname).toBe("/slow");

    unsubscribe();
  });

  it("settles only the latest superseding navigation", async () => {
    let slowAborted = false;
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const slowRoute = createRoute({
      component: () => createElement("h1", null, "slow"),
      getParentRoute: () => rootRoute,
      loader: ({ abortController }) =>
        new Promise<void>((resolve) => {
          abortController.signal.addEventListener(
            "abort",
            () => {
              slowAborted = true;
              resolve();
            },
            { once: true },
          );
        }),
      path: "slow",
    });
    const fastRoute = createRoute({
      component: () => createElement("h1", null, "fast"),
      getParentRoute: () => rootRoute,
      path: "fast",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, slowRoute, fastRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));

    const events: string[] = [];
    const unsubscribe = recordNavigationLifecycle(router, events);

    const slowNavigation = router.navigate({ to: "/slow" } as never);
    await act(() => waitForRouterLoading(router));
    const fastNavigation = router.navigate({ to: "/fast" } as never);
    await act(() => Promise.all([slowNavigation, fastNavigation]));
    await act(() => waitForNavigationLifecycle(router, events));

    expect(slowAborted).toBe(true);
    expect(container.querySelector("h1")?.textContent).toBe("fast");
    expect(router.stores.resolvedLocation.get()?.pathname).toBe("/fast");
    expect(events).toEqual(navigationLifecycle);

    unsubscribe();
  });

  it("replaces a noncanonical initial browser location", async () => {
    let loads = 0;
    const rootRoute = createRootRoute({ component: Outlet });
    const userRoute = createRoute({
      component: () => createElement("h1", null, "user"),
      getParentRoute: () => rootRoute,
      loader: () => {
        loads += 1;
      },
      path: "users/$id",
      validateSearch: (search): { tab?: "profile" } => ({
        tab: search.tab === "profile" ? "profile" : undefined,
      }),
    });
    const router = createRouter({
      history: createMemoryHistory({
        initialEntries: ["/users/42/?tab=invalid"],
      }),
      routeTree: rootRoute.addChildren([userRoute]),
      trailingSlash: "never",
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForHref(router, "/users/42"));
    await act(() => waitForRouterIdle(router));

    expect(router.history.location.href).toBe("/users/42");
    expect(router.stores.resolvedLocation.get()?.publicHref).toBe("/users/42");
    expect(loads).toBe(1);
  });

  it("skips hydration loads and restores router integration on unmount", async () => {
    const router = makeRouter();
    router.ssr = { manifest: undefined };
    const load = vi.spyOn(router, "load");
    const unsubscribe = vi.fn();
    vi.spyOn(router.history, "subscribe").mockReturnValue(unsubscribe);
    const previousStartTransition = router.startTransition;
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => Promise.resolve());

    expect(load).not.toHaveBeenCalled();
    expect(router.history.subscribe).toHaveBeenCalled();
    expect(router.startTransition).not.toBe(previousStartTransition);

    root.unmount();
    mountedRoots.pop();

    expect(unsubscribe).toHaveBeenCalledTimes(
      vi.mocked(router.history.subscribe).mock.calls.length,
    );
    expect(router.startTransition).toBe(previousStartTransition);
    expect(router._rendered).toEqual([]);
  });

  it("delays pending UI and preserves its minimum display duration", async () => {
    let resolveLoader: (() => void) | undefined;
    const loader = new Promise<void>((resolve) => {
      resolveLoader = resolve;
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const slowRoute = createRoute({
      component: () => createElement("h1", null, "ready"),
      getParentRoute: () => rootRoute,
      loader: () => loader,
      path: "slow",
      pendingComponent: () => createElement("h1", null, "loading"),
      pendingMinMs: 100,
      pendingMs: 50,
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, slowRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    const realSetTimeout = globalThis.setTimeout;
    const yieldToScheduler = () =>
      new Promise<void>((resolve) => realSetTimeout(resolve, 0));
    vi.useFakeTimers();

    const navigation = router.navigate({ to: "/slow" } as never);
    await yieldToScheduler();
    expect(container.textContent).toBe("home");

    await vi.advanceTimersByTimeAsync(49);
    await yieldToScheduler();
    expect(container.textContent).toBe("home");

    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    await yieldToScheduler();
    expect(container.textContent).toBe("loading");

    resolveLoader?.();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(99);
    await yieldToScheduler();
    expect(container.textContent).toBe("loading");

    await vi.advanceTimersByTimeAsync(1);
    await vi.runAllTimersAsync();
    await navigation;
    expect(container.textContent).toBe("ready");
  });

  it.each(["route", "router default"] as const)(
    "remounts components only when %s remount dependencies change",
    async (source) => {
      let mounts = 0;
      const rootRoute = createRootRoute({ component: Outlet });
      const itemRoute = createRoute({
        component: () => {
          const [mount] = useState(() => (mounts += 1));
          return createElement("h1", null, `mount ${mount}`);
        },
        getParentRoute: () => rootRoute,
        path: "items/$id",
        remountDeps: source === "route" ? ({ params }) => params.id : undefined,
      });
      const router = createRouter({
        defaultRemountDeps:
          source === "router default"
            ? ({ params }) => ("id" in params ? params.id : undefined)
            : undefined,
        history: createMemoryHistory({ initialEntries: ["/items/1"] }),
        routeTree: rootRoute.addChildren([itemRoute]),
      });
      const container = document.createElement("div");
      const root = createRoot(container);
      mountedRoots.push(root);

      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      const initialContent = container.textContent;
      const initialMounts = mounts;

      await act(() =>
        router.navigate({ params: { id: "2" }, to: "/items/$id" } as never),
      );
      expect(mounts).toBeGreaterThan(initialMounts);
      expect(container.textContent).not.toBe(initialContent);

      const remountedContent = container.textContent;
      const remountedCount = mounts;
      await act(() => router.invalidate());
      expect(mounts).toBe(remountedCount);
      expect(container.textContent).toBe(remountedContent);
    },
  );

  it("abandons redirected matches without rendering stale route content", async () => {
    let resolveRedirect: (() => void) | undefined;
    let redirectedRenders = 0;
    const redirectReady = new Promise<void>((resolve) => {
      resolveRedirect = resolve;
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const redirectedRoute = createRoute({
      component: () => {
        redirectedRenders += 1;
        return createElement("h1", null, "stale");
      },
      getParentRoute: () => rootRoute,
      loader: async () => {
        await redirectReady;
        throw redirect({ to: "/target" } as never);
      },
      path: "redirected",
      pendingComponent: () => createElement("h1", null, "loading"),
      pendingMinMs: 0,
      pendingMs: 0,
    });
    const targetRoute = createRoute({
      component: () => createElement("h1", null, "target"),
      getParentRoute: () => rootRoute,
      path: "target",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([
        homeRoute,
        redirectedRoute,
        targetRoute,
      ]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    const navigation = router.navigate({ to: "/redirected" } as never);
    await waitForText(container, "loading");
    resolveRedirect?.();
    await navigation;
    await act(() => waitForRouterIdle(router));

    expect(container.textContent).toBe("target");
    expect(redirectedRenders).toBe(0);
  });

  it("reveals non-SSR route components after hydration", async () => {
    const rootRoute = createRootRoute({ component: Outlet });
    const clientRoute = createRoute({
      component: () => createElement("h1", null, "client"),
      getParentRoute: () => rootRoute,
      path: "/",
      pendingComponent: () => createElement("h1", null, "server"),
      ssr: false,
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([clientRoute]),
    });
    await router.load();
    router.ssr = { manifest: undefined };
    const container = document.createElement("div");
    container.innerHTML = "<h1>server</h1>";

    const root = await act(() =>
      hydrateRoot(container, createElement(RouterProvider, { router })),
    );
    mountedRoots.push(root);
    await act(() => waitForText(container, "client"));

    expect(container.textContent).toBe("client");
  });

  it("installs scroll restoration once when enabled by the provider", async () => {
    const rootRoute = createRootRoute({
      component: () => createElement("h1", null, "home"),
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute,
    });
    const addEventListener = vi.spyOn(document, "addEventListener");
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() =>
      root.render(
        createElement(RouterProvider, { router, scrollRestoration: true }),
      ),
    );
    await act(() => waitForRouterIdle(router));
    await act(() =>
      root.render(
        createElement(RouterProvider, { router, scrollRestoration: true }),
      ),
    );

    expect(
      addEventListener.mock.calls.filter(([type]) => type === "scroll"),
    ).toHaveLength(1);
  });

  it("navigates after commit with the Navigate component", async () => {
    const router = makeRouter("/users/42?tab=redirect");
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForPath(router, "/"));

    expect(container.querySelector("h1")?.textContent).toBe("Home at /");
  });

  it("types route-bound hooks, links, and navigation from registration", () => {
    function checkTypes(): void {
      expectTypeOf(userRouteApi.useParams()).toEqualTypeOf<{ id: string }>();
      expectTypeOf(userRouteApi.useSearch()).toEqualTypeOf<{
        tab?: string;
      }>();
      expectTypeOf(userRouteApi.useLoaderDeps()).toEqualTypeOf<{
        tab: string;
      }>();
      expectTypeOf(
        userRouteApi.useMatch({
          select: (match) => match.id,
          structuralSharing: true,
        }),
      ).toEqualTypeOf<string>();

      const optionalMatch = useMatch({
        from: "/users/$id",
        shouldThrow: false,
      });
      if (optionalMatch !== undefined) {
        expectTypeOf(optionalMatch.params.id).toEqualTypeOf<string>();
      }
      void useParams({ shouldThrow: false, strict: false });

      const reusableLink = linkOptions({
        params: { id: "42" },
        to: "/users/$id",
      });
      userRouteApi.Link(reusableLink);

      userRouteApi.Link({ params: { id: "42" }, to: "/users/$id" });
      void userRouteApi.useNavigate()({ to: "/" });

      // @ts-expect-error The registered user route has no "missing" param.
      userRouteApi.Link({ params: { missing: "42" }, to: "/users/$id" });
    }
    void checkTypes;

    expectTypeOf<
      LinkProps["preloadIntentProximity"]
    >().toEqualTypeOf<undefined>();

    expect(userRouteApi.id).toBe("/users/$id");
  });

  it("does not make route loading an ambient async transition", async () => {
    const router = makeRouter();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));

    const navigation = new Promise<void>(() => undefined);
    const load = vi.spyOn(router, "load").mockReturnValue(navigation);
    const transitionResults: unknown[] = [];
    const previousTransitionHandler = setTransitionHandler(
      (callback, options) => {
        const result = previousTransitionHandler(callback, options);
        transitionResults.push(result);
        return result;
      },
    );

    try {
      router.history.push("/users/42");

      expect(load).toHaveBeenCalledOnce();
      expect(transitionResults).toEqual([]);
    } finally {
      setTransitionHandler(previousTransitionHandler);
    }
  });

  it("blocks navigation with the modern resolver contract", async () => {
    let resolver: ReturnType<typeof useBlocker<AnyRouter, true>> | undefined;
    const shouldBlockFn = vi.fn(() => true);
    const rootRoute = createRootRoute({
      component: () => {
        resolver = useBlocker({ shouldBlockFn, withResolver: true });
        return createElement(
          "main",
          null,
          createElement("span", { id: "blocker-status" }, resolver.status),
          createElement(Outlet),
        );
      },
    });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const nextRoute = createRoute({
      component: () => createElement("h1", null, "next"),
      getParentRoute: () => rootRoute,
      path: "next",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, nextRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    const blockerStatus =
      container.querySelector<HTMLElement>("#blocker-status");
    if (blockerStatus === null) throw new Error("Missing blocker status.");

    router.history.push("/next");
    await waitForText(blockerStatus, "blocked");

    expect(shouldBlockFn).toHaveBeenCalledWith({
      action: "PUSH",
      current: expect.objectContaining({ pathname: "/", routeId: "/" }),
      next: expect.objectContaining({ pathname: "/next", routeId: "/next" }),
    });
    runBlockerAction(resolver, "reset");
    await waitForText(blockerStatus, "idle");
    expect(router.history.location.pathname).toBe("/");

    router.history.push("/next");
    await waitForText(blockerStatus, "blocked");
    runBlockerAction(resolver, "proceed");
    await act(() => waitForPath(router, "/next"));
    await act(() => waitForRouterIdle(router));

    expect(router.history.location.pathname).toBe("/next");
    expect(container.querySelector("h1")?.textContent).toBe("next");
  });

  it("reacts when browser history gains and loses a back entry", async () => {
    const rootRoute = createRootRoute({
      component: () =>
        createElement(
          "main",
          null,
          createElement("span", { id: "can-go-back" }, String(useCanGoBack())),
          createElement(Outlet),
        ),
    });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const nextRoute = createRoute({
      component: () => createElement("h1", null, "next"),
      getParentRoute: () => rootRoute,
      path: "next",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, nextRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    expect(container.querySelector("#can-go-back")?.textContent).toBe("false");

    router.history.push("/next");
    await act(() => waitForPath(router, "/next"));
    await act(() => waitForRouterIdle(router));
    expect(container.querySelector("#can-go-back")?.textContent).toBe("true");

    router.history.back();
    await act(() => waitForPath(router, "/"));
    await act(() => waitForRouterIdle(router));
    expect(container.querySelector("#can-go-back")?.textContent).toBe("false");
  });

  it("keeps route hooks valid while an outgoing match unmounts", async () => {
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const postRoute = createRoute({
      component: Post,
      getParentRoute: () => rootRoute,
      path: "posts/$slug",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, postRoute]),
    });
    const container = document.createElement("div");
    const errors: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => errors.push(error),
    });
    mountedRoots.push(root);

    function Post(): FigNode {
      const { slug } = postRoute.useParams();
      const pathname = useRouterState({
        select: (state) => state.location.pathname,
      });
      return createElement(
        "article",
        null,
        createElement("h1", null, `${String(slug)} at ${pathname}`),
        createElement(Outlet),
      );
    }

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    await act(() =>
      router.navigate({
        params: { slug: "hello" },
        to: "/posts/$slug",
      } as never),
    );
    expect(container.querySelector("h1")?.textContent).toBe(
      "hello at /posts/hello",
    );

    router.history.back();
    await act(() => waitForPath(router, "/"));
    await act(() => waitForRouterIdle(router));

    expect(errors).toEqual([]);
    expect(container.querySelector("h1")?.textContent).toBe("home");
  });

  it("leaves document view transitions to Fig structural boundaries", async () => {
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "route-title" },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const nextRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "route-title" },
          createElement("h1", null, "next"),
        ),
      getParentRoute: () => rootRoute,
      path: "next",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, nextRoute]),
    });
    const nativeViewTransition = vi.fn((update: () => void | Promise<void>) => {
      const finished = Promise.resolve(update()).then(() => undefined);
      return { finished, ready: Promise.resolve() };
    });
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      nativeViewTransition.mockClear();
      await act(() =>
        router.navigate({ to: "/next", viewTransition: true } as never),
      );
      await act(() => waitForRouterIdle(router));

      expect(container.querySelector("h1")?.textContent).toBe("next");
      expect(nativeViewTransition).toHaveBeenCalledOnce();
      expect(router.shouldViewTransition).toBeUndefined();
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("commits every route swap inside the navigation transition", async () => {
    // A parent `beforeLoad` makes Router Core publish match context outside the
    // navigation transition. The urgent re-render it causes must keep showing
    // the committed route, so the swap still commits (and animates) only with
    // the transition, whether the next route is fresh, cached, preloaded,
    // reached by a param change, or reached through history. Revisits serve
    // the cached match, then show the background reload once it lands.
    const loads = new Map<string, number>();
    const rootRoute = createRootRoute({
      beforeLoad: ({ location }) => ({ path: location.pathname }),
      component: RootShell,
    });
    const homeRoute = createRoute({
      component: HomeTitle,
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const postRoute = createRoute({
      component: PostTitle,
      getParentRoute: () => rootRoute,
      loader: ({ params }) => {
        const count = (loads.get(params.slug) ?? 0) + 1;
        loads.set(params.slug, count);
        return count === 1
          ? `post ${params.slug}`
          : `post ${params.slug} v${count}`;
      },
      path: "posts/$slug",
    });
    function RootShell(): FigNode {
      // Cross-route `from` and `useMatches()` must stay in lockstep with the
      // rendered route snapshot during urgent re-renders.
      const postFromRoot = useParams<
        typeof router,
        "/posts/$slug",
        true,
        false
      >({
        from: "/posts/$slug",
        shouldThrow: false,
      });
      const activeIds = useMatches({
        select: (matches) => matches.map((match) => match.routeId).join(","),
      });
      return createElement(
        "div",
        {
          "data-active-ids": activeIds,
          "data-root-post": postFromRoot?.slug ?? "none",
        },
        createElement(Outlet),
      );
    }
    function HomeTitle(): FigNode {
      const rootCtx = useRouteContext<typeof router, "__root__">({
        from: "__root__",
      });
      return createElement(
        ViewTransition,
        { default: "auto", name: "home-title" },
        createElement("h1", { "data-root-path": rootCtx.path }, "home"),
      );
    }
    function PostTitle(): FigNode {
      const title = postRoute.useMatch({
        select: (match) => String(match.loaderData),
      });
      const rootCtx = useRouteContext<typeof router, "__root__">({
        from: "__root__",
      });
      return createElement(
        ViewTransition,
        { default: "auto", name: "post-title" },
        createElement("h1", { "data-root-path": rootCtx.path }, title),
      );
    }
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, postRoute]),
    });
    const container = document.createElement("div");
    document.body.append(container);
    const swaps: string[] = [];
    const readSnapshot = () => {
      const shell = container.querySelector("[data-root-post]");
      const heading = container.querySelector("h1");
      return `${heading?.textContent ?? ""}|${heading?.getAttribute("data-root-path") ?? ""}|${shell?.getAttribute("data-root-post") ?? ""}|${shell?.getAttribute("data-active-ids") ?? ""}`;
    };
    const waitForTitle = (text: string) => waitForTitleIn(container, text);
    const nativeViewTransition = vi.fn((update: () => void | Promise<void>) => {
      const before = readSnapshot();
      const finished = Promise.resolve(update()).then(() => {
        swaps.push(`${before} -> ${readSnapshot()}`);
      });
      return { finished, ready: Promise.resolve() };
    });
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const errors: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => errors.push(error),
    });
    mountedRoots.push(root);
    const go = async (navigate: () => unknown) => {
      await act(async () => {
        await navigate();
      });
      await act(() => waitForRouterIdle(router));
    };
    const toPost = (slug: string) => () =>
      router.navigate({ params: { slug }, to: "/posts/$slug" } as never);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      swaps.length = 0;

      await go(toPost("a"));
      await go(() => router.navigate({ to: "/" } as never));
      await go(toPost("a"));
      await act(() => waitForTitle("post a v2"));
      await go(toPost("b"));
      await act(() =>
        router.preloadRoute({
          params: { slug: "c" },
          to: "/posts/$slug",
        } as never),
      );
      await go(() => router.navigate({ to: "/" } as never));
      await go(toPost("c"));
      await go(() => router.history.back());

      expect(errors).toEqual([]);
      expect(swaps).toEqual([
        "home|/|none|__root__,/ -> post a|/posts/a|a|__root__,/posts/$slug",
        "post a|/posts/a|a|__root__,/posts/$slug -> home|/|none|__root__,/",
        "home|/|none|__root__,/ -> post a|/posts/a|a|__root__,/posts/$slug",
        "post a v2|/posts/a|a|__root__,/posts/$slug -> post b|/posts/b|b|__root__,/posts/$slug",
        "post b|/posts/b|b|__root__,/posts/$slug -> home|/|none|__root__,/",
        "home|/|none|__root__,/ -> post c|/posts/c|c|__root__,/posts/$slug",
        "post c|/posts/c|c|__root__,/posts/$slug -> home|/|none|__root__,/",
      ]);
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("forwards router viewTransition types to Fig transitions", async () => {
    const observedEventTypes: Array<ReadonlyArray<string>> = [];
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          {
            default: "auto",
            name: "page-title",
            onTransition: (event) => {
              observedEventTypes.push(event.types);
              return undefined;
            },
          },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const nextRoute = createRoute({
      component: NextTitle,
      getParentRoute: () => rootRoute,
      path: "next",
      validateSearch: (search): { tab?: string } => ({
        tab: typeof search.tab === "string" ? search.tab : undefined,
      }),
    });
    function NextTitle(): FigNode {
      const tab = useSearch<typeof router, "/next", true, true, string>({
        from: "/next",
        select: (search) => search.tab ?? "none",
      });
      return createElement(
        ViewTransition,
        {
          default: "auto",
          name: "page-title",
          onTransition: (event) => {
            observedEventTypes.push(event.types);
            return undefined;
          },
        },
        createElement("h1", null, `next:${tab}`),
      );
    }
    const router = createRouter({
      defaultViewTransition: { types: ["default-nav"] },
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, nextRoute]),
    });
    const nativeTypes: Array<ReadonlyArray<string> | undefined> = [];
    const nativeViewTransition = vi.fn(
      (
        arg:
          | (() => void | Promise<void>)
          | {
              types?: ReadonlyArray<string>;
              update: () => void | Promise<void>;
            },
      ) => {
        const update = typeof arg === "function" ? arg : arg.update;
        nativeTypes.push(typeof arg === "function" ? undefined : arg.types);
        const finished = Promise.resolve(update()).then(() => undefined);
        return { finished, ready: Promise.resolve() };
      },
    );
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      nativeTypes.length = 0;
      observedEventTypes.length = 0;

      // Uses defaultViewTransition types.
      await act(() => router.navigate({ to: "/next" } as never));
      await act(() => waitForRouterIdle(router));
      expect(router.shouldViewTransition).toBeUndefined();

      // Explicit static types override defaultViewTransition.
      await act(() =>
        router.navigate({
          to: "/",
          viewTransition: { types: ["back-home"] },
        } as never),
      );
      await act(() => waitForRouterIdle(router));

      // Function types receive location change info.
      await act(() =>
        router.navigate({
          search: { tab: "a" },
          to: "/next",
          viewTransition: {
            types: (info: {
              fromLocation?: { pathname: string };
              pathChanged: boolean;
            }) =>
              info.pathChanged
                ? [`from:${info.fromLocation?.pathname ?? "none"}`]
                : false,
          },
        } as never),
      );
      await act(() => waitForRouterIdle(router));

      // Returning false omits types.
      await act(() =>
        router.navigate({
          search: { tab: "b" },
          to: "/next",
          viewTransition: {
            types: (info: { pathChanged: boolean }) =>
              info.pathChanged ? ["path-only"] : false,
          },
        } as never),
      );
      await act(() => waitForRouterIdle(router));

      // Explicit false overrides defaultViewTransition.
      await act(() =>
        router.navigate({ to: "/", viewTransition: false } as never),
      );
      await act(() => waitForRouterIdle(router));

      // router.invalidate() sets shouldViewTransition = false and omits defaultViewTransition types.
      await act(() => router.invalidate());
      await act(() => waitForRouterIdle(router));

      // Throwing types callback logs and falls back to an untyped commit instead of hanging navigate().
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      await act(() =>
        router.navigate({
          to: "/next",
          viewTransition: {
            types: () => {
              throw new Error("bad types");
            },
          },
        } as never),
      );
      await act(() => waitForRouterIdle(router));
      expect(consoleError).toHaveBeenCalledOnce();
      expect(container.querySelector("h1")?.textContent).toBe("next:none");

      expect(nativeTypes).toEqual([
        ["default-nav"],
        ["back-home"],
        ["from:/"],
        undefined,
        undefined,
        undefined,
      ]);
      expect(observedEventTypes).toEqual([
        ["default-nav"],
        ["back-home"],
        ["from:/"],
        [],
        [],
        [],
      ]);
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("retires superseded suspended transitions so they cannot commit while a replacement loads", async () => {
    let resolveSuspended: (() => void) | undefined;
    const suspendedPromise = new Promise<void>((resolve) => {
      resolveSuspended = resolve;
    });
    let resolveTarget: (() => void) | undefined;
    const targetLoader = new Promise<string>((resolve) => {
      resolveTarget = () => resolve("target");
    });

    const rootRoute = createRootRoute({
      beforeLoad: () => ({ fromRoot: true }),
      component: Outlet,
    });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const suspendedRoute = createRoute({
      component: () => {
        readPromise(suspendedPromise);
        return createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "suspended"),
        );
      },
      getParentRoute: () => rootRoute,
      path: "suspended",
    });
    const targetRoute = createRoute({
      component: TargetTitle,
      getParentRoute: () => rootRoute,
      loader: () => targetLoader,
      path: "target",
    });
    function TargetTitle(): FigNode {
      const text = targetRoute.useMatch({
        select: (match) => String(match.loaderData),
      });
      return createElement(
        ViewTransition,
        { default: "auto", name: "page-title" },
        createElement("h1", null, text),
      );
    }
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([
        homeRoute,
        suspendedRoute,
        targetRoute,
      ]),
    });
    const transitions: string[] = [];
    const nativeViewTransition = vi.fn(
      (
        arg:
          | (() => void | Promise<void>)
          | {
              types?: ReadonlyArray<string>;
              update: () => void | Promise<void>;
            },
      ) => {
        const update = typeof arg === "function" ? arg : arg.update;
        const types = typeof arg === "function" ? [] : (arg.types ?? []);
        const finished = Promise.resolve(update()).then(() => {
          transitions.push(
            `${container.querySelector("h1")?.textContent ?? ""}:${types.join(",")}`,
          );
        });
        return { finished, ready: Promise.resolve() };
      },
    );
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      transitions.length = 0;
      expect(container.textContent).toBe("home");

      // Start Nav 1: Router Core publishes `/suspended` into its live stores
      // inside `startTransition`, while Fig holds `home` because `/suspended` suspends.
      void router.navigate({
        to: "/suspended",
        viewTransition: { types: ["stale-type"] },
      } as never);
      await waitForCondition(
        () =>
          router.stores.ids.get().includes("/suspended") &&
          (router._rendered?.length ?? 0) > 0,
      );
      expect(container.textContent).toBe("home");

      // Start Nav 2 while Nav 1 is suspended. Its `beforeLoad` mutates
      // `isFetching` on live stores and retires Nav 1's pending state update.
      const nav2 = router.navigate({
        to: "/target",
        viewTransition: false,
      } as never);
      await waitForCondition(
        () => router.stores.location.get().pathname === "/target",
      );

      // Resolving Nav 1's suspended promise BEFORE Nav 2 finishes must NOT
      // commit or animate `/suspended`.
      await act(async () => {
        resolveSuspended?.();
        await suspendedPromise;
      });
      expect(container.textContent).toBe("home");
      expect(transitions).toEqual([]);

      // When Nav 2 resolves, only `/target` commits, without inheriting Nav 1's types.
      resolveTarget?.();
      await act(async () => {
        await nav2;
      });
      await act(() => waitForRouterIdle(router));
      expect(container.textContent).toBe("target");
      expect(transitions).toEqual(["target:"]);
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("animates terminal error navigations that retain pending descendant matches", async () => {
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const parentRoute = createRoute({
      beforeLoad: () => {
        throw new Error("blocked parent");
      },
      component: Outlet,
      errorComponent: ({ error }) =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement(
            "h1",
            null,
            `err:${error instanceof Error ? error.message : String(error)}`,
          ),
        ),
      getParentRoute: () => rootRoute,
      path: "parent",
    });
    const childRoute = createRoute({
      component: () => createElement("h1", null, "child"),
      getParentRoute: () => parentRoute,
      loader: () => "child-data",
      path: "child",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([
        homeRoute,
        parentRoute.addChildren([childRoute]),
      ]),
    });
    const swaps: string[] = [];
    const nativeViewTransition = vi.fn(
      (
        arg:
          | (() => void | Promise<void>)
          | {
              types?: ReadonlyArray<string>;
              update: () => void | Promise<void>;
            },
      ) => {
        const update = typeof arg === "function" ? arg : arg.update;
        const types = typeof arg === "function" ? [] : (arg.types ?? []);
        const before = container.querySelector("h1")?.textContent ?? "";
        const finished = Promise.resolve(update()).then(() => {
          swaps.push(
            `${before} -> ${container.querySelector("h1")?.textContent ?? ""} [${types.join(",")}]`,
          );
        });
        return { finished, ready: Promise.resolve() };
      },
    );
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      swaps.length = 0;

      await act(() =>
        router.navigate({
          to: "/parent/child",
          viewTransition: { types: ["err-nav"] },
        } as never),
      );
      await act(() => waitForRouterIdle(router));

      expect(swaps).toEqual(["home -> err:blocked parent [err-nav]"]);
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("switches cleanly when the RouterProvider router prop is replaced", async () => {
    const rootA = createRootRoute({ component: Outlet });
    const routeA = createRoute({
      component: () => createElement("h1", null, "router-a"),
      getParentRoute: () => rootA,
      path: "a",
    });
    const routerA = createRouter({
      history: createMemoryHistory({ initialEntries: ["/a"] }),
      routeTree: rootA.addChildren([routeA]),
    });

    const rootB = createRootRoute({ component: Outlet });
    const routeB = createRoute({
      component: () => createElement("h1", null, "router-b"),
      getParentRoute: () => rootB,
      path: "b",
    });
    const routeB2 = createRoute({
      component: () => createElement("h1", null, "router-b2"),
      getParentRoute: () => rootB,
      path: "b2",
    });
    const routerB = createRouter({
      history: createMemoryHistory({ initialEntries: ["/b"] }),
      routeTree: rootB.addChildren([routeB, routeB2]),
    });

    await routerA.load();
    await routerB.load();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() =>
      root.render(createElement(RouterProvider, { router: routerA })),
    );
    expect(container.textContent).toBe("router-a");

    await act(() =>
      root.render(createElement(RouterProvider, { router: routerB })),
    );
    expect(container.textContent).toBe("router-b");

    await act(() => routerB.navigate({ to: "/b2" } as never));
    await act(() => waitForRouterIdle(routerB));
    expect(container.textContent).toBe("router-b2");
  });

  it("clears stale shouldViewTransition when a history POP supersedes a loading navigation", async () => {
    let resolveSlow: (() => void) | undefined;
    const slowLoader = new Promise<string>((resolve) => {
      resolveSlow = () => resolve("slow");
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const midRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "mid"),
        ),
      getParentRoute: () => rootRoute,
      path: "mid",
    });
    const slowRoute = createRoute({
      component: () => createElement("h1", null, "slow"),
      getParentRoute: () => rootRoute,
      loader: () => slowLoader,
      path: "slow",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/", "/mid"] }),
      routeTree: rootRoute.addChildren([homeRoute, midRoute, slowRoute]),
    });
    const nativeTypes: Array<ReadonlyArray<string> | undefined> = [];
    const nativeViewTransition = vi.fn(
      (
        arg:
          | (() => void | Promise<void>)
          | {
              types?: ReadonlyArray<string>;
              update: () => void | Promise<void>;
            },
      ) => {
        const update = typeof arg === "function" ? arg : arg.update;
        nativeTypes.push(typeof arg === "function" ? undefined : arg.types);
        const finished = Promise.resolve(update()).then(() => undefined);
        return { finished, ready: Promise.resolve() };
      },
    );
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      nativeTypes.length = 0;

      // Start slow typed navigation; shouldViewTransition is set before loading completes.
      void router.navigate({
        to: "/slow",
        viewTransition: { types: ["forward-only"] },
      } as never);
      await waitForCondition(
        () => router.stores.location.get().pathname === "/slow",
      );

      // POP back to `/` (past `/mid`) before `/slow` finishes loading so the
      // DOM visibly changes from `mid` -> `home` and runs a ViewTransition.
      await act(async () => {
        router.history.go(-2);
        await waitForRouterIdle(router);
      });
      expect(container.querySelector("h1")?.textContent).toBe("home");
      expect(nativeTypes).toEqual([undefined]);
      resolveSlow?.();
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("does not bounce backwards when a deferred native view transition is superseded before its update callback runs", async () => {
    let resolveSlowB: (() => void) | undefined;
    const slowB = new Promise<string>((resolve) => {
      resolveSlowB = () => resolve("b");
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "home"),
        ),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const routeA = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "a"),
        ),
      getParentRoute: () => rootRoute,
      path: "a",
    });
    const routeB = createRoute({
      component: () =>
        createElement(
          ViewTransition,
          { default: "auto", name: "page-title" },
          createElement("h1", null, "b"),
        ),
      getParentRoute: () => rootRoute,
      loader: () => slowB,
      path: "b",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, routeA, routeB]),
    });

    const swaps: string[] = [];
    let releaseDeferredUpdate: (() => void) | undefined;
    let deferNext = false;
    const nativeViewTransition = vi.fn(
      (
        arg:
          | (() => void | Promise<void>)
          | {
              types?: ReadonlyArray<string>;
              update: () => void | Promise<void>;
            },
      ) => {
        const update = typeof arg === "function" ? arg : arg.update;
        const before = container.querySelector("h1")?.textContent ?? "";
        if (deferNext) {
          deferNext = false;
          let resolveFinished: (() => void) | undefined;
          let resolveReady: (() => void) | undefined;
          const finished = new Promise<void>((resolve) => {
            resolveFinished = resolve;
          });
          const ready = new Promise<void>((resolve) => {
            resolveReady = resolve;
          });
          releaseDeferredUpdate = () => {
            void Promise.resolve(update()).then(() => {
              swaps.push(
                `${before} -> ${container.querySelector("h1")?.textContent ?? ""}`,
              );
              resolveReady?.();
              resolveFinished?.();
            });
          };
          return { finished, ready };
        }
        const finished = Promise.resolve(update()).then(() => {
          swaps.push(
            `${before} -> ${container.querySelector("h1")?.textContent ?? ""}`,
          );
        });
        return { finished, ready: Promise.resolve() };
      },
    );
    const viewTransitionDocument = document as unknown as {
      startViewTransition: typeof nativeViewTransition | undefined;
    };
    const previousStartViewTransition =
      viewTransitionDocument.startViewTransition;
    viewTransitionDocument.startViewTransition = nativeViewTransition;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(() => root.render(createElement(RouterProvider, { router })));
      await act(() => waitForRouterIdle(router));
      swaps.length = 0;

      // Start Nav A and hold its native view-transition update callback.
      deferNext = true;
      void router.navigate({ to: "/a" } as never);
      await waitForCondition(() => releaseDeferredUpdate !== undefined);

      // Supersede with slow Nav B while A's capture is still pending.
      const navB = router.navigate({ to: "/b" } as never);
      await waitForCondition(
        () => router.stores.location.get().pathname === "/b",
      );

      // Release A's deferred update callback: A commits, and retirement must
      // NOT bounce backwards (`a -> home`) while B loads.
      await act(async () => {
        releaseDeferredUpdate?.();
        await Promise.resolve();
      });
      expect(container.querySelector("h1")?.textContent).toBe("a");
      expect(swaps).toEqual(["home -> a"]);

      // Finish B: transitions cleanly from `a -> b`.
      resolveSlowB?.();
      await act(async () => {
        await navB;
      });
      await act(() => waitForRouterIdle(router));
      expect(container.querySelector("h1")?.textContent).toBe("b");
      expect(swaps).toEqual(["home -> a", "a -> b"]);
    } finally {
      viewTransitionDocument.startViewTransition = previousStartViewTransition;
    }
  });

  it("settles initial preloaded mount acknowledgement and applies subsequent match updates", async () => {
    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: HomeData,
      getParentRoute: () => rootRoute,
      loader: () => "v1",
      path: "/",
    });
    function HomeData(): FigNode {
      const data = homeRoute.useMatch({
        select: (match) => String(match.loaderData),
      });
      return createElement("h1", null, data);
    }
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute]),
    });
    let onRenderedCalls = 0;
    router.subscribe("onRendered", () => {
      onRenderedCalls += 1;
    });
    await router.load();

    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    expect(container.textContent).toBe("v1");
    expect(onRenderedCalls).toBe(1);
    expect(router._rendered).toEqual([]);

    const updated = router.stores.matches
      .get()
      .map((match) =>
        match.routeId === "/" ? { ...match, loaderData: "v2" } : match,
      );
    await act(() => {
      router.stores.setMatches(updated);
    });
    expect(container.textContent).toBe("v2");
  });

  it("retires a queued urgent pendingMs fallback even when superseded inside an enclosing transition", async () => {
    let resolveA: (() => void) | undefined;
    const loaderA = new Promise<string>((resolve) => {
      resolveA = () => resolve("a");
    });
    let resolveB: (() => void) | undefined;
    const loaderB = new Promise<string>((resolve) => {
      resolveB = () => resolve("b");
    });
    let pendingMounts = 0;

    const rootRoute = createRootRoute({ component: Outlet });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const routeA = createRoute({
      component: () => createElement("h1", null, "a"),
      getParentRoute: () => rootRoute,
      loader: () => loaderA,
      path: "a",
      pendingComponent: () => {
        pendingMounts += 1;
        return createElement("h1", null, "loading-a");
      },
      pendingMs: 0,
    });
    const routeB = createRoute({
      component: () => createElement("h1", null, "b"),
      getParentRoute: () => rootRoute,
      loader: () => loaderB,
      path: "b",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, routeA, routeB]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    expect(container.textContent).toBe("home");

    // Start Nav A (`pendingMs: 0`): once its urgent offer is queued (before it
    // commits), supersede with Nav B inside an enclosing `transition()`.
    let navB: Promise<void> | undefined;
    const originalStartTransition = router.startTransition;
    router.startTransition = (callback, expected) => {
      const result = originalStartTransition(callback, expected);
      if (expected.some((match) => match.routeId === "/a")) {
        router.startTransition = originalStartTransition;
        transition(() => {
          navB = router.navigate({ to: "/b" } as never);
        });
      }
      return result;
    };

    void router.navigate({ to: "/a" } as never);
    await waitForCondition(() => navB !== undefined);
    await act(() => Promise.resolve());

    expect(pendingMounts).toBe(0);
    expect(container.textContent).toBe("home");

    resolveA?.();
    resolveB?.();
    await act(async () => {
      await navB;
    });
    await act(() => waitForRouterIdle(router));
    expect(container.textContent).toBe("b");
  });

  it("commits pendingMs fallback urgently when navigating across routes sharing a pending component", async () => {
    let resolveSecond: (() => void) | undefined;
    const secondLoader = new Promise<string>((resolve) => {
      resolveSecond = () => resolve("item 2");
    });
    const rootRoute = createRootRoute({ component: Outlet });
    const itemRoute = createRoute({
      component: ItemTitle,
      getParentRoute: () => rootRoute,
      loader: ({ params }) => (params.id === "1" ? "item 1" : secondLoader),
      path: "items/$id",
      pendingMs: 50,
    });
    function ItemTitle(): FigNode {
      const data = itemRoute.useMatch({
        select: (match) => String(match.loaderData),
      });
      return createElement("h1", null, data);
    }
    const router = createRouter({
      defaultPendingComponent: () => createElement("h1", null, "loading"),
      history: createMemoryHistory({ initialEntries: ["/items/1"] }),
      routeTree: rootRoute.addChildren([itemRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(() => root.render(createElement(RouterProvider, { router })));
    await act(() => waitForRouterIdle(router));
    expect(container.textContent).toBe("item 1");

    const realSetTimeout = globalThis.setTimeout;
    const yieldToScheduler = () =>
      new Promise<void>((resolve) => realSetTimeout(resolve, 0));
    vi.useFakeTimers();

    try {
      const navigation = router.navigate({
        params: { id: "2" },
        to: "/items/$id",
      } as never);
      await yieldToScheduler();
      expect(container.textContent).toBe("item 1");

      await vi.advanceTimersByTimeAsync(50);
      await vi.runOnlyPendingTimersAsync();
      await yieldToScheduler();
      const headings = Array.from(container.querySelectorAll("h1"));
      expect(
        headings
          .filter((heading) => heading.style.display !== "none")
          .map((heading) => heading.textContent),
      ).toEqual(["loading"]);

      resolveSecond?.();
      await Promise.resolve();
      await vi.runAllTimersAsync();
      await yieldToScheduler();
      await navigation;
      expect(container.textContent).toBe("item 2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders a global not-found inside the root outlet", async () => {
    const rootRoute = createRootRoute({
      component: () =>
        createElement("main", { id: "root-shell" }, createElement(Outlet)),
      notFoundComponent: () =>
        createElement("h1", { id: "global-not-found" }, "Not found"),
    });
    const homeRoute = createRoute({
      component: () => createElement("h1", null, "home"),
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/missing"] }),
      routeTree: rootRoute.addChildren([homeRoute]),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push(root);

    await router.load();
    await act(() => root.render(createElement(RouterProvider, { router })));

    expect(container.querySelector("#root-shell")).not.toBeNull();
    expect(container.querySelector("#global-not-found")?.textContent).toBe(
      "Not found",
    );
  });
});

function makeRouter(initialEntry = "/") {
  const rootRoute = createRootRoute({ component: Layout });
  const homeRoute = createRoute({
    component: Home,
    getParentRoute: () => rootRoute,
    path: "/",
  });
  const userRoute = createRoute({
    component: User,
    getParentRoute: () => rootRoute,
    path: "users/$id",
    validateSearch: (search): { tab?: string } => ({
      tab: typeof search.tab === "string" ? search.tab : undefined,
    }),
    loaderDeps: ({ search }) => ({ tab: search.tab ?? "overview" }),
    loader: ({ deps }) => `loader:${deps.tab}`,
  });
  const routeTree = rootRoute.addChildren([homeRoute, userRoute]);
  return createRouter({
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
    routeTree,
  });
}

function Layout(): FigNode {
  const status = useRouterState({ select: (state) => state.status });
  return (
    <main data-router-status={status}>
      <Link
        activeProps={{
          class: "active",
          "data-link-state": "active",
          style: { color: "green" },
        }}
        class="base"
        id="user-link"
        inactiveProps={() => ({
          class: "inactive",
          "data-link-state": "inactive",
          style: { color: "gray" },
        })}
        params={{ id: "42" }}
        search={{ tab: "profile" }}
        to="/users/$id"
        viewTransition
      >
        {({ isActive, isTransitioning }) =>
          `${isActive ? "active" : "inactive"}:${
            isTransitioning ? "transitioning" : "idle"
          }`
        }
      </Link>
      <Link
        id="preload-link"
        params={{ id: "7" }}
        preload="intent"
        preloadDelay={0}
        to="/users/$id"
      >
        Preload user
      </Link>
      <Link id="external-link" to={externalUrl}>
        External
      </Link>
      <Outlet />
    </main>
  );
}

function Home(): FigNode {
  const location = useLocation();
  return createElement("h1", null, `Home at ${location.pathname}`);
}

function User(): FigNode {
  const params = userRouteApi.useParams();
  const search = userRouteApi.useSearch();
  const loaderDeps = userRouteApi.useLoaderDeps();
  const routeId = userRouteApi.useMatch({ select: (match) => match.id });
  const matchCount = useMatches({ select: (matches) => matches.length });
  const matchRoute = useMatchRoute();
  const matched = matchRoute({ params, to: "/users/$id" });

  if (search.tab === "redirect") return <Navigate to="/" />;

  return createElement(
    "section",
    {
      "data-loader-tab": loaderDeps.tab,
      "data-route-id": routeId,
      "data-route-matched": String(matched !== false),
    },
    createElement("h1", null, `User ${params.id}`),
    createElement("p", null, `Search ${JSON.stringify(search)}`),
    createElement("span", { id: "route-match-count" }, String(matchCount)),
    createElement(
      MatchRoute,
      { params, to: "/users/$id" },
      createElement("span", { id: "active-user-route" }, "active"),
    ),
    createElement(userRouteApi.Link, { to: "/" }, "Home"),
  );
}

function LazyContent({ label }: { label: string }): FigNode {
  return createElement("span", null, label);
}

const navigationLifecycle = [
  "onLoad",
  "onBeforeRouteMount",
  "onResolved",
  "onRendered",
] as const;

function recordNavigationLifecycle(
  router: AnyRouter,
  events: string[],
): () => void {
  const unsubscribes = navigationLifecycle.map((type) =>
    router.subscribe(type, (event) => events.push(event.type)),
  );
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

async function waitForPath(router: AnyRouter, pathname: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (router.stores.location.get().pathname === pathname) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Router did not navigate to ${pathname}.`);
}

async function waitForHref(router: AnyRouter, href: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (router.latestLocation.publicHref === href) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Router did not navigate to ${href}.`);
}

async function waitForMatches(router: AnyRouter): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (router.stores.ids.get().length > 0 && !router.state.isLoading) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Router did not load its initial matches.");
}

async function waitForRouterLoading(router: AnyRouter): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (router.stores.status.get() === "pending") return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Router did not start loading.");
}

async function waitForRouterIdle(router: AnyRouter): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      router.stores.ids.get().length > 0 &&
      router.stores.status.get() === "idle" &&
      router.stores.resolvedLocation.get()?.href ===
        router.stores.location.get().href
    ) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(
    `Router did not settle: ${JSON.stringify({
      isLoading: router.state.isLoading,
      location: router.stores.location.get().href,
      matches: router.stores.ids.get(),
      resolvedLocation: router.stores.resolvedLocation.get()?.href,
      status: router.stores.status.get(),
    })}`,
  );
}

async function waitForNavigationLifecycle(
  router: AnyRouter,
  events: string[],
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (events.length >= navigationLifecycle.length) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(
    `Router emitted ${events.length} of ${navigationLifecycle.length} events: ${JSON.stringify(
      {
        events,
        isLoading: router.state.isLoading,
        resolvedLocation: router.stores.resolvedLocation.get()?.href,
        status: router.stores.status.get(),
      },
    )}`,
  );
}

async function waitForTitleIn(
  container: HTMLElement,
  text: string,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (container.querySelector("h1")?.textContent === text) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(
    `Title did not become ${JSON.stringify(text)}; received ${JSON.stringify(container.querySelector("h1")?.textContent)}.`,
  );
}

async function waitForCondition(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition did not become true.");
}

async function waitForText(
  container: HTMLElement,
  text: string,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (container.textContent === text) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(
    `Container did not render ${JSON.stringify(text)}; received ${JSON.stringify(container.textContent)}.`,
  );
}

function runBlockerAction(
  resolver: ReturnType<typeof useBlocker<AnyRouter, true>> | undefined,
  action: "proceed" | "reset",
): void {
  if (resolver?.status !== "blocked") {
    throw new Error(`Cannot ${action} an idle blocker.`);
  }
  resolver[action]();
}
