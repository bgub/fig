import type { BlockerFnArgs, NavigationBlocker } from "@tanstack/history";
import type { AnyRouter } from "@tanstack/router-core";

type RegisteredNavigationBlocker = {
  blockerFn: NavigationBlocker["blockerFn"];
  enableBeforeUnload: () => boolean;
};

type NavigationAttempt = {
  blockersPending: boolean;
  onBlocked: () => void;
};

type NavigationBroker = {
  blockers: Set<RegisteredNavigationBlocker>;
  pendingAttempt?: NavigationAttempt;
  run: (onBlocked: () => void, navigate: () => void) => NavigationAttempt;
  unregisterHistoryBlocker: () => void;
};

const navigationBrokers = new WeakMap<AnyRouter, NavigationBroker>();

export function registerNavigationBlocker(
  router: AnyRouter,
  blocker: RegisteredNavigationBlocker,
): () => void {
  const broker =
    navigationBrokers.get(router) ?? createNavigationBroker(router);
  broker.blockers.add(blocker);

  return () => {
    if (!broker.blockers.delete(blocker) || broker.blockers.size > 0) return;
    broker.unregisterHistoryBlocker();
    navigationBrokers.delete(router);
  };
}

/** Returns the attempt when blockers are registered, so callers can wait. */
export function runNavigationAttempt(
  router: AnyRouter,
  onBlocked: () => void,
  navigate: () => void,
): Readonly<NavigationAttempt> | undefined {
  const broker = navigationBrokers.get(router);
  if (broker !== undefined) return broker.run(onBlocked, navigate);
  navigate();
  return undefined;
}

function createNavigationBroker(router: AnyRouter): NavigationBroker {
  const broker: NavigationBroker = {
    blockers: new Set(),
    run(onBlocked, navigate) {
      const previousAttempt = broker.pendingAttempt;
      const attempt: NavigationAttempt = { blockersPending: true, onBlocked };
      broker.pendingAttempt = attempt;
      try {
        navigate();
      } finally {
        const current = broker.pendingAttempt;
        if (current === attempt) attempt.blockersPending = false;
        if (current === attempt || current === undefined) {
          broker.pendingAttempt = previousAttempt;
        }
      }
      return attempt;
    },
    unregisterHistoryBlocker: router.history.block({
      blockerFn: (args: BlockerFnArgs) => runNavigationBlockers(broker, args),
      enableBeforeUnload: () => {
        for (const blocker of broker.blockers) {
          if (blocker.enableBeforeUnload()) return true;
        }
        return false;
      },
    }),
  };
  navigationBrokers.set(router, broker);
  return broker;
}

async function runNavigationBlockers(
  broker: NavigationBroker,
  args: BlockerFnArgs,
): Promise<boolean> {
  const attempt = broker.pendingAttempt;
  broker.pendingAttempt = undefined;
  try {
    for (const blocker of Array.from(broker.blockers)) {
      if (!broker.blockers.has(blocker)) continue;
      if (await blocker.blockerFn(args)) {
        attempt?.onBlocked();
        return true;
      }
    }
    return false;
  } catch (error) {
    attempt?.onBlocked();
    throw error;
  } finally {
    if (attempt !== undefined) attempt.blockersPending = false;
  }
}
