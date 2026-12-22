import { useBeforeLayout, useMemo } from "@bgub/fig";
import { toggledOpen } from "./anchored-popup.ts";
import { type OpenStateOptions, useOpenState } from "./open-state.ts";

/**
 * Native popovers can dismiss during another widget's commit. Keep that
 * observation separate from rendered visibility and imperative intent, so a
 * stale layout effect cannot reopen a dismissed peer or reveal suspended UI.
 */
export function usePopupState(
  options: OpenStateOptions,
  reconcile: () => void,
) {
  const state = useOpenState(options, reconcile);
  const tracker = useMemo<{
    sources: WeakSet<EventTarget>;
    committed: boolean;
    native?: boolean;
    intent?: boolean;
  }>(() => ({ sources: new WeakSet(), committed: state.open }), []);
  useBeforeLayout(() => {
    tracker.committed = state.open;
    if (state.open === state.requested() || tracker.native === state.open) {
      tracker.native = undefined;
      tracker.intent = undefined;
    }
  });
  const getOpen = () => tracker.native ?? state.open;
  const isOpen = () => tracker.intent ?? tracker.native ?? state.open;
  function requestOpen(next: boolean, event: Event | null, trigger?: Element) {
    const accepted = state.requestOpen(
      next,
      event,
      trigger,
      tracker.intent ?? tracker.native,
    );
    if (accepted && tracker.native !== undefined) tracker.intent = next;
    return accepted;
  }
  function nativeToggle(event: Event) {
    if (event.defaultPrevented) return;
    // beforetoggle is synchronous; toggle is a queued notification that can
    // arrive after a newer request. Once a host reports beforetoggle, its
    // later toggle notifications must not become fresh requests.
    const host = event.currentTarget!;
    if (event.type === "beforetoggle") tracker.sources.add(host);
    else if (tracker.sources.has(host)) return;
    const next = toggledOpen(event);
    if (next == null) return;
    // Before/after notifications describe one transition, not two requests.
    if (
      next !== (tracker.intent ?? tracker.native ?? state.requested()) &&
      !requestOpen(next, event)
    ) {
      event.preventDefault();
      return;
    }
    tracker.native = next === tracker.committed ? undefined : next;
    tracker.intent = undefined;
  }
  return {
    ...state,
    requestOpen,
    setOpen: (next: boolean) => requestOpen(next, null),
    nativeToggle,
    getOpen,
    isOpen,
  };
}
