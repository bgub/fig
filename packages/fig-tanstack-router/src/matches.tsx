import {
  assets,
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
  isNotFound,
  type RegisteredRouter,
  rootRouteId,
} from "@tanstack/router-core";
import { getScrollRestorationScriptForRouter } from "@tanstack/router-core/scroll-restoration-script";
import { isServer } from "@tanstack/router-core/isServer";
import { dataStoreFromContext } from "./data-context.ts";
import {
  MatchContext,
  MatchesContext,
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

function readRenderedMatches(router: AnyRouter): Array<AnyRouteMatch> {
  return readContext(MatchesContext) ?? router.stores.matches.get();
}

export function RouterProvider<TRouter extends AnyRouter = RegisteredRouter>({
  ownerDocument,
  router,
  ...options
}: RouterProviderProps<TRouter>): FigNode {
  // The route tree and route-match hooks render from one lane-aware Fig state
  // snapshot rather than reading live external stores. Navigations update this
  // state inside Fig transitions; urgent renders keep the committed matches
  // until the transition commits. Scoping state to router identity ensures
  // swapping the router prop never renders the old router's matches against
  // the new route tree.
  const [rendered, setRendered] = useState<{
    matches: Array<AnyRouteMatch>;
    router: AnyRouter;
  }>(() => ({
    matches: router.stores.matches.get(),
    router,
  }));
  const matches =
    rendered.router === router ? rendered.matches : router.stores.matches.get();
  const committedMatches = useMemo<{ current: Array<AnyRouteMatch> | null }>(
    () => ({ current: null }),
    [router],
  );
  const renderMatches = useCallback(
    (nextMatches: Array<AnyRouteMatch>) => {
      setRendered((previous) =>
        previous.router === router && previous.matches === nextMatches
          ? previous
          : { matches: nextMatches, router },
      );
    },
    [router],
  );
  const retireMatches = useCallback(
    (superseded: Array<AnyRouteMatch>) => {
      setRendered((previous) => {
        if (previous.router !== router || previous.matches !== superseded) {
          return previous;
        }
        const committed = committedMatches.current;
        if (committed === null || committed === superseded) return previous;
        return { matches: committed, router };
      });
    },
    [committedMatches, router],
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
    () => ({ committedMatches, manifest, ownerDocument, router }),
    [committedMatches, manifest, ownerDocument, router],
  );
  const transitioner =
    (isServer ?? router.isServer)
      ? createElement(ServerTransitioner)
      : createElement(Transitioner, {
          committedMatches,
          render: renderMatches,
          retire: retireMatches,
        });

  return createElement(
    RouterContext,
    { value: contextValue },
    transitioner,
    createElement(MatchesContext, { value: matches }, createElement(Matches)),
  );
}

// Keeps Matches at child index 1 on SSR so useId() paths match client hydration.
const ServerTransitioner =
  (isServer ?? true) ? () => null : (undefined as never);

export function Matches(): FigNode {
  const { committedMatches, router } = readRouterContext();
  const matches = readRenderedMatches(router);
  useBeforePaint(() => {
    if (committedMatches !== undefined) committedMatches.current = matches;
    const acknowledgement = router._rendered;
    if (acknowledgement?.[0] === matches) {
      settleTransition(acknowledgement, true);
    }
    return undefined;
  }, [committedMatches, matches, router]);
  const firstRouteId = matches[0]?.routeId;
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
  const match = readRenderedMatches(router).find(
    (candidate) => candidate.routeId === routeId,
  );
  if (match === undefined) {
    throw new Error(`Could not find route match ${JSON.stringify(routeId)}.`);
  }
  const errorState = useMemo(
    () => ({
      controller: undefined as AbortController | undefined,
      key: 0,
    }),
    [],
  );
  const route = getRoute(router, routeId);
  if (
    match.status === "error" &&
    errorState.controller !== match.abortController
  ) {
    errorState.controller = match.abortController;
    errorState.key += 1;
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

  const matchContent = createElement(
    MatchContext,
    { value: match },
    ErrorComponent || NotFoundComponent
      ? createElement(
          ErrorBoundary,
          {
            key:
              match.status === "error"
                ? `route-error:${errorState.key}`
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
  const parentMatch = readContext(MatchContext);
  const matches = readRenderedMatches(router);
  const parentIndex =
    parentMatch === null
      ? -1
      : matches.findIndex((match) => match.routeId === parentMatch.routeId);
  if (parentMatch?._notFound === true) {
    return renderNotFound(
      router,
      getRoute(router, parentMatch.routeId),
      parentMatch,
    );
  }
  if (parentMatch !== null && parentIndex === -1) return null;
  const childRouteId = matches[parentIndex + 1]?.routeId;
  return childRouteId === undefined
    ? null
    : createElement(Match, { routeId: childRouteId });
}

export function HeadContent(): FigNode {
  const { manifest, ownerDocument, router } = readRouterContext();
  return renderRouterHeadTags(
    collectRouterHeadTags(router, readRenderedMatches(router), manifest),
    ownerDocument,
  );
}

export function Scripts(): FigNode {
  const { manifest, router } = readRouterContext();
  const selectedTags = readRenderedMatches(router).flatMap(
    (match) => collectRouteAssets(router, match, manifest).scripts,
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
