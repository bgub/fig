import { type ChangeDetails, createChangeDetails } from "./changes.ts";
import { useValueOwner } from "./controllable-value.ts";

export type OpenChangeDetails = ChangeDetails;
export type OpenChangeHandler = (
  open: boolean,
  details: OpenChangeDetails,
  signal: AbortSignal,
) => void;
export interface OpenStateOptions {
  defaultOpen?: boolean;
  onOpenChange?: OpenChangeHandler;
  open?: boolean;
  requestReconcile: () => void;
}

/** Widget open intent; browser observation belongs to the popup adapter. */
export function useOpenState(options: OpenStateOptions) {
  const state = useValueOwner({
    value: options.open,
    defaultValue: options.defaultOpen === true,
    onChange: options.onOpenChange,
    reconcile: options.requestReconcile,
  });
  const requestOpen = (next: boolean, event: Event | null, trigger?: Element) =>
    state.change(next, createChangeDetails(event, trigger));
  return {
    open: state.value,
    requested: state.current,
    requestOpen,
    setOpen: (next: boolean) => requestOpen(next, null),
  };
}
