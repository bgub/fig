import { useBeforeLayout, useMemo, useStableEvent, useState } from "@bgub/fig";
import type { ChangeDetails } from "./changes.ts";

interface ValueOptions<Value> {
  value: Value | undefined;
  defaultValue: Value;
  onChange?: (
    value: Value,
    details: ChangeDetails,
    signal: AbortSignal,
  ) => void;
  equal?: (left: Value, right: Value) => boolean;
  reconcile: () => void;
}

interface Proposal {
  isCurrent(): boolean;
  notify(details: ChangeDetails): void;
  settle(accepted: boolean, details: ChangeDetails): void;
}

/** Notify all owners before accepting any of a compound change. */
export function requestChanges(
  details: ChangeDetails,
  ...proposals: Proposal[]
): boolean {
  const isCurrent = () => proposals.every((proposal) => proposal.isCurrent());
  for (const proposal of proposals) {
    // A callback may synchronously replace the entire request. Do not notify
    // remaining fields with stale values or abort newer callback work.
    if (!isCurrent()) break;
    proposal.notify(details);
  }
  const accepted = !details.isCanceled && isCurrent();
  for (const proposal of proposals) proposal.settle(accepted, details);
  return accepted;
}

/**
 * One owner publishes committed configuration and retains accepted intent.
 * Rendering only computes a snapshot. Notifications run in the request path,
 * never in state updaters that rendering can replay.
 */
export function useValueOwner<Value>(options: ValueOptions<Value>) {
  const [local, setLocal] = useState(() => ({ value: options.defaultValue }));
  const value = options.value === undefined ? local.value : options.value;
  const notify = useStableEvent(options.onChange ?? (() => {}));
  const owner = useMemo(() => {
    let committed = options;
    let pending = value;
    // The active token is invalidated on reentry, reset or conflicting commit.
    let active: { value: Value } | undefined;
    function accept(next: Value) {
      active = undefined;
      if (committed.value !== undefined) committed.reconcile();
      else {
        pending = next;
        setLocal({ value: next });
      }
    }
    function begin(next: Value, previous = pending) {
      const token = {
        value: next,
        changed: !(committed.equal ?? Object.is)(previous, next),
      };
      active = token;
      return token;
    }
    function settle(
      token: ReturnType<typeof begin>,
      accepted: boolean,
      details: ChangeDetails,
    ) {
      if (token !== active) return false;
      active = undefined;
      if (accepted) {
        if (token.changed) accept(token.value);
      } else if (details.event) committed.reconcile();
      return accepted;
    }
    return {
      current: () => pending,
      begin,
      notify,
      settle,
      accept,
      owns: (token: object) => active === token,
      reset: () =>
        accept(committed.value === undefined ? options.defaultValue : pending),
      change(next: Value, details: ChangeDetails, previous?: Value) {
        const token = begin(next, previous);
        if (token.changed) notify(next, details);
        return settle(token, !details.isCanceled, details);
      },
      commit(next: ValueOptions<Value>, rendered: Value) {
        if (!Object.is(committed.value, next.value)) {
          // Only an acknowledgement in the same controlled mode lets the
          // rest of an in-flight compound request finish.
          if (
            next.value === undefined ||
            committed.value === undefined ||
            (active && !(next.equal ?? Object.is)(active.value, rendered))
          )
            active = undefined;
          pending = rendered;
        }
        committed = next;
      },
    };
  }, []);
  useBeforeLayout(() => {
    owner.commit(options, value);
  });
  return { ...owner, value };
}

/** Functional updates and multi-owner changes share the scalar request path. */
export function useControllableValue<Value>(options: ValueOptions<Value>) {
  const owner = useValueOwner(options);
  return {
    value: owner.value,
    current: owner.current,
    reset: owner.reset,
    restore(next: Value, details: ChangeDetails | null) {
      owner.accept(next);
      if (details) owner.notify(next, details);
    },
    propose(update: (current: Value) => Value): Proposal {
      const token = owner.begin(update(owner.current()));
      return {
        isCurrent: () => owner.owns(token),
        notify(details) {
          if (token.changed) owner.notify(token.value, details);
        },
        settle: (accepted, details) => owner.settle(token, accepted, details),
      };
    },
    request: (update: (current: Value) => Value, details: ChangeDetails) =>
      owner.change(update(owner.current()), details),
  };
}
