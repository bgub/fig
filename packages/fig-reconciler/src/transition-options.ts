import type { TransitionOptions } from "@bgub/fig/internal";
import {
  includesSomeLane,
  laneToIndex,
  transitionOptionsHooks,
  type Lane,
  type Lanes,
} from "./lanes.ts";

interface TransitionOptionsRecord {
  interrupt: boolean;
  // Open scopes on an active lane. Unused once recorded on a root.
  scopes: number;
  types: Set<string>;
}

export interface RootTransitionOptions {
  interrupt: boolean;
  types: string[];
}

const activeTransitions: Array<TransitionOptionsRecord | undefined> = [];
const rootTransitionOptions = new WeakMap<
  object,
  Map<Lane, TransitionOptionsRecord>
>();

function createRecord(): TransitionOptionsRecord {
  return { interrupt: false, scopes: 0, types: new Set() };
}

function mergeOptions(
  target: TransitionOptionsRecord,
  interrupt: boolean,
  types: Iterable<string> = [],
): void {
  if (interrupt) target.interrupt = true;
  for (const type of types) target.types.add(type);
}

export function getCurrentTransitionTypes(
  lane: Lane,
): ReadonlySet<string> | null {
  const transition = activeTransitions[laneToIndex(lane)];
  return transition === undefined || transition.types.size === 0
    ? null
    : transition.types;
}

export function interruptsCurrentViewTransition(lane: Lane): boolean {
  return activeTransitions[laneToIndex(lane)]?.interrupt === true;
}

export function getRootTransitionOptions(
  root: object,
  renderLanes: Lanes,
): RootTransitionOptions {
  const merged = createRecord();
  for (const [lane, options] of rootTransitionOptions.get(root) ?? []) {
    if (includesSomeLane(renderLanes, lane)) {
      mergeOptions(merged, options.interrupt, options.types);
    }
  }
  return { interrupt: merged.interrupt, types: [...merged.types] };
}

function retainTransitionOptions(
  lane: Lane,
  options: TransitionOptions | undefined,
): (() => void) | undefined {
  const index = laneToIndex(lane);
  const interrupt = options?.viewTransition === "interrupt";
  if (
    activeTransitions[index] === undefined &&
    options?.types === undefined &&
    !interrupt
  ) {
    return undefined;
  }
  const transition = (activeTransitions[index] ??= createRecord());
  transition.scopes += 1;
  mergeOptions(transition, interrupt, options?.types);

  return () => {
    transition.scopes -= 1;
    if (transition.scopes === 0) activeTransitions[index] = undefined;
  };
}

function recordRootTransitionOptions(root: object, lane: Lane): void {
  const active = activeTransitions[laneToIndex(lane)];
  if (active === undefined || (active.types.size === 0 && !active.interrupt)) {
    return;
  }

  let optionsByLane = rootTransitionOptions.get(root);
  if (optionsByLane === undefined) {
    optionsByLane = new Map();
    rootTransitionOptions.set(root, optionsByLane);
  }
  let pending = optionsByLane.get(lane);
  if (pending === undefined) {
    pending = createRecord();
    optionsByLane.set(lane, pending);
  }
  mergeOptions(pending, active.interrupt, active.types);
}

function completeRootTransitionOptions(
  root: object,
  remainingLanes: Lanes,
): void {
  const optionsByLane = rootTransitionOptions.get(root);
  if (optionsByLane === undefined) return;

  for (const lane of optionsByLane.keys()) {
    if (!includesSomeLane(remainingLanes, lane)) optionsByLane.delete(lane);
  }
  if (optionsByLane.size === 0) rootTransitionOptions.delete(root);
}

transitionOptionsHooks.retain = retainTransitionOptions;
transitionOptionsHooks.record = recordRootTransitionOptions;
transitionOptionsHooks.complete = completeRootTransitionOptions;
