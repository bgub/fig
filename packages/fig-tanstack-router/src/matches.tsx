import {
  assets,
  createContext,
  createElement,
  ErrorBoundary,
  type FigNode,
  readContext,
  readPromise,
  Suspense,
  useBeforePaint,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "@bgub/fig";
import {
  type AnyRoute,
  type AnyRouteMatch,
  type AnyRouter,
  composeSsrBodyScripts,
  deepEqual,
  isNotFound,
  type RegisteredRouter,
  rootRouteId,
  type RouterReadableStore,
} from "@tanstack/router-core";
import { getScrollRestorationScriptForRouter } from "@tanstack/router-core/scroll-restoration-script";
import { isServer } from "@tanstack/router-core/isServer";
import { dataStoreFromContext } from "./data-context.ts";
import {
  MatchContext,
  readRouterContext,
  RouterContext,
  useRouter,
} from "./hooks.tsx";
import {
  collectRouteAssets,
  collectRouterHeadTags,
  renderPositionedRouterTag,
  renderRouterHeadTags,
} from "./route-assets.ts";
import type { AsyncRouteComponent } from "./route.tsx";
import { useReadableStore } from "./store.ts";
import { settleTransition, Transitioner } from "./transitioner.tsx";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type RouterProviderProps<TRouter extends AnyRouter = RegisteredRouter> =
  Partial<Omit<TRouter["options"], "context">> & {
    context?: Partial<TRouter["options"]["context"]>;
    ownerDocument?: Document;
    router: TRouter;
  };

function getRoute(router: AnyRouter, routeId: string): AnyRoute {
  const route = router.routesById[routeId];
  if (route === undefined) {
    throw new Error(`Could not find route ${JSON.stringify(routeId)}.`);
  }
  return route;
}

export function RouterProvider<TRouter extends AnyRouter = RegisteredRouter>({
  ownerDocument,
  router,
  ...options
}: RouterProviderProps<TRouter>): FigNode {
  // State is lane-aware: only the navigation's transition render sees the
  // next matches. The Transitioner freezes the on-screen matches as each
  // navigation starts, for urgent renders while it is pending.
  const [nextMatches, renderMatches] = useState<Array<AnyRouteMatch>>(() =>
    router.stores.matches.get(),
  );
  const shownMatches = useMemo(
    () => ({ current: router.stores.matches.get() }),
    [router],
  );
  const navigationMatches = useMemo(
    () => ({ next: nextMatches, shown: shownMatches }),
    [nextMatches, shownMatches],
  );
  for (const key in options) {
    if (!Object.hasOwn(options, key)) continue;
    if ("context" in options) {
      options.context = {
        ...router.options.context,
        ...options.context,
      };
    }
    router.update(options as never);
    break;
  }

  const manifest = router.ssr?.manifest;
  const contextValue = useMemo(
    () => ({ manifest, ownerDocument, router }),
    [manifest, ownerDocument, router],
  );
  const transitioner =
    (isServer ?? router.isServer)
      ? createElement(ServerTransitioner)
      : createElement(Transitioner, {
          render: renderMatches,
          shownMatches,
        });

  return createElement(
    RouterContext,
    { value: contextValue },
    transitioner,
    createElement(
      NavigationMatchesContext,
      { value: navigationMatches },
      createElement(Matches),
    ),
  );
}

// Keeps Matches at child index 1 on SSR so useId() paths match client hydration.
const ServerTransitioner =
  (isServer ?? true) ? () => null : (undefined as never);

// Router Core publishes the next matches to its stores before Fig commits the
// navigation, and some store updates land outside the transition (for example
// a parent match's context after `beforeLoad`). While a navigation is pending,
// the route tree and each route's match therefore never come from the live
// stores: the transition render uses the navigation's matches, and an urgent
// re-render keeps the matches that were on screen when it started. Otherwise
// the urgent render would commit the next route synchronously, skipping
// Suspense semantics and view transitions.
const NavigationMatchesContext = createContext<{
  next: Array<AnyRouteMatch>;
  shown: { current: Array<AnyRouteMatch> };
} | null>(null);

function readPendingMatches(router: AnyRouter): Array<AnyRouteMatch> | null {
  const navigation = readContext(NavigationMatchesContext);
  const acknowledgement = router._rendered;
  if (navigation === null || !isNavigationPending(router)) return null;
  return navigation.next === acknowledgement?.[0]
    ? navigation.next
    : navigation.shown.current;
}

function isNavigationPending(router: AnyRouter): boolean {
  return (router._rendered?.length ?? 0) > 0;
}

// Reads a match from the navigation's pinned matches while it is pending and
// from the live store afterwards. Subscribing to the live store keeps updates
// that arrive after the navigation settles (such as background reloads).
function pinMatchStore(
  router: AnyRouter,
  store: RouterReadableStore<AnyRouteMatch | undefined>,
  match: AnyRouteMatch,
): RouterReadableStore<AnyRouteMatch | undefined> {
  return {
    get: () => (isNavigationPending(router) ? match : store.get()),
    subscribe: store.subscribe.bind(store),
  };
}

export function Matches(): FigNode {
  const router = useRouter<AnyRouter>();
  const currentMatches = useReadableStore(router.stores.matches);
  const acknowledgement = router._rendered;
  const matches = readPendingMatches(router) ?? currentMatches;
  const firstRouteId = matches[0]?.routeId;
  useBeforePaint(() => {
    if (acknowledgement?.[0] === matches) {
      settleTransition(acknowledgement, true);
    }
    return undefined;
  }, [acknowledgement, matches]);
  const content =
    firstRouteId === undefined
      ? null
      : createElement(Match, { routeId: firstRouteId });
  if ((isServer ?? router.isServer) || router.ssr !== undefined) return content;

  const rootRoute = router.routesById[rootRouteId];
  const PendingComponent =
    rootRoute.options.pendingComponent ??
    router.options.defaultPendingComponent;
  return createElement(
    Suspense,
    {
      fallback:
        PendingComponent === undefined ? null : createElement(PendingComponent),
    },
    content,
  );
}

function Match({ routeId }: { routeId: string }): FigNode {
  const { manifest, router } = readRouterContext();
  const [manualResetKey, setManualResetKey] = useState(0);
  const liveStore = router.stores.getMatchStore(routeId);
  const pendingMatch = readPendingMatches(router)?.find(
    (match) => match.routeId === routeId,
  );
  const store = useMemo(
    () =>
      pendingMatch === undefined
        ? liveStore
        : pinMatchStore(router, liveStore, pendingMatch),
    [liveStore, pendingMatch, router],
  );
  const matchState = useMemo(
    () => ({
      controller: undefined as AbortController | undefined,
      key: 0,
      match: store.get(),
      store,
    }),
    [],
  );
  if (matchState.store !== store) {
    matchState.store = store;
    matchState.match = store.get();
  }
  const retainMatch = useCallback(
    (next: AnyRouteMatch | undefined) => {
      if (next !== undefined) matchState.match = next;
      return matchState.match;
    },
    [matchState],
  );
  const match = useReadableStore(store, retainMatch);
  if (match === undefined) {
    throw new Error(`Could not find route match ${JSON.stringify(routeId)}.`);
  }
  const route = getRoute(router, routeId);
  if (
    match.status === "error" &&
    matchState.controller !== match.abortController
  ) {
    matchState.controller = match.abortController;
    matchState.key += 1;
  }
  if (
    __DEV__ &&
    match.loaderData !== undefined &&
    dataStoreFromContext(match.context) !== undefined
  ) {
    throw new Error(
      `Route ${JSON.stringify(match.routeId)} loader returned a value while ` +
        "router.context.data is configured. Fig data resources are the single " +
        "route-data cache: load with ensureRouteData or " +
        "context.data.preloadData in the loader, read with readData in the " +
        "component, and return void. For navigation-scoped values, derive " +
        "them from loaderDeps, search params, or beforeLoad context instead.",
    );
  }

  const routeOptions = route.options;
  const routerOptions = router.options;
  const PendingComponent =
    routeOptions.pendingComponent ?? routerOptions.defaultPendingComponent;
  const ErrorComponent =
    routeOptions.errorComponent ?? routerOptions.defaultErrorComponent;
  const NotFoundComponent =
    routeOptions.notFoundComponent ??
    (route.isRoot ? routerOptions.defaultNotFoundComponent : undefined);
  const noSsr = match.ssr === false || match.ssr === "data-only";
  const shouldWrapInSuspense =
    routeOptions.wrapInSuspense ??
    (noSsr ||
      (!route.isRoot &&
        (PendingComponent !== undefined ||
          (ErrorComponent as AsyncRouteComponent | undefined)?.preload !==
            undefined)));

  const pending = PendingComponent ? createElement(PendingComponent) : null;
  let content: FigNode = createElement(MatchContent, {
    ErrorComponent: ErrorComponent || undefined,
    match,
    pending,
    route,
    router,
  });
  if (noSsr) {
    content = createElement(ClientOnly, { fallback: pending }, content);
  }
  if (shouldWrapInSuspense) {
    content = createElement(Suspense, { fallback: pending }, content);
  }

  const matchContextValue = useMemo(() => ({ match, store }), [match, store]);
  const matchContent = createElement(
    MatchContext,
    { value: matchContextValue },
    ErrorComponent || NotFoundComponent
      ? createElement(
          ErrorBoundary,
          {
            key:
              match.status === "error"
                ? `route-error:${matchState.key}`
                : `route:${manualResetKey}`,
            fallback: (error) => {
              if (isNotFound(error)) {
                error.routeId ??= match.routeId;
                if (
                  NotFoundComponent === undefined ||
                  error.routeId !== match.routeId
                ) {
                  throw error;
                }
                return createElement(NotFoundComponent, {
                  ...error,
                  data: error.data,
                  isNotFound: true,
                  routeId: match.routeId,
                });
              }
              if (!ErrorComponent) throw error;
              return createElement(ErrorComponent, {
                error,
                reset: () => {
                  dataStoreFromContext(match.context)?.invalidateDataError(
                    error,
                  );
                  void router.invalidate().then(() => {
                    if (
                      router.stores.getMatchStore(match.routeId).get()
                        ?.status !== "error"
                    ) {
                      setManualResetKey((key) => key + 1);
                    }
                  });
                },
              });
            },
            onError: (error, info) => {
              if (!isNotFound(error)) {
                (routeOptions.onCatch ?? routerOptions.defaultOnCatch)?.(
                  error as Error,
                  info,
                );
              }
            },
          },
          content,
        )
      : content,
  );
  const matchAssets = collectRouteAssets(router, match, manifest).resources;
  const ownedMatchContent =
    matchAssets.length === 0 ? matchContent : assets(matchAssets, matchContent);

  return (isServer ?? router.isServer)
    ? withServerScrollRestorationScript(ownedMatchContent, router, route)
    : ownedMatchContent;
}

const withServerScrollRestorationScript =
  (isServer ?? true)
    ? function withServerScrollRestorationScript(
        ownedMatchContent: FigNode,
        router: AnyRouter,
        route: AnyRoute,
      ): FigNode {
        if (route.parentRoute?.id === rootRouteId) {
          const script = router.options.scrollRestoration
            ? getScrollRestorationScriptForRouter(router)
            : null;
          if (script !== null) {
            return [
              ownedMatchContent,
              renderPositionedRouterTag({
                attrs: { nonce: router.options.ssr?.nonce },
                children: `${script};document.currentScript.remove()`,
                tag: "script",
              }),
            ];
          }
        }
        return ownedMatchContent;
      }
    : (undefined as never);

function MatchContent({
  ErrorComponent,
  match,
  pending,
  route,
  router,
}: {
  ErrorComponent: AnyRouter["options"]["defaultErrorComponent"];
  match: AnyRouteMatch;
  pending: FigNode;
  route: AnyRoute;
  router: AnyRouter;
}): FigNode {
  if (match.status === "pending") {
    const loadPromise = router._tx?.[5];
    if (loadPromise !== undefined) readPromise(loadPromise);
    return pending;
  }
  if (match.status === "error") {
    return (isServer ?? router.isServer)
      ? renderServerMatchError(ErrorComponent, match.error)
      : throwError(match.error);
  }
  if (match.status === "notFound") return renderNotFound(router, route, match);

  const Component = route.options.component ?? router.options.defaultComponent;
  const remount =
    route.options.remountDeps ?? router.options.defaultRemountDeps;
  const remountDeps = remount?.({
    loaderDeps: match.loaderDeps,
    params: match._strictParams,
    routeId: match.routeId,
    search: match._strictSearch,
  });
  return Component === undefined
    ? createElement(Outlet)
    : createElement(Component, {
        key: remountDeps ? JSON.stringify(remountDeps) : undefined,
      });
}

function ClientOnly({
  children,
  fallback,
}: {
  children?: FigNode;
  fallback: FigNode;
}): FigNode {
  return useSyncExternalStore(
    subscribeHydration,
    hydratedSnapshot,
    serverHydrationSnapshot,
  )
    ? children
    : fallback;
}

const subscribeHydration = () => doNothing;
const hydratedSnapshot = () => true;
const serverHydrationSnapshot = () => false;

const renderServerMatchError =
  (isServer ?? true)
    ? function renderServerMatchError(
        ErrorComponent: AnyRouter["options"]["defaultErrorComponent"],
        error: unknown,
      ): FigNode {
        if (ErrorComponent) {
          return createElement(ErrorComponent, {
            error,
            reset: doNothing,
          });
        }
        throw error;
      }
    : (undefined as never);

function throwError(error: unknown): never {
  throw error;
}

function doNothing(): void {}

export function Outlet(): FigNode {
  const router = useRouter<AnyRouter>();
  const parentMatch = readContext(MatchContext)?.match;
  const liveRouteIds = useReadableStore(router.stores.ids);
  const routeIds =
    readPendingMatches(router)?.map((match) => match.routeId) ?? liveRouteIds;
  const parentIndex = routeIds.indexOf(parentMatch?.routeId ?? "");
  if (parentMatch?._notFound === true) {
    return renderNotFound(
      router,
      getRoute(router, parentMatch.routeId),
      parentMatch,
    );
  }
  if (parentMatch !== undefined && parentIndex === -1) return null;
  const childRouteId = routeIds[parentIndex + 1];
  return childRouteId === undefined
    ? null
    : createElement(Match, { routeId: childRouteId });
}

export function HeadContent(): FigNode {
  const { manifest, ownerDocument, router } = readRouterContext();
  const selectTags = useCallback(
    (matches: AnyRouteMatch[]) =>
      collectRouterHeadTags(router, matches, manifest),
    [manifest, router],
  );
  const tags = useReadableStore(router.stores.matches, selectTags, deepEqual);
  return renderRouterHeadTags(tags, ownerDocument);
}

export function Scripts(): FigNode {
  const { manifest, router } = readRouterContext();
  const selectTags = useCallback(
    (matches: AnyRouteMatch[]) =>
      matches.flatMap(
        (match) => collectRouteAssets(router, match, manifest).scripts,
      ),
    [manifest, router],
  );
  const selectedTags = useReadableStore(
    router.stores.matches,
    selectTags,
    deepEqual,
  );
  const tags =
    (isServer ?? router.isServer)
      ? composeSsrBodyScripts(
          [selectedTags, []],
          router.serverSsr?.takeInitialHydrationScriptTags(),
        )
      : selectedTags;
  return tags.map((tag) => renderPositionedRouterTag(tag));
}

function renderNotFound(
  router: AnyRouter,
  route: AnyRoute,
  match: AnyRouteMatch,
): FigNode {
  const NotFoundComponent =
    route.options.notFoundComponent ?? router.options.defaultNotFoundComponent;
  return NotFoundComponent === undefined
    ? null
    : createElement(NotFoundComponent, {
        data: match.error,
        isNotFound: true,
        routeId: match.routeId,
      });
}
