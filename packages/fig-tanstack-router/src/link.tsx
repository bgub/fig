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

const linkOnlyProps = new Set(
  "__proto__ _fromLocation activeOptions activeProps bind children disabled from hash hashScrollIntoView href ignoreBlocker inactiveProps mask mix params preload preloadDelay reloadDocument replace resetScroll search startTransition state to unsafeRelative viewTransition".split(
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
  const { disabled } = props;
  const preload =
    props.reloadDocument ||
    target.external ||
    target.dangerous ||
    props.href !== undefined
      ? false
      : (props.preload ?? router.options.defaultPreload);
  const preloadDelay =
    props.preloadDelay ?? router.options.defaultPreloadDelay ?? 0;
  const intentPreload = preload === "intent";
  const activeIntentPreload = intentPreload && !disabled;
  const renderedChildren =
    typeof props.children === "function"
      ? props.children({ isActive: target.isActive, isTransitioning })
      : props.children;

  const preloadRoute = useStableEvent(() => {
    void router
      .preloadRoute<TFrom, TTo, TMaskFrom, TMaskTo>(props)
      .catch((error: unknown) => {
        console.warn("Error preloading route", error);
      });
  });

  useBeforePaint(() => {
    if (disabled || !intentPreload) cancelPendingPreload(lifecycle);
    return undefined;
  }, [disabled, intentPreload, lifecycle]);

  useReactive(() => {
    if (!disabled && preload === "render") preloadRoute();
  }, [disabled, preload, preloadRoute, router, target.toHref]);

  const viewportBind = useCallback(
    (element: HTMLAnchorElement, signal: AbortSignal): undefined => {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          preloadRoute();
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
      disabled ||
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
      if (navigationAttempt?.isBlockerPending() !== true) cancelNavigation();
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
    if (!activeIntentPreload) return undefined;
    const begin = () => {
      if (preloadDelay === 0) preloadRoute();
      else if (lifecycle.preloadTimeout === undefined) {
        lifecycle.preloadTimeout = setTimeout(() => {
          lifecycle.preloadTimeout = undefined;
          preloadRoute();
        }, preloadDelay);
      }
    };
    const cancel = () => cancelPendingPreload(lifecycle);
    return [
      on("mouseenter", begin),
      on("mouseleave", cancel),
      on("focus", begin),
      on("blur", cancel),
      on("touchstart", preloadRoute),
    ];
  }, [activeIntentPreload, lifecycle, preloadDelay, preloadRoute]);
  const activeViewportBind =
    !disabled && preload === "viewport" ? viewportBind : false;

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
  const anchorRecord: Record<string, unknown> = {};
  const sourceProps = props as unknown as Record<string, unknown>;
  for (const key in sourceProps) {
    if (!linkOnlyProps.has(key) && Object.hasOwn(sourceProps, key)) {
      anchorRecord[key] = sourceProps[key];
    }
  }
  const anchorProps = anchorRecord as unknown as AnchorProps;

  const selectedStateProps = target.isActive
    ? props.activeProps
    : props.inactiveProps;
  const stateProps =
    typeof selectedStateProps === "function"
      ? selectedStateProps()
      : selectedStateProps;

  let stateBind: LinkStateProps["bind"];
  let stateMix: LinkStateProps["mix"];
  if (stateProps !== undefined) {
    const {
      bind: nextBind,
      class: nextClass,
      mix: nextMix,
      style: nextStyle,
      ...restState
    } = stateProps;
    stateBind = nextBind;
    stateMix = nextMix;
    Object.assign(anchorProps, restState);
    if (nextClass != null) {
      anchorProps.class =
        typeof anchorProps.class === "string" && typeof nextClass === "string"
          ? `${anchorProps.class} ${nextClass}`
          : nextClass;
    }
    if (nextStyle != null) {
      anchorProps.style =
        typeof anchorProps.style === "object" &&
        anchorProps.style !== null &&
        typeof nextStyle === "object" &&
        nextStyle !== null
          ? { ...anchorProps.style, ...nextStyle }
          : nextStyle;
    }
  }

  if (target.isActive) {
    anchorProps["aria-current"] = "page";
    anchorProps["data-status"] = "active";
  } else {
    if ("aria-current" in anchorProps) anchorProps["aria-current"] = undefined;
    if ("data-status" in anchorProps) anchorProps["data-status"] = undefined;
  }
  if ("data-transitioning" in anchorProps) {
    anchorProps["data-transitioning"] = undefined;
  }
  if (props.disabled) {
    anchorProps["aria-disabled"] = true;
    anchorProps.role = "link";
  } else if ("aria-disabled" in anchorProps) {
    anchorProps["aria-disabled"] = undefined;
  }
  if (!target.dangerous && target.href !== undefined) {
    anchorProps.href = target.href;
  } else if ("href" in anchorProps) {
    anchorProps.href = undefined;
  }
  if (props.target !== undefined) {
    anchorProps.target = props.target;
  } else if ("target" in anchorProps) {
    anchorProps.target = undefined;
  }

  return { anchorProps, stateBind, stateMix };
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
