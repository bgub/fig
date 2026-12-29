/**
 * Host-agnostic View Transition coordination for Fig renderers.
 *
 * @module
 */
import type {
  Props,
  ViewTransitionClass,
  ViewTransitionEvent,
  ViewTransitionPhase,
  ViewTransitionProps,
  ViewTransitionSurface as PublicViewTransitionSurface,
} from "@bgub/fig";
import { abort } from "@bgub/fig/internal";
import type {
  ReconcilerCommitResult,
  ReconcilerCommitCoordinator,
} from "./commit-coordinator.ts";
import {
  ActivityTag,
  HostTag,
  PortalTag,
  ViewTransitionTag,
} from "./fiber-tags.ts";
import { walkFiberForest, walkFiberSubtree } from "./fiber-traversal.ts";
import {
  DeletionFlag,
  HoistedStaticFlag,
  HostUpdateMask,
  HydrationFlag,
  MutationMask,
  PlacementFlag,
  ViewTransitionStaticFlag,
  WorkFiberFlag,
} from "./fiber-work.ts";
import { NoLanes, ViewTransitionEligibleLanes } from "./lanes.ts";
import type {
  ViewTransitionPlannerFiber as PlannerFiber,
  ViewTransitionPlannerRoot as PlannerRoot,
  ViewTransitionPlannerState as ViewTransitionState,
} from "./view-transition-planner-types.ts";
import { getRootTransitionOptions } from "./transition-options.ts";
declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

/** Describes view transition commit result. */
export type ViewTransitionCommitResult = ReconcilerCommitResult;

/** Describes view transition surface measurement. */
export interface ViewTransitionSurfaceMeasurement {
  // Width/height changes of statically positioned surfaces relayout their
  // parent; absolutely positioned ones do not.
  absolutelyPositioned: boolean;
  height: number;
  inViewport: boolean;
  /** Whether the surface is more than a screen away from the viewport. */
  far?: boolean;
  width: number;
  x: number;
  y: number;
}

/** Describes view transition mutation result. */
export interface ViewTransitionMutationResult {
  canceledNames: string[];
  cancelRootSnapshot: boolean;
  // No candidate was published, or nothing moved. Release the whole capture,
  // not just its snapshots, so later work does not wait for an animation that
  // shows nothing.
  cancelTransition?: boolean;
}

/** Describes view transition commit options. */
export interface ViewTransitionCommitOptions {
  readonly interrupt: boolean;
  readonly types: readonly string[];
}

/** Describes view transition surface snapshots. */
export interface ViewTransitionSurfaceSnapshots {
  readonly old: boolean;
  readonly new: boolean;
}

/** Describes view transition host configuration. */
export interface ViewTransitionHostConfig<Container, Instance> {
  commit(
    this: void,
    container: Container,
    options: ViewTransitionCommitOptions,
    prepareSnapshot: () => void,
    mutate: () => ViewTransitionMutationResult,
    ready: (active: boolean) => void,
    finished: () => void,
  ): ViewTransitionCommitResult;
  apply(
    this: void,
    instance: Instance,
    name: string,
    className: string | null,
  ): void;
  restore(this: void, instance: Instance, props: Props): void;
  measure?(
    this: void,
    instance: Instance,
  ): ViewTransitionSurfaceMeasurement | null;
  createSurface?(
    this: void,
    instance: Instance,
    name: string,
    snapshots: ViewTransitionSurfaceSnapshots,
    signal: AbortSignal,
  ): PublicViewTransitionSurface;
  suspend?(
    this: void,
    container: Container,
    options: ViewTransitionCommitOptions,
    onFinished: () => void,
  ): boolean;
}

interface ViewTransitionSurface<Instance> {
  boundary: PlannerFiber;
  className: string | null;
  fiber: PlannerFiber;
  instance: Instance;
  measurement: ViewTransitionSurfaceMeasurement | null;
  mustAnimate: boolean;
  name: string;
  // The surface that shares this name on the other side of the commit.
  peer: ViewTransitionSurface<Instance> | null;
  phase: ViewTransitionPhase;
  skipped: boolean;
}

interface ViewTransitionPlan<Instance> {
  newSurfaces: ViewTransitionSurface<Instance>[];
  oldSurfaces: ViewTransitionSurface<Instance>[];
  options: ViewTransitionCommitOptions;
  rootAffected: boolean;
}

const ChangeMask = MutationMask | DeletionFlag;

/** Creates view transition commit coordinator. */
export function createViewTransitionCommitCoordinator<Container, Instance>(
  host: ViewTransitionHostConfig<Container, Instance>,
): ReconcilerCommitCoordinator<Container, Instance> {
  let autoNameCounter = 0;

  function isEligible(root: PlannerRoot<Container>): boolean {
    return (
      !root.clearContainerBeforeCommit &&
      root.renderLanes !== NoLanes &&
      (root.renderLanes & ~ViewTransitionEligibleLanes) === NoLanes
    );
  }

  function preparePlan(
    root: PlannerRoot<Container>,
    finishedWork: PlannerFiber,
  ): ViewTransitionPlan<Instance> | null {
    if (!isEligible(root)) return null;
    const hasDeletions =
      ((finishedWork.flags | finishedWork.subtreeFlags) & DeletionFlag) !== 0;
    if (
      (finishedWork.subtreeFlags & ViewTransitionStaticFlag) === 0 &&
      !hasDeletions
    ) {
      return null;
    }

    const oldSurfaces: ViewTransitionSurface<Instance>[] = [];
    const newSurfaces: ViewTransitionSurface<Instance>[] = [];
    // Deleted boundaries: the outermost ones exit, and any with an explicit
    // name can instead pair with an appearing boundary.
    const exits = new Set<PlannerFiber>();
    const exitsByName = new Map<string, PlannerFiber>();
    const changedBoundaries = new Set<PlannerFiber>();
    let rootAffected = false;

    for (const entry of root.attempt.commitIndex) {
      if (entry.deletions !== null && !wasHidden(entry)) {
        for (const deletion of entry.deletions) collectExits(deletion, true);
      }
      // Host updates never enter subtreeFlags, so attribute each one to its
      // nearest boundary here.
      if ((entry.flags & HostUpdateMask) === 0) continue;
      let sawPortal = false;
      let parent = entry.return;
      while (parent !== null && parent.tag !== ViewTransitionTag) {
        if (parent.tag === PortalTag) sawPortal = true;
        parent = parent.return;
      }
      if (parent === null) rootAffected = true;
      else if (!sawPortal) changedBoundaries.add(parent);
    }
    if (__DEV__) assertDeletionIndexParity(root, finishedWork);

    collectFinished(finishedWork.child, false, false, false, false);
    for (const boundary of exits) {
      collectSurfaces(boundary, "exit", oldSurfaces, true);
    }
    if (__DEV__ && !rootAffected && devFlagRootAffected(finishedWork)) {
      throw new Error(
        "Fig internal parity error: commit-queue attribution missed a " +
          "mutation outside view-transition boundaries (rootAffected).",
      );
    }

    if (oldSurfaces.length === 0 && newSurfaces.length === 0) return null;

    const plan: ViewTransitionPlan<Instance> = {
      newSurfaces,
      oldSurfaces,
      options: getRootTransitionOptions(root, root.renderLanes),
      rootAffected,
    };
    if (__DEV__) warnOnDuplicateViewTransitionNames(plan);
    return plan;

    function collectExits(cursor: PlannerFiber, outermost: boolean): void {
      if (cursor.tag === PortalTag || isHiddenBoundary(cursor)) return;
      if (cursor.tag === ViewTransitionTag) {
        const name = explicitViewTransitionName(cursor);
        if (name !== null) exitsByName.set(name, cursor);
        if (outermost) exits.add(cursor);
        outermost = false;
      }
      if ((cursor.subtreeFlags & ViewTransitionStaticFlag) === 0) return;
      for (let child = cursor.child; child !== null; child = child.sibling) {
        collectExits(child, outermost);
      }
    }

    // Below a node that mounts, nothing was on screen. A child there can still
    // have an alternate: the one an earlier attempt left when it suspended.
    function collectFinished(
      node: PlannerFiber | null,
      mounting: boolean,
      placed: boolean,
      insideBoundary: boolean,
      layoutChanged: boolean,
    ): void {
      for (
        let cursor = node;
        !layoutChanged && cursor !== null;
        cursor = cursor.sibling
      ) {
        // A portal's content is elsewhere, so it cannot push its siblings.
        layoutChanged =
          !mounting &&
          (cursor.flags & PlacementFlag) !== 0 &&
          cursor.tag !== PortalTag;
      }

      for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
        const isBoundary = cursor.tag === ViewTransitionTag;
        let changes = cursor.flags & ChangeMask;
        if (
          !isBoundary &&
          (cursor.subtreeFlags & ViewTransitionStaticFlag) === 0
        ) {
          changes |= cursor.subtreeFlags & ChangeMask;
          if (changes !== 0 && !insideBoundary) rootAffected = true;
          continue;
        }
        if (isStablyHiddenBoundary(cursor)) continue;

        const cursorPlaced = placed || (cursor.flags & PlacementFlag) !== 0;
        const hydrating =
          ((cursor.flags | cursor.subtreeFlags) & HydrationFlag) !== 0;
        // Content this render skipped has no counterpart either, but only a new
        // node is also placed itself, or hydrates.
        const current = committedFiber(cursor);
        const mounts =
          mounting ||
          (current === null &&
            (hydrating || (cursor.flags & PlacementFlag) !== 0));
        if (!isBoundary) {
          if (cursor.tag === PortalTag) continue;
          if (changes !== 0 && !insideBoundary) rootAffected = true;
          collectFinished(
            cursor.child,
            mounts || (current !== null && revealsNewPrimary(cursor, current)),
            cursorPlaced,
            insideBoundary,
            layoutChanged || changes !== 0,
          );
          continue;
        }

        if (cursorPlaced) {
          const paired = pairWithExit(cursor);
          if (!paired && !mounts) {
            collectUpdate(cursor, false);
          } else {
            if (!insideBoundary) rootAffected = true;
            if (!paired) collectSurfaces(cursor, "enter", newSurfaces, true);
          }
          if (exitsByName.size > 0) {
            walkFiberForest(cursor.child, (nested) => {
              if (
                exitsByName.size === 0 ||
                nested.tag === PortalTag ||
                isStablyHiddenBoundary(nested)
              ) {
                return false;
              }
              if (nested.tag === ViewTransitionTag) pairWithExit(nested);
              return (nested.subtreeFlags & ViewTransitionStaticFlag) !== 0;
            });
          }
          continue;
        }

        if (hydrating) continue;
        const contentChanged =
          changes !== 0 ||
          changedBoundaries.has(cursor) ||
          subtreeChangedOutsideNested(cursor.child);
        if (
          __DEV__ &&
          contentChanged !== devViewTransitionChangedOutsideNested(cursor)
        ) {
          throw new Error(
            "Fig internal parity error: commit-queue attribution " +
              `classified a view-transition boundary as ${contentChanged ? "changed" : "unchanged"} ` +
              "where own-fiber flags disagree.",
          );
        }
        const moved = contentChanged || layoutChanged;
        if (moved) collectUpdate(cursor, contentChanged);
        collectFinished(cursor.child, mounting, false, true, moved);
      }
    }

    function pairWithExit(boundary: PlannerFiber): boolean {
      const name = explicitViewTransitionName(boundary);
      const exit = name === null ? undefined : exitsByName.get(name);
      if (exit === undefined) return false;
      exitsByName.delete(name!);
      exits.delete(exit);
      collectSurfaces(exit, "share", oldSurfaces, true);
      collectSurfaces(boundary, "share", newSurfaces, true);
      return true;
    }

    function collectUpdate(boundary: PlannerFiber, mustAnimate: boolean): void {
      collectSurfaces(
        committedFiber(boundary) ?? boundary,
        "update",
        oldSurfaces,
        mustAnimate,
      );
      collectSurfaces(boundary, "update", newSurfaces, mustAnimate);
    }
  }

  function warnOnDuplicateViewTransitionNames(
    plan: ViewTransitionPlan<Instance>,
  ): void {
    for (const surfaces of [plan.oldSurfaces, plan.newSurfaces]) {
      const owners = new Map<string, PlannerFiber>();
      for (const surface of surfaces) {
        const owner = owners.get(surface.name);
        if (owner !== undefined && owner !== surface.boundary) {
          console.error(
            `Multiple <ViewTransition> boundaries resolved to the name ` +
              `"${surface.name}" in one commit. The browser skips the ` +
              "entire transition when a view-transition-name is duplicated; " +
              "give each simultaneously mounted boundary a distinct name.",
          );
        }
        owners.set(surface.name, surface.boundary);
      }
    }
  }

  function assertDeletionIndexParity(
    root: PlannerRoot<Container>,
    node: PlannerFiber,
  ): void {
    let collected = 0;
    for (const cursor of root.attempt.commitIndex) {
      if (cursor.deletions !== null) collected += 1;
    }
    let expected = 0;
    walkFiberSubtree(node, (cursor) => {
      if (cursor.deletions !== null) expected += 1;
      return (cursor.subtreeFlags & DeletionFlag) !== 0;
    });
    if (collected !== expected) {
      throw new Error(
        "Fig internal parity error: the commit index collected deleted " +
          `view transitions from ${collected} fiber(s) where the tree ` +
          `walk found ${expected}.`,
      );
    }
  }

  // Whether the old snapshot did not show this fiber's children: an Activity
  // around them was hidden, even if this commit reveals it, or a node around
  // them mounts now, and any counterparts are what a suspended attempt left.
  function wasHidden(node: PlannerFiber | null): boolean {
    while (node !== null) {
      const current = committedFiber(node);
      if (current === null || isHiddenBoundary(current)) return true;
      node = node.return;
    }
    return false;
  }

  function devFlagRootAffected(node: PlannerFiber): boolean {
    let affected = false;
    walkFiberSubtree(node, (cursor) => {
      if (cursor === node) return true;
      const containsViewTransition =
        cursor.tag === ViewTransitionTag ||
        (cursor.subtreeFlags & ViewTransitionStaticFlag) !== 0;
      if (!containsViewTransition) {
        if (devSubtreeHasMutations(cursor)) affected = true;
        return false;
      }
      if (isStablyHiddenBoundary(cursor)) return false;
      if (cursor.tag === ViewTransitionTag) return false;
      if (cursor.tag === PortalTag) return false;
      if ((cursor.flags & ChangeMask) !== 0) affected = true;
      return true;
    });
    return affected;
  }

  function devSubtreeHasMutations(node: PlannerFiber): boolean {
    let found = false;
    walkFiberSubtree(node, (cursor) => {
      if ((cursor.flags & ChangeMask) !== 0) found = true;
      return !found;
    });
    return found;
  }

  function isHiddenBoundary(node: PlannerFiber): boolean {
    return node.tag === ActivityTag && node.props.mode === "hidden";
  }

  // Only temporary fibers have a committed counterpart. A permanent fiber's
  // alternate can be left over from an abandoned render.
  function committedFiber(node: PlannerFiber): PlannerFiber | null {
    return (node.flags & WorkFiberFlag) !== 0 ? node.alternate : null;
  }

  // Outside hydration, the one new fiber that is not placed itself: what
  // Suspense wraps around content that it shows for the first time.
  function revealsNewPrimary(
    node: PlannerFiber,
    current: PlannerFiber,
  ): boolean {
    const child = node.child;
    return (
      child !== null &&
      child.tag === ActivityTag &&
      child.type === null &&
      child !== current.child &&
      committedFiber(child) === null
    );
  }

  function isStablyHiddenBoundary(node: PlannerFiber): boolean {
    return isHiddenBoundary(node) && wasHidden(node);
  }

  function devViewTransitionChangedOutsideNested(
    boundary: PlannerFiber,
  ): boolean {
    if ((boundary.flags & ChangeMask) !== 0) return true;
    let changed = false;
    walkFiberForest(boundary.child, (cursor) => {
      if (changed || cursor.tag === PortalTag) return false;
      if (cursor.tag === ViewTransitionTag) return false;
      if ((cursor.flags & ChangeMask) !== 0) changed = true;
      return !changed;
    });
    return changed;
  }

  function subtreeChangedOutsideNested(node: PlannerFiber | null): boolean {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if (cursor.tag === PortalTag || cursor.tag === ViewTransitionTag)
        continue;
      if ((cursor.flags & ChangeMask) !== 0) return true;
      if ((cursor.subtreeFlags & ChangeMask) === 0) continue;
      if (subtreeChangedOutsideNested(cursor.child)) return true;
    }
    return false;
  }

  function collectSurfaces(
    boundary: PlannerFiber,
    phase: ViewTransitionPhase,
    surfaces: ViewTransitionSurface<Instance>[],
    mustAnimate: boolean,
  ): void {
    const className = viewTransitionClass(boundary.props, phase);
    if (className === "none") return;

    const name = viewTransitionName(boundary);
    let index = 0;

    walkFiberForest(boundary.child, (cursor) => {
      if (cursor.tag === PortalTag || cursor.tag === ViewTransitionTag) {
        return false;
      }
      if (cursor.tag !== HostTag) return true;
      if ((cursor.flags & HoistedStaticFlag) === 0) {
        surfaces.push({
          boundary,
          className,
          instance: cursor.stateNode as Instance,
          measurement: null,
          mustAnimate,
          name: index === 0 ? name : `${name}_${index}`,
          peer: null,
          phase,
          fiber: cursor,
          skipped: false,
        });
        index += 1;
      }
      return false;
    });
  }

  function viewTransitionName(node: PlannerFiber): string {
    const name = explicitViewTransitionName(node);
    if (name !== null) return name;

    const state = node.stateNode as ViewTransitionState;
    state.autoName ??= `fig-vt-${autoNameCounter++}`;
    return state.autoName;
  }

  function explicitViewTransitionName(node: PlannerFiber): string | null {
    const name = (node.props as ViewTransitionProps).name;
    return name === undefined || name === "auto" ? null : name;
  }

  function viewTransitionClass(
    props: Props,
    phase: ViewTransitionPhase,
  ): ViewTransitionClass | null {
    const viewTransitionProps = props as ViewTransitionProps;
    const phaseClass = viewTransitionProps[phase];
    const className =
      phaseClass === undefined ? viewTransitionProps.default : phaseClass;

    return className === undefined || className === "auto" ? null : className;
  }

  function isExit(surface: ViewTransitionSurface<Instance>): boolean {
    return surface.phase === "exit";
  }

  // Measuring before writing any name keeps this to one layout per side:
  // interleaving the two would restyle the document for every surface.
  function measureSurfaces(surfaces: ViewTransitionSurface<Instance>[]): void {
    for (const surface of surfaces) {
      surface.measurement = host.measure?.(surface.instance) ?? null;
    }
  }

  function applyOldViewTransitionSurfaces(
    plan: ViewTransitionPlan<Instance>,
  ): void {
    measureSurfaces(plan.oldSurfaces);
    for (const surface of plan.oldSurfaces) {
      const { measurement } = surface;
      if (
        measurement !== null &&
        (isExit(surface)
          ? !measurement.inViewport
          : !surface.mustAnimate && measurement.far === true)
      ) {
        surface.skipped = true;
        continue;
      }
      host.apply(surface.instance, surface.name, surface.className);
    }
  }

  function resolveViewTransitionPlan(
    plan: ViewTransitionPlan<Instance>,
  ): ViewTransitionMutationResult {
    const result: ViewTransitionMutationResult = {
      canceledNames: [],
      cancelRootSnapshot: false,
    };
    measureSurfaces(plan.newSurfaces);

    const oldByName = new Map<string, ViewTransitionSurface<Instance>>();
    for (const surface of plan.oldSurfaces) {
      // A far candidate has no old snapshot, but its measurement still counts.
      if (!surface.skipped || !isExit(surface))
        oldByName.set(surface.name, surface);
    }

    let rootAffected = plan.rootAffected;

    for (const surface of plan.newSurfaces) {
      const oldSurface = oldByName.get(surface.name);
      if (oldSurface !== undefined && !oldSurface.skipped) {
        surface.peer = oldSurface;
        oldSurface.peer = surface;
      }
      const { measurement } = surface;

      if (surface.phase === "enter") {
        if (measurement !== null && !measurement.inViewport) {
          surface.skipped = true;
          continue;
        }
        host.apply(surface.instance, surface.name, surface.className);
        continue;
      }

      if (surface.phase === "update") {
        const before = oldSurface?.measurement ?? null;
        if (before !== null && measurement !== null) {
          const moved =
            before.x !== measurement.x ||
            before.y !== measurement.y ||
            before.width !== measurement.width ||
            before.height !== measurement.height;
          // Content that hid measures as an empty box at the origin.
          const offscreen =
            !before.inViewport &&
            (!measurement.inViewport ||
              (measurement.width === 0 && measurement.height === 0));

          if (offscreen || (!surface.mustAnimate && !moved)) {
            surface.skipped = true;
            if (oldSurface!.skipped) continue;
            // This runs after the mutation, so the host has committed.
            host.restore(surface.instance, surface.fiber.committedProps!);
            oldSurface!.skipped = true;
            result.canceledNames.push(surface.name);
            continue;
          }
          if (
            (before.width !== measurement.width ||
              before.height !== measurement.height) &&
            !measurement.absolutelyPositioned
          ) {
            rootAffected = true;
          }
        }
      }

      host.apply(surface.instance, surface.name, surface.className);
    }

    for (const surface of oldByName.values()) {
      if (
        surface.phase === "update" &&
        !surface.skipped &&
        surface.peer === null
      ) {
        rootAffected = true;
      }
    }

    result.cancelRootSnapshot = plan.options.interrupt || !rootAffected;
    // The transition only ran to find out whether these moved.
    const unmoved = (surface: ViewTransitionSurface<Instance>) =>
      surface.skipped && surface.phase === "update" && !surface.mustAnimate;
    if (plan.newSurfaces.every(unmoved) && plan.oldSurfaces.every(unmoved)) {
      result.cancelTransition = true;
    }
    return result;
  }

  // The author's styles are whatever the last commit published. A host that
  // never committed (a stale capture's new side) has none, and may share a
  // persistent instance with a surface that did.
  function restoreViewTransitionSurfaces(
    plan: ViewTransitionPlan<Instance>,
  ): void {
    const propsByInstance = new Map<Instance, Props>();
    for (const surfaces of [plan.oldSurfaces, plan.newSurfaces]) {
      for (const { fiber, instance } of surfaces) {
        if (fiber.committedProps !== null) {
          propsByInstance.set(instance, fiber.committedProps);
        }
      }
    }
    for (const [instance, props] of propsByInstance) {
      host.restore(instance, props);
    }
  }

  function dispatchViewTransitionCallbacks(
    plan: ViewTransitionPlan<Instance>,
    signal: AbortSignal,
  ): void {
    const groups = new Map<PlannerFiber, ViewTransitionSurface<Instance>[]>();
    // New surfaces own enter, update, and share callbacks. Exit has no new
    // side, so its committed boundary owns the callback instead.
    for (const surfaces of [plan.newSurfaces, plan.oldSurfaces]) {
      for (const surface of surfaces) {
        const { boundary, skipped } = surface;
        if (
          skipped ||
          (surfaces === plan.oldSurfaces && !isExit(surface)) ||
          (boundary.props as ViewTransitionProps).onTransition === undefined
        ) {
          continue;
        }
        const group = groups.get(boundary);
        if (group === undefined) groups.set(boundary, [surface]);
        else group.push(surface);
      }
    }

    for (const [boundary, group] of groups) {
      const surfaces = group.map((surface) => {
        const { instance, name, peer } = surface;
        const paired = peer !== null && !peer.skipped;
        const snapshots: ViewTransitionSurfaceSnapshots = {
          old: paired || isExit(surface),
          new: paired || !isExit(surface),
        };
        return (
          host.createSurface?.(instance, name, snapshots, signal) ?? { name }
        );
      });
      const event: ViewTransitionEvent = {
        phase: group[0].phase,
        surfaces,
        types: plan.options.types,
      };
      (boundary.props as ViewTransitionProps).onTransition!(event, signal);
    }
  }

  return {
    name: "view-transitions",
    viewTransitions: true,
    suspend(rootIdentity, onReady) {
      const root = rootIdentity as PlannerRoot<Container>;
      if (!isEligible(root) || host.suspend === undefined) return false;
      const options = getRootTransitionOptions(root, root.renderLanes);
      return host.suspend(root.container, options, onReady);
    },
    commit(context) {
      const root = context.root as PlannerRoot<Container>;
      const finishedWork = context.finishedWork as PlannerFiber;
      const plan = preparePlan(root, finishedWork);
      if (plan === null) return false;
      let mutation: "pending" | "committed" | "stale" | "failed" = "pending";
      let didRestore = false;
      const controller = new AbortController();

      return host.commit(
        context.container,
        plan.options,
        () => applyOldViewTransitionSurfaces(plan),
        () => {
          const result = context.runMutation(() =>
            resolveViewTransitionPlan(plan),
          );
          mutation = result.kind;
          if (result.kind === "committed") return result.value;
          return {
            cancelTransition: true,
            canceledNames: [],
            cancelRootSnapshot: true,
          };
        },
        (active) => {
          if (didRestore) return;
          didRestore = true;
          try {
            restoreViewTransitionSurfaces(plan);
          } finally {
            // The host also cleans up prepared names when its native commit
            // fails before mutation so the reconciler can fall back normally.
            if (mutation !== "pending") context.captureFinished();
          }
          if (
            active &&
            mutation === "committed" &&
            !controller.signal.aborted
          ) {
            dispatchViewTransitionCallbacks(plan, controller.signal);
          }
        },
        () => abort(controller),
      );
    },
  };
}
