import { transition, useBeforePaint } from "@bgub/fig";
import { flushSync } from "@bgub/fig-dom";
import type { RouterHistory } from "@tanstack/history";
import {
  _getRenderedMatches,
  type AnyRouteMatch,
  type AnyRouter,
  getLocationChangeInfo,
  setupScrollRestoration,
  trimPathRight,
  type ViewTransitionOptions,
} from "@tanstack/router-core";
import { useRouter } from "./hooks.tsx";

type HistoryUpdate = Parameters<Parameters<RouterHistory["subscribe"]>[0]>[0];
type TransitionRouter = AnyRouter & { _cancelTransition?: () => void };

export function settleTransition(
  acknowledgement: NonNullable<AnyRouter["_rendered"]>,
  rendered: boolean,
): void {
  const settle = acknowledgement[1];
  acknowledgement.length = 0;
  settle?.(rendered);
}

function resolveViewTransitionTypes(
  router: AnyRouter,
  viewTransition: boolean | ViewTransitionOptions | undefined,
): Array<string> | undefined {
  if (!viewTransition || typeof viewTransition !== "object") return undefined;
  try {
    const types =
      typeof viewTransition.types === "function"
        ? viewTransition.types(
            getLocationChangeInfo(
              router.latestLocation,
              router.stores.resolvedLocation.get(),
            ),
          )
        : viewTransition.types;
    return types && types.length > 0 ? types : undefined;
  } catch (error) {
    console.error("Error resolving view transition types", error);
    return undefined;
  }
}

export function Transitioner({
  committedMatches,
  render,
  retire,
}: {
  committedMatches: { current: Array<AnyRouteMatch> | null };
  render: (matches: Array<AnyRouteMatch>) => void;
  retire: (superseded: Array<AnyRouteMatch>) => void;
}): null {
  const router = useRouter<AnyRouter>() as TransitionRouter;
  const acknowledgement = (router._rendered ??= []);

  useBeforePaint(
    (signal) => {
      let nextTransitionId = 0;
      let nextTransitionTypes: ReadonlyArray<string> | undefined;
      // True whenever `router.stores.matches` holds matches from a navigation
      // that has not committed to the screen (including after supersession),
      // so non-navigation store notifications cannot promote them urgently.
      let liveMatchesDesynced = false;
      let pendingUrgent = false;
      const startTransition = (
        callback: () => void,
        expected: Array<AnyRouteMatch>,
      ) =>
        new Promise<boolean>((resolve, reject) => {
          settleTransition(acknowledgement, false);
          liveMatchesDesynced = true;
          const isPendingOffer = _getRenderedMatches(expected).some(
            (match) => match.status === "pending",
          );
          pendingUrgent = isPendingOffer;
          const settle = (rendered: boolean) => {
            pendingUrgent = false;
            if (rendered) liveMatchesDesynced = false;
            resolve(rendered);
          };
          acknowledgement.push(expected, settle);
          const run = () => {
            try {
              render(expected);
              callback();
            } catch (error) {
              if (acknowledgement[1] === settle) acknowledgement.length = 0;
              reject(error);
            }
          };
          if (isPendingOffer) {
            run();
            return;
          }
          const types = nextTransitionTypes;
          nextTransitionTypes = undefined;
          transition(run, types === undefined ? undefined : { types });
        });
      const cancelTransition = () => settleTransition(acknowledgement, false);
      const startRouterViewTransition = (commit: () => Promise<void>) => {
        const viewTransition =
          router.shouldViewTransition ?? router.options.defaultViewTransition;
        router.shouldViewTransition = undefined;
        const types = resolveViewTransitionTypes(router, viewTransition);
        const token = ++nextTransitionId;
        nextTransitionTypes = types;
        return Promise.resolve(commit()).finally(() => {
          if (nextTransitionId === token) nextTransitionTypes = undefined;
        });
      };
      const previousStartTransition = router.startTransition;
      const previousStartViewTransition = router.startViewTransition;
      const previousCancelTransition = router._cancelTransition;
      router.startTransition = startTransition;
      router.startViewTransition = startRouterViewTransition;
      router._cancelTransition = cancelTransition;

      // When a new navigation begins while an earlier transition is still
      // uncommitted (for example suspended in Fig or an urgent pending offer),
      // settle and retire that pending state update on the matching lane. If
      // the earlier navigation already committed during a deferred native
      // view-transition capture, `retire` observes the updated committed
      // matches and becomes a no-op instead of bouncing backwards.
      const unsubscribeBeforeLoad = router.subscribe("onBeforeLoad", () => {
        const superseded = acknowledgement[0];
        if (superseded === undefined) return;
        const urgent = pendingUrgent;
        settleTransition(acknowledgement, false);
        if (urgent) {
          flushSync(() => {
            retire(superseded);
          });
        } else {
          transition(() => {
            retire(superseded);
          });
        }
      });

      const unsubscribeMatches = router.stores.matches.subscribe?.(
        (nextMatches) => {
          if (!liveMatchesDesynced && acknowledgement.length === 0) {
            render(nextMatches);
          }
        },
      ).unsubscribe;
      if (!liveMatchesDesynced && acknowledgement.length === 0) {
        render(router.stores.matches.get());
      }

      signal.addEventListener(
        "abort",
        () => {
          unsubscribeBeforeLoad();
          unsubscribeMatches?.();
          cancelTransition();
          if (router.startTransition === startTransition) {
            router.startTransition = previousStartTransition;
          }
          if (router.startViewTransition === startRouterViewTransition) {
            router.startViewTransition = previousStartViewTransition;
          }
          if (router._cancelTransition === cancelTransition) {
            router._cancelTransition = previousCancelTransition;
          }
        },
        { once: true },
      );
      return undefined;
    },
    [acknowledgement, render, retire, router],
  );

  useBeforePaint(
    (signal) => {
      setupScrollRestoration(router);
      const unsubscribe = router.history.subscribe((update: HistoryUpdate) => {
        if (update.action.type !== "PUSH" && update.action.type !== "REPLACE") {
          router.shouldViewTransition = undefined;
        }
        void router.load(update).catch(logRouterLoadError);
      });
      signal.addEventListener("abort", unsubscribe, { once: true });

      router.updateLatestLocation();
      const location = router.latestLocation;
      const nextLocation = router.buildLocation({
        _includeValidateSearch: true,
        hash: true,
        params: true,
        search: true,
        state: true,
        to: location.pathname,
      });
      if (
        trimPathRight(location.publicHref) !==
        trimPathRight(nextLocation.publicHref)
      ) {
        void router
          .commitLocation({
            ...nextLocation,
            ignoreBlocker: true,
            replace: true,
          })
          .catch(logRouterLoadError);
        return undefined;
      }

      const resolvedLocation = router.stores.resolvedLocation.get();
      if (
        resolvedLocation?.href === location.href &&
        resolvedLocation.state.__TSR_key === location.state.__TSR_key
      ) {
        const matches = router.stores.matches.get();
        const emitRendered = () =>
          router.emit({
            type: "onRendered",
            ...getLocationChangeInfo(resolvedLocation, resolvedLocation),
          });
        if (committedMatches.current === matches) {
          emitRendered();
        } else {
          render(matches);
          acknowledgement.push(matches, (rendered) => {
            if (rendered) emitRendered();
          });
        }
      } else if (router.ssr === undefined && !router._tx) {
        void router.load().catch(logRouterLoadError);
      }
      return undefined;
    },
    [acknowledgement, committedMatches, render, router, router.history],
  );

  return null;
}

function logRouterLoadError(error: unknown): void {
  console.error("Error loading route", error);
}
