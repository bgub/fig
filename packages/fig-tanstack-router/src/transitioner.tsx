import { transition, useBeforePaint } from "@bgub/fig";
import type { RouterHistory } from "@tanstack/history";
import {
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
}

export function Transitioner({
  render,
}: {
  render: (matches: Array<AnyRouteMatch>) => void;
}): null {
  const router = useRouter<AnyRouter>() as TransitionRouter;
  const acknowledgement = (router._rendered ??= []);

  useBeforePaint(
    (signal) => {
      let nextTransitionId = 0;
      let nextTransitionTypes: ReadonlyArray<string> | undefined;
      const startTransition = (
        callback: () => void,
        expected: Array<AnyRouteMatch>,
      ) =>
        new Promise<boolean>((resolve, reject) => {
          settleTransition(acknowledgement, false);
          acknowledgement.push(expected, resolve);
          const run = () => {
            try {
              render(expected);
              callback();
            } catch (error) {
              if (acknowledgement[1] === resolve) acknowledgement.length = 0;
              reject(error);
            }
          };
          if (expected.some((match) => match.status === "pending")) {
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

      // Sync non-navigation store updates (such as background reloads and
      // `isFetching` toggles) into Fig state. Ignored while a navigation
      // transition is awaiting commit so uncommitted matches never leak into
      // urgent renders.
      const unsubscribeMatches = router.stores.matches.subscribe?.(
        (nextMatches) => {
          if (acknowledgement.length === 0) render(nextMatches);
        },
      ).unsubscribe;
      if (acknowledgement.length === 0) render(router.stores.matches.get());

      signal.addEventListener(
        "abort",
        () => {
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
    [acknowledgement, render, router],
  );

  useBeforePaint(
    (signal) => {
      setupScrollRestoration(router);
      const unsubscribe = router.history.subscribe((update: HistoryUpdate) => {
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
        render(matches);
        acknowledgement.push(matches, (rendered) => {
          if (rendered) {
            router.emit({
              type: "onRendered",
              ...getLocationChangeInfo(resolvedLocation, resolvedLocation),
            });
          }
        });
      } else if (router.ssr === undefined && !router._tx) {
        void router.load().catch(logRouterLoadError);
      }
      return undefined;
    },
    [acknowledgement, render, router, router.history],
  );

  return null;
}

function logRouterLoadError(error: unknown): void {
  console.error("Error loading route", error);
}
