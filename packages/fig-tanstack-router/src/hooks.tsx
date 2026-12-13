import {
  createContext,
  type FigNode,
  readContext,
  useBeforePaint,
  useCallback,
  useMemo,
} from "@bgub/fig";
import {
  type AnyRouteMatch,
  type AnyRouter,
  type DeepPartial,
  deepEqual,
  type Expand,
  type FromPathOption,
  type MakeOptionalPathParams,
  type MakeOptionalSearchParams,
  type MakeRouteMatch,
  type MakeRouteMatchUnion,
  type MaskOptions,
  type Manifest,
  type MatchRouteOptions,
  type NavigateOptions,
  replaceEqualDeep,
  type RegisteredRouter,
  type ResolveRoute,
  type ResolveUseLoaderDeps,
  type ResolveUseParams,
  type ResolveUseSearch,
  type RouteIds,
  type RouterReadableStore,
  type RouterState,
  type StrictOrFrom,
  type ThrowConstraint,
  type ThrowOrOptional,
  type ToSubOptionsProps,
  type UseLoaderDepsResult,
  type UseNavigateResult,
  type UseParamsResult,
  type UseRouteContextResult,
  type UseSearchResult,
} from "@tanstack/router-core";
import { useReadableStore } from "./store.ts";

export type StructuralSharingOptions = {
  structuralSharing?: boolean;
};

export type SelectRouteValue<TValue, TSelected> = StructuralSharingOptions & {
  select?: (value: TValue) => TSelected;
};

export type RouteMatchResult<
  TRouter extends AnyRouter,
  TFrom,
  TStrict extends boolean,
  TSelected,
> = unknown extends TSelected
  ? TStrict extends true
    ? MakeRouteMatch<TRouter["routeTree"], TFrom, true>
    : MakeRouteMatchUnion<TRouter>
  : TSelected;

interface RouterContextValue {
  manifest?: Manifest;
  ownerDocument: Document | undefined;
  router: AnyRouter;
}

export const RouterContext = createContext<RouterContextValue | null>(null);
type MatchContextValue = {
  match: AnyRouteMatch;
  store: RouterReadableStore<AnyRouteMatch | undefined>;
};
export const MatchContext = createContext<MatchContextValue | null>(null);
const missingMatch = Symbol("missing route match");
const noSelection = Symbol("no selection");
const missingMatchStore = {
  get: () => undefined,
};
export function useRouter<
  TRouter extends AnyRouter = RegisteredRouter,
>(): TRouter {
  return readRouterContext().router as TRouter;
}

export function readRouterContext(): RouterContextValue {
  const value = readContext(RouterContext);
  if (value === null) {
    throw new Error("Router hooks must be used inside <RouterProvider>.");
  }
  return value;
}

function applyStructuralSharing<TSelected>(
  previous: { value: TSelected | typeof noSelection },
  next: TSelected,
  structuralSharing: boolean,
): TSelected {
  if (structuralSharing && previous.value !== noSelection) {
    next = replaceEqualDeep(previous.value, next);
  }
  previous.value = next;
  return next;
}

function useStoreSelector<TValue, TSelected = TValue>(
  router: AnyRouter,
  options?: SelectRouteValue<TValue, TSelected>,
): ((value: TValue) => TSelected) | undefined {
  const previous = useMemo<{
    value: TSelected | typeof noSelection;
  }>(() => ({ value: noSelection }), []);
  const select = options?.select;
  const structuralSharing =
    options?.structuralSharing ??
    router.options.defaultStructuralSharing ??
    false;
  const selector = useCallback(
    (value: TValue) =>
      applyStructuralSharing(
        previous,
        (select === undefined ? value : select(value)) as TSelected,
        structuralSharing,
      ),
    [previous, select, structuralSharing],
  );
  return select === undefined && !structuralSharing ? undefined : selector;
}

export function useRouterState<
  TRouter extends AnyRouter = RegisteredRouter,
  TSelected = RouterState<TRouter["routeTree"]>,
>(
  options?: SelectRouteValue<RouterState<TRouter["routeTree"]>, TSelected> & {
    router?: TRouter;
  },
): TSelected {
  const router = options?.router ?? readRouterContext().router;
  const select = useStoreSelector(router, options);
  return useReadableStore(router.stores.__store, select) as TSelected;
}

export function useLocation<
  TRouter extends AnyRouter = RegisteredRouter,
  TLocation = RouterState<TRouter["routeTree"]>["location"],
>(
  options?: SelectRouteValue<
    RouterState<TRouter["routeTree"]>["location"],
    TLocation
  >,
): TLocation {
  const router = useRouter<TRouter>();
  const select = useStoreSelector(router, options);
  return useReadableStore(router.stores.location, select) as TLocation;
}

export function useCanGoBack(): boolean {
  const router = useRouter<AnyRouter>();
  return useReadableStore(router.stores.location, router.history.canGoBack);
}

type TypedMatchOptions<
  TRouter extends AnyRouter,
  TFrom,
  TStrict extends boolean,
  TThrow extends boolean,
  TSelected,
> = StrictOrFrom<TRouter, TFrom, TStrict> &
  SelectRouteValue<
    MakeRouteMatch<TRouter["routeTree"], TFrom, TStrict>,
    TSelected
  > & {
    shouldThrow?: TThrow;
  };

export function useMatch<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string | undefined = undefined,
  TStrict extends boolean = true,
  TThrow extends boolean = true,
  TSelected = unknown,
>(
  options?: TypedMatchOptions<
    TRouter,
    TFrom,
    TStrict,
    ThrowConstraint<TStrict, TThrow>,
    TSelected
  >,
): ThrowOrOptional<
  RouteMatchResult<TRouter, TFrom, TStrict, TSelected>,
  TThrow
> {
  return useMatchValue(
    options?.from,
    options,
    null,
    options?.shouldThrow,
  ) as ThrowOrOptional<
    RouteMatchResult<TRouter, TFrom, TStrict, TSelected>,
    TThrow
  >;
}

type MatchValueKey = "context" | "loaderDeps" | "params" | "search" | null;

export function useMatchValue<TValue>(
  from: string | undefined,
  options: SelectRouteValue<TValue, unknown> | undefined,
  key: MatchValueKey,
  shouldThrow = true,
): unknown {
  const router = useRouter<AnyRouter>();
  const nearestMatch = readContext(MatchContext);
  const useNearestMatch =
    from === undefined || nearestMatch?.match.routeId === from;
  const store =
    (useNearestMatch
      ? nearestMatch?.store
      : router.stores.getMatchStore(from)) ?? missingMatchStore;
  const fallbackMatch = useNearestMatch ? nearestMatch?.match : undefined;
  const select = options?.select;
  const structuralSharing =
    options?.structuralSharing ??
    router.options.defaultStructuralSharing ??
    false;
  const previous = useMemo<{ value: unknown }>(
    () => ({ value: noSelection }),
    [],
  );
  const selectPresentMatch = useCallback(
    (match: AnyRouteMatch | undefined) => {
      const presentMatch = match ?? fallbackMatch;
      if (presentMatch === undefined) return missingMatch;
      const raw = (key === null ? presentMatch : presentMatch[key]) as TValue;
      return applyStructuralSharing(
        previous,
        select === undefined ? raw : select(raw),
        structuralSharing,
      );
    },
    [fallbackMatch, key, previous, select, structuralSharing],
  );
  const selected = useReadableStore(store, selectPresentMatch);
  if (selected === missingMatch) {
    if (shouldThrow) {
      throw new Error(
        `Could not find an active match for ${from ? `route ${JSON.stringify(from)}` : "the nearest route"}.`,
      );
    }
    return undefined;
  }
  return selected;
}

type TypedRouteValueOptions<
  TRouter extends AnyRouter,
  TFrom,
  TStrict extends boolean,
  TValue,
  TSelected,
> = StrictOrFrom<TRouter, TFrom, TStrict> & SelectRouteValue<TValue, TSelected>;

export function useParams<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string | undefined = undefined,
  TStrict extends boolean = true,
  TThrow extends boolean = true,
  TSelected = unknown,
>(
  options?: TypedRouteValueOptions<
    TRouter,
    TFrom,
    TStrict,
    ResolveUseParams<TRouter, TFrom, TStrict>,
    TSelected
  > & { shouldThrow?: ThrowConstraint<TStrict, TThrow> },
): ThrowOrOptional<
  UseParamsResult<TRouter, TFrom, TStrict, TSelected>,
  TThrow
> {
  return useMatchValue(
    options?.from,
    options,
    "params",
    options?.shouldThrow,
  ) as ThrowOrOptional<
    UseParamsResult<TRouter, TFrom, TStrict, TSelected>,
    TThrow
  >;
}

export function useSearch<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string | undefined = undefined,
  TStrict extends boolean = true,
  TThrow extends boolean = true,
  TSelected = unknown,
>(
  options?: TypedRouteValueOptions<
    TRouter,
    TFrom,
    TStrict,
    ResolveUseSearch<TRouter, TFrom, TStrict>,
    TSelected
  > & { shouldThrow?: ThrowConstraint<TStrict, TThrow> },
): ThrowOrOptional<
  UseSearchResult<TRouter, TFrom, TStrict, TSelected>,
  TThrow
> {
  return useMatchValue(
    options?.from,
    options,
    "search",
    options?.shouldThrow,
  ) as ThrowOrOptional<
    UseSearchResult<TRouter, TFrom, TStrict, TSelected>,
    TThrow
  >;
}

export function useLoaderDeps<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends RouteIds<TRouter["routeTree"]> = RouteIds<
    TRouter["routeTree"]
  >,
  TSelected = unknown,
>(
  options?: SelectRouteValue<
    ResolveUseLoaderDeps<TRouter, TFrom>,
    TSelected
  > & { from: TFrom },
): UseLoaderDepsResult<TRouter, TFrom, TSelected> {
  return useMatchValue(
    options?.from,
    options,
    "loaderDeps",
  ) as UseLoaderDepsResult<TRouter, TFrom, TSelected>;
}

export function useRouteContext<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string | undefined = undefined,
  TStrict extends boolean = true,
  TSelected = unknown,
>(
  options?: TypedRouteValueOptions<
    TRouter,
    TFrom,
    TStrict,
    UseRouteContextResult<TRouter, TFrom, TStrict, unknown>,
    TSelected
  >,
): UseRouteContextResult<TRouter, TFrom, TStrict, TSelected> {
  return useMatchValue(
    options?.from,
    options,
    "context",
  ) as UseRouteContextResult<TRouter, TFrom, TStrict, TSelected>;
}

export function useNavigate<
  TRouter extends AnyRouter = RegisteredRouter,
  TDefaultFrom extends string = string,
>(options?: {
  from?: FromPathOption<TRouter, TDefaultFrom>;
}): UseNavigateResult<TDefaultFrom> {
  return useNavigateFrom(options?.from) as UseNavigateResult<TDefaultFrom>;
}

export function useNavigateFrom(
  from: string | undefined,
): UseNavigateResult<string> {
  const router = useRouter<AnyRouter>();
  return useCallback(
    ((navigateOptions: NavigateOptions) =>
      router.navigate({
        ...navigateOptions,
        from: navigateOptions.from ?? from,
      } as never)) as UseNavigateResult<string>,
    [from, router],
  );
}

export function Navigate<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string = string,
  const TTo extends string | undefined = undefined,
  const TMaskFrom extends string = TFrom,
  const TMaskTo extends string = "",
>(props: NavigateOptions<TRouter, TFrom, TTo, TMaskFrom, TMaskTo>): null {
  const navigate = useNavigateFrom(undefined);
  const previous = useMemo<{ props: typeof props | undefined }>(
    () => ({ props: undefined }),
    [],
  );
  useBeforePaint(() => {
    if (previous.props === undefined || !deepEqual(previous.props, props)) {
      previous.props = props;
      void navigate(props as never);
    }
    return undefined;
  }, [navigate, previous, props]);
  return null;
}

export type UseMatchesOptions<
  TRouter extends AnyRouter,
  TSelected,
> = StructuralSharingOptions & {
  select?: (matches: Array<MakeRouteMatchUnion<TRouter>>) => TSelected;
};

export type UseMatchesResult<
  TRouter extends AnyRouter,
  TSelected,
> = unknown extends TSelected ? Array<MakeRouteMatchUnion<TRouter>> : TSelected;

export function useMatches<
  TRouter extends AnyRouter = RegisteredRouter,
  TSelected = unknown,
>(
  options?: UseMatchesOptions<TRouter, TSelected>,
): UseMatchesResult<TRouter, TSelected> {
  const router = useRouter<TRouter>();
  const select = useStoreSelector(router, options);
  return useReadableStore(
    router.stores.matches,
    select as (matches: AnyRouteMatch[]) => TSelected,
  ) as UseMatchesResult<TRouter, TSelected>;
}

export type UseMatchRouteOptions<
  TRouter extends AnyRouter = RegisteredRouter,
  TFrom extends string = string,
  TTo extends string | undefined = undefined,
  TMaskFrom extends string = TFrom,
  TMaskTo extends string = "",
> = ToSubOptionsProps<TRouter, TFrom, TTo> &
  DeepPartial<MakeOptionalSearchParams<TRouter, TFrom, TTo>> &
  DeepPartial<MakeOptionalPathParams<TRouter, TFrom, TTo>> &
  MaskOptions<TRouter, TMaskFrom, TMaskTo> &
  MatchRouteOptions;

export type MatchRouteFn<TRouter extends AnyRouter = RegisteredRouter> = <
  const TFrom extends string = string,
  const TTo extends string | undefined = undefined,
  const TMaskFrom extends string = TFrom,
  const TMaskTo extends string = "",
>(
  options: UseMatchRouteOptions<TRouter, TFrom, TTo, TMaskFrom, TMaskTo>,
) => false | Expand<ResolveRoute<TRouter, TFrom, TTo>["types"]["allParams"]>;

function selectLocationHref(
  location: { href: string } | undefined,
): string | undefined {
  return location?.href;
}

export function useMatchRoute<
  TRouter extends AnyRouter = RegisteredRouter,
>(): MatchRouteFn<TRouter> {
  const router = useRouter<TRouter>();
  useReadableStore(router.stores.location, selectLocationHref);
  useReadableStore(router.stores.resolvedLocation, selectLocationHref);
  useReadableStore(router.stores.status);
  return useCallback(
    (options: UseMatchRouteOptions<TRouter>) => {
      const { pending, caseSensitive, fuzzy, includeSearch, ...location } =
        options;
      return router.matchRoute(location as never, {
        pending,
        caseSensitive,
        fuzzy,
        includeSearch,
      });
    },
    [router],
  ) as MatchRouteFn<TRouter>;
}

export type MakeMatchRouteOptions<
  TRouter extends AnyRouter = RegisteredRouter,
  TFrom extends string = string,
  TTo extends string | undefined = undefined,
  TMaskFrom extends string = TFrom,
  TMaskTo extends string = "",
> = UseMatchRouteOptions<TRouter, TFrom, TTo, TMaskFrom, TMaskTo> & {
  children?:
    | FigNode
    | ((
        params?: Expand<
          ResolveRoute<TRouter, TFrom, TTo>["types"]["allParams"]
        >,
      ) => FigNode);
};

export function MatchRoute<
  TRouter extends AnyRouter = RegisteredRouter,
  const TFrom extends string = string,
  const TTo extends string | undefined = undefined,
  const TMaskFrom extends string = TFrom,
  const TMaskTo extends string = "",
>(
  props: MakeMatchRouteOptions<TRouter, TFrom, TTo, TMaskFrom, TMaskTo>,
): FigNode {
  const { children, ...options } = props;
  const params = useMatchRoute<TRouter>()(options as never);
  if (typeof children === "function") {
    return children(params === false ? undefined : params);
  }
  return params === false ? null : children;
}
