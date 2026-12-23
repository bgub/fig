import {
  createElement,
  type FigNode,
  useBeforePaint,
  useCallback,
  useMemo,
  useReactive,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { markClientOnlyHostProps } from "@bgub/fig/internal";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import {
  deepEqual,
  exactPathTest,
  isDangerousProtocol,
  type LinkOptions,
  type ParsedLocation,
  type RegisteredRouter,
  removeTrailingSlash,
} from "@tanstack/router-core";
import { isServer } from "@tanstack/router-core/isServer";
import { useRouter } from "./hooks.tsx";
import { runNavigationAttempt } from "./navigation-lifecycle.ts";
import { useReadableStore } from "./store.ts";

type AnchorProps = HostIntrinsicElements["a"];
type LinkStateProps = Partial<
  Omit<AnchorProps, "children" | "href" | "target">
>;

export type LinkRenderState = {
  isActive: boolean;
  isTransitioning: boolean;
};

export type LinkProps<
  TFrom extends string = string,
  TTo extends string | undefined = ".",
  TMaskFrom extends string = TFrom,
  TMaskTo extends string = ".",
> = Omit<AnchorProps, "children"> &
  LinkOptions<RegisteredRouter, TFrom, TTo, TMaskFrom, TMaskTo> & {
    activeProps?: LinkStateProps | (() => LinkStateProps);
    children?: FigNode | ((state: LinkRenderState) => FigNode);
    inactiveProps?: LinkStateProps | (() => LinkStateProps);
    preloadIntentProximity?: never;
  };

type ClientLinkProps<
  TFrom extends string,
  TTo extends string | undefined,
  TMaskFrom extends string,
  TMaskTo extends string,
> = {
  linkProps: LinkProps<TFrom, TTo, TMaskFrom, TMaskTo>;
  router: RegisteredRouter;
};

type ClientLinkLifecycle = {
  finishNavigation?: () => void;
  preloadTimeout?: ReturnType<typeof setTimeout>;
};

type ResolvedLinkTarget = {
  dangerous: boolean;
  external: boolean;
  href: string | undefined;
  isActive: boolean;
  toHref: string | undefined;
};

// Props the anchor never receives as authored: router options, and attributes
// that Link computes itself.
const linkOnlyProps = new Set(
  "__proto__ _fromLocation activeOptions activeProps aria-current aria-disabled bind children data-status data-transitioning disabled from hash hashScrollIntoView href ignoreBlocker inactiveProps mask mix params preload preloadDelay reloadDocument replace resetScroll search startTransition state target to unsafeRelative viewTransition".split(
    " ",
  ),
);

export function Link<
  const TFrom extends string = string,
  const TTo extends string | undefined = undefined,
  const TMaskFrom extends string = TFrom,
  const TMaskTo extends string = "",
>(props: LinkProps<TFrom, TTo, TMaskFrom, TMaskTo>): FigNode {
  const router = useRouter<RegisteredRouter>();
  // Keep one component wrapper on both SSR and client so nested useId() paths match.
  return createElement(
    (isServer ?? router.isServer) ? ServerLink : ClientLink,
    { linkProps: props, router } as never,
  );
}

const ServerLink =
  (isServer ?? true)
    ? function ServerLink<
        TFrom extends string,
        TTo extends string | undefined,
        TMaskFrom extends string,
        TMaskTo extends string,
      >({
        linkProps: props,
        router,
      }: ClientLinkProps<TFrom, TTo, TMaskFrom, TMaskTo>): FigNode {
        const target = resolveLinkTarget(
          router,
          router.stores.resolvedLocation.get() ?? router.stores.location.get(),
          props,
        );
        const { anchorProps, stateBind, stateMix } = buildAnchorProps(
          props,
          target,
        );
        const merge = <T,>(a: T, b: T): T => (a ? (b ? [a, b] : a) : b) as T;
        const serverBind = merge(props.bind, stateBind);
        if (serverBind !== undefined) anchorProps.bind = serverBind;
        const serverMix = merge(props.mix, stateMix);
        if (serverMix !== undefined) anchorProps.mix = serverMix;
        const element = createElement(
          "a",
          anchorProps,
          typeof props.children === "function"
            ? props.children({
                isActive: target.isActive,
                isTransitioning: false,
              })
            : props.children,
        );
        markClientOnlyHostProps(element.props, "on()");
        return element;
      }
    : (undefined as never);

function ClientLink<
  TFrom extends string,
  TTo extends string | undefined,
  TMaskFrom extends string,
  TMaskTo extends string,
>({
  linkProps: props,
  router,
}: ClientLinkProps<TFrom, TTo, TMaskFrom, TMaskTo>): FigNode {
  const selectTarget = useCallback(
    (resolvedLocation: ParsedLocation | undefined) =>
      resolveLinkTarget(
        router,
        resolvedLocation ?? router.stores.location.get(),
        props,
      ),
    [props, router],
  );
  const target = useReadableStore(
    router.stores.resolvedLocation,
    selectTarget,
    equalLinkTarget,
  );
  const [isTransitioning, setIsTransitioning] = useState(false);
  const lifecycle = useMemo<ClientLinkLifecycle>(() => ({}), []);
  useBeforePaint(
    (signal) => {
      signal.addEventListener(
        "abort",
        () => {
          lifecycle.finishNavigation?.();
          cancelPendingPreload(lifecycle);
        },
        { once: true },
      );
      return undefined;
    },
    [lifecycle, router],
  );

  const { anchorProps, stateBind, stateMix } = buildAnchorProps(props, target);
  const preload =
    props.disabled ||
    props.reloadDocument ||
    target.external ||
    target.dangerous ||
    props.href !== undefined
      ? false
      : (props.preload ?? router.options.defaultPreload);
  const preloadDelay =
    props.preloadDelay ?? router.options.defaultPreloadDelay ?? 0;
  const renderedChildren =
    typeof props.children === "function"
      ? props.children({ isActive: target.isActive, isTransitioning })
      : props.children;

  // An intent timer can fire between a commit that changed the mode and the
  // effect below that clears the timer.
  const preloadRoute = useStableEvent((mode: typeof preload) => {
    if (preload !== mode) return;
    void router
      .preloadRoute<TFrom, TTo, TMaskFrom, TMaskTo>(props)
      .catch((error: unknown) => {
        console.warn("Error preloading route", error);
      });
  });

  useReactive(() => {
    if (preload !== "intent") cancelPendingPreload(lifecycle);
    if (preload === "render") preloadRoute("render");
  }, [lifecycle, preload, preloadRoute, router, target.toHref]);

  const viewportBind = useCallback(
    (element: HTMLAnchorElement, signal: AbortSignal): undefined => {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          preloadRoute("viewport");
        }
      });
      observer.observe(element);
      signal.addEventListener("abort", () => observer.disconnect(), {
        once: true,
      });
      return undefined;
    },
    [preloadRoute],
  );

  const handleClick = useStableEvent((event: MouseEvent) => {
    const effectiveTarget =
      anchorProps.target ??
      (event.currentTarget instanceof Element
        ? event.currentTarget.getAttribute("target")
        : null);
    if (
      props.disabled ||
      target.dangerous ||
      target.external ||
      props.reloadDocument ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (effectiveTarget !== null &&
        effectiveTarget !== "" &&
        effectiveTarget !== "_self") ||
      anchorProps.download !== undefined
    ) {
      return;
    }
    event.preventDefault();
    lifecycle.finishNavigation?.();
    setIsTransitioning(true);
    let navigationAttempt: ReturnType<typeof runNavigationAttempt> | undefined;
    const unsubscribe = router.subscribe("onResolved", () => {
      if (!navigationAttempt?.blockersPending) cancelNavigation();
    });
    const cancelNavigation = () => {
      unsubscribe();
      if (lifecycle.finishNavigation !== cancelNavigation) return;
      lifecycle.finishNavigation = undefined;
      setIsTransitioning(false);
    };
    lifecycle.finishNavigation = cancelNavigation;
    navigationAttempt = runNavigationAttempt(router, cancelNavigation, () =>
      router.navigate<RegisteredRouter, TTo, TFrom, TMaskFrom, TMaskTo>(props),
    );
  });

  const clickMixin = useMemo(() => on("click", handleClick), [handleClick]);
  const intentMixins = useMemo(() => {
    if (preload !== "intent") return undefined;
    const preloadNow = () => preloadRoute("intent");
    const begin = () => {
      if (preloadDelay === 0) preloadNow();
      else if (lifecycle.preloadTimeout === undefined) {
        lifecycle.preloadTimeout = setTimeout(() => {
          lifecycle.preloadTimeout = undefined;
          preloadNow();
        }, preloadDelay);
      }
    };
    const cancel = () => cancelPendingPreload(lifecycle);
    return [
      on("mouseenter", begin),
      on("mouseleave", cancel),
      on("focus", begin),
      on("blur", cancel),
      on("touchstart", preloadNow),
    ];
  }, [preload, lifecycle, preloadDelay, preloadRoute]);
  const activeViewportBind = preload === "viewport" && viewportBind;

  if (isTransitioning) anchorProps["data-transitioning"] = "transitioning";
  if (activeViewportBind || props.bind || stateBind) {
    anchorProps.bind = [activeViewportBind, props.bind, stateBind];
  }
  anchorProps.mix =
    props.mix || stateMix || intentMixins
      ? [props.mix, stateMix, clickMixin, intentMixins]
      : clickMixin;

  return createElement("a", anchorProps, renderedChildren);
}

function resolveLinkTarget<
  TFrom extends string,
  TTo extends string | undefined,
  TMaskFrom extends string,
  TMaskTo extends string,
>(
  router: RegisteredRouter,
  currentLocation: ParsedLocation,
  props: LinkProps<TFrom, TTo, TMaskFrom, TMaskTo>,
): ResolvedLinkTarget {
  const { activeOptions, disabled, href: explicitHref, to } = props;
  const absolute = isAbsoluteLinkTarget(to, router.origin);
  const next = !absolute
    ? router.buildLocation<RegisteredRouter, TTo, TFrom, TMaskFrom, TMaskTo>({
        ...props,
        _isNavigate: false,
      })
    : undefined;
  const displayedLocation = next?.maskedLocation ?? next;
  const href = disabled
    ? undefined
    : (explicitHref ??
      (absolute
        ? to
        : router.history.createHref(displayedLocation!.publicHref) || "/"));
  const external =
    absolute ||
    displayedLocation?.external === true ||
    (explicitHref !== undefined &&
      isAbsoluteLinkTarget(explicitHref, router.origin));
  const dangerous =
    href !== undefined && (external || explicitHref !== undefined)
      ? isDangerousProtocol(href, router.protocolAllowlist)
      : false;
  const exact = activeOptions?.exact ?? false;
  const isActive =
    next !== undefined &&
    !external &&
    linkPathIsActive(
      currentLocation.pathname,
      next.pathname,
      router.basepath,
      exact,
    ) &&
    (activeOptions?.includeSearch === false ||
      deepEqual(
        currentLocation.search,
        next.search,
        !exact,
        activeOptions?.explicitUndefined ?? false,
      )) &&
    (!activeOptions?.includeHash || currentLocation.hash === next.hash);

  return {
    dangerous,
    external,
    href,
    isActive,
    toHref: next?.href,
  };
}

function equalLinkTarget(
  a: ResolvedLinkTarget,
  b: ResolvedLinkTarget,
): boolean {
  return (
    a.isActive === b.isActive &&
    a.href === b.href &&
    a.external === b.external &&
    a.dangerous === b.dangerous &&
    a.toHref === b.toHref
  );
}

function buildAnchorProps<
  TFrom extends string,
  TTo extends string | undefined,
  TMaskFrom extends string,
  TMaskTo extends string,
>(
  props: LinkProps<TFrom, TTo, TMaskFrom, TMaskTo>,
  target: ResolvedLinkTarget,
) {
  const { disabled, activeProps, inactiveProps } = props;
  const selectedStateProps = target.isActive ? activeProps : inactiveProps;
  const stateProps =
    typeof selectedStateProps === "function"
      ? selectedStateProps()
      : selectedStateProps;
  const anchorProps: AnchorProps = {};
  copyAnchorProps(anchorProps, props);
  if (stateProps !== undefined) copyAnchorProps(anchorProps, stateProps);

  if (target.isActive) {
    anchorProps["aria-current"] = "page";
    anchorProps["data-status"] = "active";
  }
  if (disabled) {
    anchorProps["aria-disabled"] = true;
    anchorProps.role = "link";
  }
  if (!target.dangerous && target.href !== undefined) {
    anchorProps.href = target.href;
  }
  if (props.target !== undefined) anchorProps.target = props.target;

  return {
    anchorProps,
    stateBind: stateProps?.bind,
    stateMix: stateProps?.mix,
  };
}

// Later sources win, except that `class` strings and `style` objects combine.
function copyAnchorProps(anchorProps: object, source: object): void {
  const to = anchorProps as Record<string, unknown>;
  const from = source as Record<string, unknown>;
  for (const key in from) {
    if (linkOnlyProps.has(key) || !Object.hasOwn(from, key)) continue;
    const previous = to[key];
    let value = from[key];
    if (key === "class" || key === "style") {
      if (value == null) continue;
      if (typeof previous === "string" && typeof value === "string") {
        value = `${previous} ${value}`;
      } else if (typeof previous === "object" && typeof value === "object") {
        value = { ...previous, ...value };
      }
    }
    to[key] = value;
  }
}

function cancelPendingPreload(lifecycle: ClientLinkLifecycle): void {
  clearTimeout(lifecycle.preloadTimeout);
  lifecycle.preloadTimeout = undefined;
}

function linkPathIsActive(
  currentPathname: string,
  nextPathname: string,
  basepath: string,
  exact: boolean,
): boolean {
  if (exact) return exactPathTest(currentPathname, nextPathname, basepath);
  const current = removeTrailingSlash(currentPathname, basepath);
  const next = removeTrailingSlash(nextPathname, basepath);
  return (
    current.startsWith(next) &&
    (current.length === next.length || current[next.length] === "/")
  );
}

function isAbsoluteLinkTarget(
  value: unknown,
  origin: string | undefined,
): value is string {
  if (typeof value !== "string") return false;
  if (!value.startsWith("//") && !value.includes(":")) return false;
  try {
    new URL(value, origin);
    return true;
  } catch {
    return false;
  }
}
