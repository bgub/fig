/**
 * Host-agnostic fiber reconciliation APIs for building Fig renderers.
 *
 * @module
 */
import {
  type ActionStateAction,
  type ActionStateRunner,
  type AwaitedFigNode,
  type DataResource,
  type DependencyList,
  type EffectCallback,
  type ElementType,
  type ErrorBoundaryProps,
  type ErrorInfo,
  type ExternalStoreSubscribe,
  type FigAssetResourceList,
  type FigContext,
  type FigDataHydrationEntry,
  type FigDataStoreController,
  type FigDataStoreHandle,
  type FigNode,
  type FigPortal,
  isValidElement,
  type Key,
  type Props,
  type StartTransition,
  type StateSetter,
  type TransitionOptions,
  type TransitionCallback,
  type ViewTransitionProps,
} from "@bgub/fig";
import {
  abort,
  attachThenableRetry,
  type ChildSlot,
  collectChildren,
  attachDataStore,
  dataResourceKeysForError,
  elementDelivery,
  type FigDataStore,
  type FigDataReads,
  isPortal,
  isThenable,
  type StableEventCallerArgs,
  type NormalizedChild,
  type RenderDispatcher,
  readThenable,
  setCurrentDataStore,
  setCurrentDispatcher,
  setTransitionHandler,
  trackThenable,
  type Thenable,
} from "@bgub/fig/internal";
import {
  createRenderAttempt,
  record,
  recordQueuedHook,
  checkpoint as renderCheckpoint,
  dataReads,
  observeStore,
  readKeys,
  rollback,
  type RenderAttempt,
  type RenderCheckpoint,
} from "./render-attempt.ts";
import { emitDevtoolsCommit } from "./devtools-snapshot.ts";
import { devtoolsTypeName } from "./devtools-internal.ts";
import type {
  ReconcilerCommitResult,
  ReconcilerCommitContext,
  ReconcilerCommitCoordinator,
  ReconcilerWorkPriority,
} from "./commit-coordinator.ts";
import type {
  ViewTransitionPlannerFiber,
  ViewTransitionPlannerRoot,
  ViewTransitionPlannerState,
} from "./view-transition-planner-types.ts";
import {
  ActivityTag,
  AssetsTag,
  ContextProviderTag,
  ErrorBoundaryTag,
  FragmentTag,
  FunctionTag,
  HostTag,
  PortalTag,
  RootTag,
  SuspenseTag,
  tagFor,
  type Tag,
  TextTag,
  ThenableTag,
  ViewTransitionTag,
} from "./fiber-tags.ts";
import {
  walkFiberForest,
  walkFiberForestPostOrder,
  walkFiberSubtree,
  walkFiberSubtreePostOrder,
} from "./fiber-traversal.ts";
import {
  AssetFlag,
  AdoptedFlag,
  AssembledFlag,
  AttachFlag,
  BeforeLayoutEffectFlag,
  BeforePaintEffectFlag,
  childSubtreeFlags,
  clearTransientFlags,
  ContextPropagationFlag,
  DataDependencyFlag,
  DehydratedStaticFlag,
  DeletionFlag,
  EffectFlag,
  HoistedStaticFlag,
  type Flag,
  HostUpdateMask,
  HydrationFlag,
  LiveHookStaticFlag,
  MutationMask,
  NoFlags,
  PlacementFlag,
  PortalStaticFlag,
  OutOfBandStaticFlag,
  PartialChildrenFlag,
  ReactiveEffectFlag,
  SingletonStaticFlag,
  StaticFlagsMask,
  ExternalStoreFlag,
  TextContentFlag,
  UpdateFlag,
  ViewTransitionStaticFlag,
  VisibilityFlag,
  WorkFiberFlag,
} from "./fiber-work.ts";
import {
  ActionStateHook,
  BeforeLayoutEffect,
  BeforePaintEffect,
  DeferredValueHook,
  type EffectPhase,
  ExternalStoreHook,
  hookKindNames,
  type HookKind,
  IdHook,
  isEffectHook,
  MemoHook,
  OptimisticHook,
  ReactiveEffect,
  StableEventHook,
  StateHook,
  TransitionHook,
} from "./hook-kinds.ts";
import {
  acknowledgeQueue,
  releaseQueueLanes,
  type HiddenUpdate,
  type HookQueue,
  type HookUpdate,
  type StateUpdate,
} from "./hook-queue.ts";
import {
  hasUnsafeHTML,
  hostChildren,
  hostTextContent,
} from "./host-content.ts";
import {
  type ActiveTransitionScope,
  claimNextRetryLane,
  claimNextTransitionLane,
  createLaneMap,
  createTransitionScope,
  currentTransitionScope,
  DefaultHydrationLane,
  DefaultLane,
  DeferredLane,
  entangleDeferredLane,
  getEntangledLanes,
  getHighestPriorityLane,
  getLaneSchedulerPriority,
  getNextLanes,
  IdleLane,
  InputContinuousLane,
  includesOnlyTransitions,
  includesSomeLane,
  isSyncLane,
  type Lane,
  type LaneRoot,
  type Lanes,
  markRootEntangled,
  markRootFinished,
  markRootPinged,
  markRootSuspended,
  markRootUpdated,
  markStarvedLanesAsExpired,
  NoLane,
  NoLanes,
  NoTimestamp,
  OffscreenLane,
  RetryLanes,
  requestUpdateLane,
  runWithPriority,
  runWithTransition,
  runWithTransitionLane,
  transitionOptionsHooks,
  SelectiveHydrationLane,
  SyncLane,
  TransitionLanes,
  ViewTransitionEligibleLanes,
} from "./lanes.ts";
import {
  hasRefreshHandler,
  matchesComponentFamily,
  recordRefreshUpdate,
  refreshFamilyFor,
  resolveLatestType,
} from "./refresh-internal.ts";
import type { RefreshUpdate } from "./refresh.ts";
export type { RefreshUpdate } from "./refresh.ts";
import { createRootDataStore } from "./root-data-store.ts";
import {
  NormalPriority,
  now,
  requestPaint,
  type ScheduledTask,
  scheduleCallback,
  shouldYieldToHost,
} from "./scheduler.ts";

// Only forced work may interrupt a pending capture; sync work cannot yield.
type WorkMode = "concurrent" | "sync" | "forced";

/** Describes event priority. */
export type EventPriority = "default" | "continuous" | "discrete";

/** Runs with event priority. */
export function runWithEventPriority<T>(
  priority: EventPriority,
  callback: () => T,
): T {
  return runWithPriority(eventPriorityLane(priority), callback);
}

function eventPriorityLane(priority: EventPriority): Lane {
  switch (priority) {
    case "discrete":
      return SyncLane;
    case "continuous":
      return InputContinuousLane;
    case "default":
      return DefaultLane;
  }
}

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

setTransitionHandler(runWithTransition);

type Component = (props: Props & { children?: FigNode }) => FigNode;
/** Describes host node. */
type HostNode<Instance, TextInstance> = Instance | TextInstance;
/** Describes parent. */
type Parent<Container, Instance> = Container | Instance;
type FiberType = ElementType | FigContext<unknown> | null;

/** Describes dehydrated suspense error. */
export interface DehydratedSuspenseError {
  digest?: string;
  message?: string;
}

/** Describes dehydrated suspense boundary. */
export interface DehydratedSuspenseBoundary<
  Instance = unknown,
  TextInstance = unknown,
> {
  error?: DehydratedSuspenseError | null;
  id: string | null;
  start: HostNode<Instance, TextInstance>;
  end: HostNode<Instance, TextInstance>;
  status: "browser-rendered" | "client-rendered" | "completed" | "pending";
  forceClientRender: boolean;
}

/** The asset resource owner brand. */
declare const AssetResourceOwnerBrand: unique symbol;

/** Stable opaque identity for one fiber's asset-resource ownership. */
export interface AssetResourceOwner {
  readonly [AssetResourceOwnerBrand]: true;
}

/** Activate host callbacks after the committed tree and hydration state are published. */
export type HostCommitActivation<Instance> = (
  run: (
    instance: Instance,
    callback: () => void,
    assetOwner?: AssetResourceOwner,
  ) => void,
) => void;

/** Describes host configuration. */
export interface HostConfig<Container, Instance, TextInstance> {
  createInstance(
    type: string,
    props: Props,
    parent: Parent<Container, Instance>,
  ): Instance;
  createTextInstance(text: string): TextInstance;
  validateInstanceNesting?(
    type: string,
    props: Props,
    ancestors: readonly string[],
  ): void;
  validateTextNesting?(text: string, ancestors: readonly string[]): void;
  containerType?(container: Parent<Container, Instance>): string | null;
  appendInitialChild?(
    parent: Instance,
    child: HostNode<Instance, TextInstance>,
  ): void;
  /** Returns true for an instance that attachNewTree should get. */
  finalizeInitialInstance?(
    instance: Instance,
    props: Props,
    type: string,
  ): boolean | void;
  setTextContent?(instance: Instance, text: string): void;
  getFirstHydratableChild?(
    parent: Parent<Container, Instance>,
    props?: Props,
  ): HostNode<Instance, TextInstance> | null;
  getNextHydratableSibling?(
    node: HostNode<Instance, TextInstance>,
  ): HostNode<Instance, TextInstance> | null;
  canHydrateInstance?(
    node: HostNode<Instance, TextInstance>,
    type: string,
    props: Props,
  ): boolean;
  canHydrateTextInstance?(
    node: HostNode<Instance, TextInstance>,
    text: string,
    suppressHydrationWarning?: boolean,
  ): boolean;
  // Raw-text hosts (HTML script/style) cannot contain text-separator comments,
  // so SSR writes one merged text node. Called with null when entering the
  // host to opt into merged verification, and with the combined text on exit.
  canHydrateRawText?(
    instance: Instance,
    text: string | null,
    suppressHydrationWarning?: boolean,
  ): boolean;
  // True when unmatched DOM siblings at the end of this hydrated host belong
  // to an out-of-band owner and must remain outside the reconciled tree.
  canRetainHydrationTail?(instance: Instance): boolean;
  // Resolve an out-of-band host instance using the real host parent. Returning
  // an instance fixes the fiber's placement as hoisted for its lifetime: it
  // does not consume a hydration cursor node and commit acquires/releases it
  // through the hooks below instead of insertBefore/removeChild. Returning
  // null leaves the fiber on the ordinary hydrate/create path.
  resolveHoistedInstance?(
    type: string,
    props: Props,
    parent: Parent<Container, Instance>,
  ): Instance | null;
  // Owns initial props, text, and acquisition. Generic host initialization
  // never touches a hoisted instance because it may already be shared.
  // Resolve using these latest props: retries can change asset identity
  // before first commit. May return a different instance, which the fiber adopts.
  commitHoistedInstance?(
    instance: Instance,
    props: Props,
    owner: AssetResourceOwner,
  ): Instance | void;
  removeHoistedInstance?(instance: Instance, owner: AssetResourceOwner): void;
  // Hoisted instances are shared by identity (key), so an update that
  // changes the identity must not mutate the shared instance in place; the
  // host releases the old identity and returns the instance to use, which
  // may differ from the current one.
  updateHoistedInstance?(
    instance: Instance,
    previousProps: Props,
    nextProps: Props,
    owner: AssetResourceOwner,
  ): Instance;
  // Resolve a persistent host singleton such as a Document's html, head, or
  // body. The three singleton hooks form one capability and must be supplied
  // together.
  resolveSingletonInstance?(
    type: string,
    parent: Parent<Container, Instance>,
  ): Instance | null;
  acquireSingletonInstance?(instance: Instance, props: Props): void;
  releaseSingletonInstance?(instance: Instance, props: Props): void;
  // Assets fibers are transparent to host placement. This commit-time diff is
  // their complete lifecycle: null means the owner did not exist on that side
  // of the commit. The host owns normalization, dedupe, and reference counts.
  commitAssetResources?(
    previous: FigAssetResourceList | null,
    next: FigAssetResourceList | null,
    owner: AssetResourceOwner,
  ): void;
  shouldCommitUpdate?(
    type: string,
    previousProps: Props,
    nextProps: Props,
  ): boolean;
  // Wrap the synchronous host mutation phase, before before-paint effects.
  // The host must invoke mutate exactly once and must not defer it.
  // An optional returned callback runs after publishing the committed tree and
  // retiring hydration state, before external subscriptions and before-paint effects.
  // Run callbacks through the supplied runner; shared assets also pass their declaring owner.
  commitMutation?(
    container: Container,
    mutate: () => void,
  ): void | HostCommitActivation<Instance>;
  clearContainer?(container: Container): void;
  insertBefore(
    parent: Parent<Container, Instance>,
    child: HostNode<Instance, TextInstance>,
    before: HostNode<Instance, TextInstance> | null,
    // Direct portal children may share a physical target across logical branches.
    portal?: { root: Container; logicalParent: Parent<Container, Instance> },
    // The first insertion of a new tree. attachNewTree follows when needed.
    isNew?: boolean,
  ): void;
  /**
   * Follows the first insertion of a tree that appendInitialChild built when at
   * least one instance in it returned true from finalizeInitialInstance.
   */
  attachNewTree?(tree: Instance, instances: Instance[]): void;
  removeChild(
    parent: Parent<Container, Instance>,
    child: HostNode<Instance, TextInstance>,
  ): void;
  commitUpdate(
    instance: Instance,
    previousProps: Props,
    nextProps: Props,
    type: string,
  ): void;
  commitHydratedInstance?(instance: Instance, nextProps: Props): void;
  // The node, if it is an Activity template that names this owner or none. If the
  // owner is null, any template matches.
  getActivityBoundary?(
    node: HostNode<Instance, TextInstance>,
    owner: string | null,
  ): Instance | null;
  getFirstActivityHydratable?(
    boundary: Instance,
  ): HostNode<Instance, TextInstance> | null;
  commitHydratedActivityBoundary?(boundary: Instance): void;
  hideInstance?(instance: Instance): void;
  unhideInstance?(instance: Instance, props: Props): void;
  hideTextInstance?(instance: TextInstance): void;
  unhideTextInstance?(instance: TextInstance, text: string): void;
  getSuspenseBoundary?(
    node: HostNode<Instance, TextInstance>,
  ): DehydratedSuspenseBoundary<Instance, TextInstance> | null;
  setDehydratedSuspenseVisibility?(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
    hidden: boolean,
  ): void;
  getEnclosingSuspenseBoundaryStart?(
    target: unknown,
  ): HostNode<Instance, TextInstance> | null;
  shouldRecoverSuspenseMismatchAtRoot?(
    container: Container,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): boolean;
  registerSuspenseBoundaryRetry?(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
    retry: () => void,
  ): void;
  commitHydratedSuspenseBoundary?(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): void;
  completeRootHydration?(container: Container): void;
  resumeRootHydration?(container: Container): void;
  removeDehydratedSuspenseBoundary?(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): void;
  /** Moves everything from the boundary's start through its end. */
  insertDehydratedSuspenseBoundary?(
    parent: Parent<Container, Instance>,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
    before: HostNode<Instance, TextInstance> | null,
  ): void;
  preparePortalContainer?(
    container: Parent<Container, Instance>,
    root: Container,
    logicalParent: Parent<Container, Instance>,
  ): void;
  removePortalContainer?(container: Parent<Container, Instance>): void;
  commitTextUpdate(text: TextInstance, value: string): void;
}

// Capability types describe coherent host method groups for renderers that
// implement them. Plain regroupings of HostConfig members do not earn aliases.
/** Describes host hydration configuration. */
export type HostHydrationConfig<Container, Instance, TextInstance> = Required<
  Pick<
    HostConfig<Container, Instance, TextInstance>,
    | "getFirstHydratableChild"
    | "getNextHydratableSibling"
    | "canHydrateInstance"
    | "canHydrateTextInstance"
    | "clearContainer"
  >
> &
  Pick<HostConfig<Container, Instance, TextInstance>, "commitHydratedInstance">;

/** Describes host activity configuration. */
export type HostActivityConfig<Container, Instance, TextInstance> = Required<
  Pick<
    HostConfig<Container, Instance, TextInstance>,
    | "getActivityBoundary"
    | "getFirstActivityHydratable"
    | "commitHydratedActivityBoundary"
    | "hideInstance"
    | "unhideInstance"
    | "hideTextInstance"
    | "unhideTextInstance"
  >
>;

/** Describes host suspense hydration configuration. */
export type HostSuspenseHydrationConfig<Container, Instance, TextInstance> =
  Required<
    Pick<
      HostConfig<Container, Instance, TextInstance>,
      | "getSuspenseBoundary"
      | "getEnclosingSuspenseBoundaryStart"
      | "registerSuspenseBoundaryRetry"
      | "commitHydratedSuspenseBoundary"
      | "completeRootHydration"
      | "removeDehydratedSuspenseBoundary"
    >
  >;

/** Describes host portal configuration. */
export type HostPortalConfig<Container, Instance, TextInstance> = Required<
  Pick<
    HostConfig<Container, Instance, TextInstance>,
    "preparePortalContainer" | "removePortalContainer"
  >
>;

/** Describes host hoisted asset configuration. */
export type HostHoistedAssetConfig<Container, Instance, TextInstance> =
  Required<
    Pick<
      HostConfig<Container, Instance, TextInstance>,
      | "resolveHoistedInstance"
      | "commitHoistedInstance"
      | "removeHoistedInstance"
      | "updateHoistedInstance"
    >
  >;

/** Describes host singleton configuration. */
export type HostSingletonConfig<Container, Instance, TextInstance> = Required<
  Pick<
    HostConfig<Container, Instance, TextInstance>,
    | "resolveSingletonInstance"
    | "acquireSingletonInstance"
    | "releaseSingletonInstance"
  >
>;

/** Describes Fig root. */
export interface FigRoot {
  data: FigDataStoreHandle;
  render(children: FigNode): void;
  unmount(): void;
}

/** Describes Fig root options. */
export interface FigRootOptions {
  /** Adopt a store populated before the renderer root was created. */
  dataStore?: FigDataStoreController;
  initialData?: readonly FigDataHydrationEntry[];
  identifierPrefix?: string;
  devtools?: boolean;
  onRecoverableError?: (error: unknown, info: RecoverableErrorInfo) => void;
  onUncaughtError?: (error: unknown, info: ErrorInfo) => void;
}

/** Describes recoverable error info. */
export interface RecoverableErrorInfo extends ErrorInfo {
  actual?: string;
  boundaryId?: string;
  componentStack: string;
  digest?: string;
  expected?: string;
  recovery: "root" | "suspense";
  source: "hydration" | "server";
}

/** Describes hydration target result. */
export type HydrationTargetResult = "none" | "hydrated" | "blocked";

/** Describes Fig renderer. */
export interface FigRenderer<Container, Instance = unknown> {
  /** Commit pending discrete events before restoring native control state. */
  flushDiscreteUpdates(this: void): void;
  batchedUpdates<T>(this: void, callback: () => T): T;
  createRoot(
    this: void,
    container: Container,
    options?: FigRootOptions,
  ): FigRoot;
  hydrateRoot(
    this: void,
    container: Container,
    children: FigNode,
    options?: FigRootOptions,
  ): FigRoot;
  hydrateTarget(
    this: void,
    container: Container,
    target: unknown,
    priority?: EventPriority,
  ): HydrationTargetResult;
  flushSync<T>(this: void, callback: () => T): T;
  installCommitCoordinator(
    this: void,
    coordinator: ReconcilerCommitCoordinator<Container, Instance>,
  ): void;
  scheduleRefresh(this: void, update: RefreshUpdate): void;
}

interface Hook<S = any> {
  kind: HookKind;
  memoizedState: S;
}

// Shared by fibers with no hooks. A render allocates its own array on
// the first write and may reuse the entire previous array on a clean pass.
const NoHooks: readonly Hook[] = [];
const NoProps: Props = {};

// What hooks record on the fiber that renders them.
const HookFlags =
  LiveHookStaticFlag |
  ExternalStoreFlag |
  BeforeLayoutEffectFlag |
  BeforePaintEffectFlag |
  ReactiveEffectFlag;

interface QueuedHook<S = any> extends Hook<S> {
  kind: QueuedHookKind;
  baseState: S;
  baseQueue: HookUpdate<S>[] | null;
  // Absolute queue position observed by this render candidate.
  readThrough: number;
  queue: HookQueue<S>;
}

interface DataRead {
  resource: DataResource<unknown[], unknown>;
  args: unknown[];
  value: unknown;
}

// What a component read and produced in an attempt that has not committed. The
// next attempt compares the inputs when it reaches the component, so whatever
// changes one of them does not have to know that the result exists.
interface ComponentResult {
  // The last attempt that used it. Two fibers must not share its hooks.
  attemptId: number;
  type: unknown;
  props: Props;
  previousProps: Props | null;
  previousHooks: readonly Hook[] | null;
  hooks: readonly Hook[];
  contexts: ContextDependency[] | null;
  data: DataRead[] | null;
  flags: Flag;
  effects: Effect[] | null;
  children: FigNode;
}

// Keyed by the props of a component and, if it has mounted, its permanent fiber.
// If its parent renders again and passes others, compareElements also stores the
// result under those.
type ComponentResults = WeakMap<object, ComponentResult>;

interface SavedResults {
  results: ComponentResults;
  // The most fibers that an interrupted attempt began, and whether the last one
  // got no further than those before it.
  furthest: number;
  stalled: boolean;
}

interface EffectInstance extends RunInstance {
  pending: Effect | null;
  // Gates the dev-only strict re-run to once per hook lifetime so renders
  // nested inside an effect (e.g. flushSync) cannot re-trigger the cycle.
  strictRan?: boolean;
}

interface Effect {
  phase: EffectPhase;
  create: EffectCallback;
  deps: DependencyList | null;
  owner: Fiber<unknown, unknown, unknown>;
  instance: EffectInstance;
}

type StableEventHandler = (...args: unknown[]) => unknown;

interface StableEventInstance extends RunInstance {
  handler: StableEventHandler | null;
  stable: StableEventHandler;
}

interface StableEventState {
  instance: StableEventInstance;
  // Lives on the per-render hook state, not the persistent instance: commits
  // republish bailed-out fibers' hooks, so an abandoned render's handler must
  // never be reachable from the instance.
  next: StableEventHandler;
}

interface MemoState<T> {
  value: T;
  deps: DependencyList;
}

// One cancellable run per hook: supersede/unmount/hide abort the controller
// and clear its ownership, which retires the run — retired settlements are
// fully inert (no pending decrement, rejections swallowed).
interface RunInstance {
  scope: ActiveTransitionScope | null;
  controller: AbortController | null;
  live: boolean;
}

interface OptimisticQueue<S> {
  owner: object;
  dispatch: StateSetter<S>;
  entries: { action: StateUpdate<S>; scope: ActiveTransitionScope }[];
  // Suspense disables dispatch but keeps settlement listeners for retry.
  live: boolean;
  listeners: Map<ActiveTransitionScope, () => void> | null;
}

interface OptimisticHookNode<S = unknown> extends Hook<S> {
  kind: typeof OptimisticHook;
  queue: OptimisticQueue<S>;
  retired: Set<ActiveTransitionScope> | null;
}

interface PendingRunState {
  instance: RunInstance;
  pending: number;
}

interface TransitionState extends PendingRunState {
  start: StartTransition | null;
}

const NoActionStateError = Symbol();

interface ActionStateInstance<S, Args extends unknown[]> extends RunInstance {
  action: ActionStateAction<S, Args>;
  runner: ActionStateRunner<Args> | null;
  value: S;
}

interface ActionState<S, Args extends unknown[]> extends PendingRunState {
  error: unknown;
  instance: ActionStateInstance<S, Args>;
  value: S;
}

interface ActionHook<S, Args extends unknown[]> extends QueuedHook<
  ActionState<S, Args>
> {
  action: ActionStateAction<S, Args>;
}

type QueuedHookKind =
  | typeof StateHook
  | typeof TransitionHook
  | typeof ActionStateHook;

interface ExternalStoreInstance<T, Owner> {
  committedSubscribe: ExternalStoreSubscribe | null;
  getSnapshot: () => T;
  owner: Owner | null;
  unsubscribe: (() => void) | null;
  value: T;
}

interface ExternalStoreState<T, Owner> {
  getSnapshot: () => T;
  instance: ExternalStoreInstance<T, Owner>;
  subscribe: ExternalStoreSubscribe;
  value: T;
}

interface SuspenseFallbackState<Container, Instance, TextInstance> {
  kind: "fallback";
  primaryChild: Fiber<Container, Instance, TextInstance> | null;
  revealed?: Set<Fiber<Container, Instance, TextInstance>>;
}

interface DehydratedSuspenseState<Instance, TextInstance> {
  kind: "dehydrated";
  boundary: DehydratedSuspenseBoundary<Instance, TextInstance>;
  // Canonical server-tree position captured when the marker is first claimed.
  // Hydration restores this base even if updates insert or move siblings before
  // the boundary resumes.
  idPath: string;
  // Set on a committed boundary after a hydration attempt suspended, so
  // post-commit retry sweeps wait for the committed thenable retry instead of
  // re-entering hydration on every unrelated commit.
  retrySuppressed: boolean;
  wasPending: boolean;
}

type SuspenseState<Container, Instance, TextInstance> =
  | SuspenseFallbackState<Container, Instance, TextInstance>
  | DehydratedSuspenseState<Instance, TextInstance>;

interface ErrorBoundaryState {
  error: unknown;
  info: ErrorInfo;
  didReport: boolean;
}

interface DehydratedActivityState<Instance> {
  // The host boundary (an inert template holding server content) while the
  // Activity is dehydrated. Cleared when the content unpacks at commit.
  boundary: Instance;
  // Same snapshot as dehydrated Suspense, for hidden server content that may
  // hydrate after the surrounding client tree has changed.
  idPath: string;
  // Set when hydrating this Activity mismatches so recovery discards only the
  // stale template and client-renders this boundary without blanking the root.
  forceClientRender?: boolean;
}

interface ActivityState<Instance> {
  hidden: boolean;
  dehydrated: DehydratedActivityState<Instance> | null;
  // Internal Suspense primaries clear schedulable lanes while blocked behind a
  // fallback so idle retries don't spin; remember parked offscreen work so the
  // next reveal merges OffscreenLane without promoting skipped transitions.
  parkedOffscreen: boolean;
  // The render attempt whose commit last hid this Suspense primary.
  hiddenByAttempt?: number;
}

type BoundaryState<Container, Instance, TextInstance> =
  | SuspenseState<Container, Instance, TextInstance>
  | ErrorBoundaryState
  | ActivityState<Instance>;

interface ContextDependency {
  context: FigContext<unknown>;
  memoizedValue: unknown;
}

// A suspension recorded during render, retried through the boundary fiber
// once a commit blesses that fiber's identity. Entries from discarded renders
// die with the render; their thenables are covered by the root ping attached
// at capture time.
interface PendingSuspenseRetry<Container, Instance, TextInstance> {
  boundary: Fiber<Container, Instance, TextInstance>;
  thenable: Thenable;
  lanes: Lanes;
}

interface Fiber<
  Container,
  Instance,
  TextInstance,
> extends ViewTransitionPlannerFiber {
  tag: Tag;
  type: FiberType;
  key: string | number | null;
  props: Props;
  memoizedProps: Props | null;
  committedProps: Props | null;
  memoizedState: readonly Hook[];
  stateNode:
    | HostNode<Instance, TextInstance>
    | FiberRoot<Container, Instance, TextInstance>
    | ViewTransitionState
    | null;
  return: Fiber<Container, Instance, TextInstance> | null;
  child: Fiber<Container, Instance, TextInstance> | null;
  sibling: Fiber<Container, Instance, TextInstance> | null;
  // Position among the parent's normalized children (placement, useId).
  index: number;
  // Identity of an unkeyed child: its position before empty children were
  // removed (see ChildSlot).
  slot: ChildSlot;
  alternate: Fiber<Container, Instance, TextInstance> | null;
  flags: Flag;
  subtreeFlags: Flag;
  deletions: Fiber<Container, Instance, TextInstance>[] | null;
  lanes: Lanes;
  childLanes: Lanes;
  effects: Effect[] | null;
  contextDependencies: ContextDependency[] | null;
  contextMask: number;
  // The fiber tag discriminates this union.
  // Activity state is shared by both generations so stale return chains see
  // the committed visibility state.
  boundaryState: BoundaryState<Container, Instance, TextInstance> | null;
  // Suspense/ErrorBoundary only: attempt ownership when this boundary began,
  // so capture releases all observations and work from its discarded subtree.
  renderCheckpoint?: RenderCheckpoint;
  // The server node hydration had reached when this boundary began.
  hydrationCursor?: HostNode<Instance, TextInstance> | null;
  hiddenPrimaryChild: Fiber<Container, Instance, TextInstance> | null;
}

// Module-level factory gives V8 one shared hidden class across all renderer
// instances without ES class-field initializer overhead.
function createFiber<Container, Instance, TextInstance>(
  tag: Tag,
  type: FiberType,
  key: string | number | null,
  props: Props,
  stateNode: Fiber<Container, Instance, TextInstance>["stateNode"] = null,
): Fiber<Container, Instance, TextInstance> {
  return {
    tag,
    type,
    key,
    props,
    memoizedProps: null,
    committedProps: null,
    memoizedState: NoHooks,
    stateNode,
    return: null,
    child: null,
    sibling: null,
    index: 0,
    slot: 0,
    alternate: null,
    flags: NoFlags,
    subtreeFlags: NoFlags,
    deletions: null,
    lanes: NoLanes,
    childLanes: NoLanes,
    effects: null,
    contextDependencies: null,
    contextMask: 0,
    boundaryState: null,
    hiddenPrimaryChild: null,
  };
}

interface ViewTransitionState extends ViewTransitionPlannerState {
  autoName: string | null;
}

type HydrationScope<Container, Instance, TextInstance> =
  | { kind: "shell"; boundary?: undefined }
  | {
      kind: "suspense";
      boundary: Fiber<Container, Instance, TextInstance>;
      state: DehydratedSuspenseState<Instance, TextInstance>;
    }
  | {
      kind: "activity";
      boundary: Fiber<Container, Instance, TextInstance>;
      state: DehydratedActivityState<Instance>;
    };

interface FiberRoot<Container, Instance, TextInstance>
  extends LaneRoot, ViewTransitionPlannerRoot<Container> {
  container: Container;
  current: Fiber<Container, Instance, TextInstance>;
  element?: FigNode;
  identifierPrefix: string;
  nextClientId: number;
  devtools?: boolean;
  callback: ScheduledTask | null;
  callbackPriority: Lane;
  wip: Fiber<Container, Instance, TextInstance> | null;
  finishedWork: Fiber<Container, Instance, TextInstance> | null;
  renderLanes: Lanes;
  pendingCapture: (() => void) | null;
  // Bitmask of root-level lifecycle booleans (parked coordinated commit,
  // pending dehydrated retry microtask, pending root hydration completion).
  flags: number;
  // Independently ready lanes included in a speculative extension of a parked
  // render. A newly added transition suspending must not strand these lanes.
  coalescedReadyLanes: Lanes;
  dataStore: FigDataStore;
  contextValues: Map<FigContext<unknown>, unknown>;
  contextStack: ContextStackEntry<Container, Instance, TextInstance>[];
  consecutiveStoreRetries: number;
  pendingReactiveEffects: Effect[];
  reactiveCallback: ScheduledTask | null;
  suspendedThenables: WeakMap<object, Lanes>;
  // Root suspension and preserved transitions outlive discarded attempts.
  // Retain pending reads per owner and lane mask so completing one transition
  // releases its holds immediately without waiting on unrelated transitions.
  suspendedDataReads: Array<{
    owner: Fiber<Container, Instance, TextInstance>;
    lanes: Lanes;
    reads: FigDataReads;
  }>;
  attachedSuspenseRetries: WeakMap<
    object,
    WeakSet<Fiber<Container, Instance, TextInstance>>
  >;
  onRecoverableError: (error: unknown, info: RecoverableErrorInfo) => void;
  onUncaughtError: ((error: unknown, info: ErrorInfo) => void) | null;
  recoverableErrors: RecoverableErrorRecord[];
  uncaughtErrorInfo: ErrorInfo | null;
  // All recording, rollback, and disposal go through the active attempt.
  attempt: RenderAttempt<
    Fiber<Container, Instance, TextInstance>,
    PendingSuspenseRetry<Container, Instance, TextInstance>,
    QueuedHook
  >;
  // Boundaries that caught during the commit phase (effects, reactive
  // flushes). Kept outside the commit index: these must survive render restarts
  // until a later commit reports them.
  committedCaughtErrors: Fiber<Container, Instance, TextInstance>[];
  // Committed ActivityStates that are currently hidden in this root. Keying on
  // the state object shared by both fiber generations makes membership
  // generation-agnostic and isolated per root.
  hiddenStates: Set<ActivityState<Instance>>;
  // Hidden Suspense primary updates (interleaved === undefined) and hidden
  // Activity lane markers (interleaved is boolean).
  hiddenUpdates: HiddenUpdate[];
  // Identifies the current render attempt.
  attemptId: number;
  // Contexts whose provider value changed in this attempt. Children that
  // cannot read any of them may be left out of it.
  changedContextMask: number;
  // This attempt changes the visibility of a subtree, so it visits whole lists.
  fullChildren: boolean;
  // Results of unfinished attempts by their lanes, and the ones that this
  // attempt can reuse. It adds to the first.
  savedResults: Map<Lanes, SavedResults>;
  results: ComponentResults[] | null;
  // How many fibers this attempt has begun. If the last one got no further than
  // those before it, the first rebuildSteps are for catching up with them, and
  // kept has the ones among them that kept results lead to.
  steps: number;
  rebuildSteps: number;
  kept: Set<Fiber<Container, Instance, TextInstance>> | null;
  // Updates dispatched during that attempt. Marking their fibers waits for its
  // outcome: the attempt must neither re-render them nor owe their lanes, and a
  // committed reveal changes the lane of updates in a hidden Activity.
  interleaved: {
    fiber: Fiber<Container, Instance, TextInstance>;
    queue: HookQueue<unknown>;
    update: HookUpdate<unknown>;
  }[];
  // Active hydration ownership: shell hydration survives restarts until commit,
  // while selective Suspense/Activity scopes live only for that boundary walk.
  hydrationScope: HydrationScope<Container, Instance, TextInstance> | null;
  hydrationParent: Fiber<Container, Instance, TextInstance> | null;
  hydratingRawText: Fiber<Container, Instance, TextInstance> | null;
  // The outermost portal being rendered during hydration. The server skips
  // portals, so nothing below it is hydrating.
  hydratingPortal: Fiber<Container, Instance, TextInstance> | null;
  // Live dehydrated boundaries keyed by their start marker node, rebuilt after
  // every commit on a hydration root so both event-target lookups and
  // completion tracking share one source of truth.
  dehydratedBoundaries: Map<
    HostNode<Instance, TextInstance>,
    Fiber<Container, Instance, TextInstance>
  >;
  nextHydratableInstance: HostNode<Instance, TextInstance> | null;
  clearContainerBeforeCommit: boolean;
  hydrationInitialElement: FigNode | typeof NoHydrationInitialElement;
}

const RootParkedCommitFlag = 1 << 0;
const RootDehydratedRetryFlag = 1 << 1;
const RootNeedsHydrationCompletionFlag = 1 << 2;
const RootDeferredAttemptFlag = 1 << 3;

interface ContextStackEntry<Container, Instance, TextInstance> {
  context: FigContext<unknown>;
  hadPrevious: boolean;
  previous: unknown;
  provider: Fiber<Container, Instance, TextInstance>;
}

interface RecoverableErrorRecord {
  error: unknown;
  info: RecoverableErrorInfo;
}

type RecoverableDetails = Omit<RecoverableErrorInfo, "componentStack">;

const PreservedSuspense = Symbol();
const NoHydrationInitialElement = Symbol();
const EmptyEffects: readonly Effect[] = [];

const HydrationMismatch = Symbol();

/** Creates renderer. */
export function createRenderer<Container, Instance, TextInstance>(
  host: HostConfig<Container, Instance, TextInstance>,
): FigRenderer<Container, Instance> {
  type F = Fiber<Container, Instance, TextInstance>;
  type R = FiberRoot<Container, Instance, TextInstance>;
  type ActivityHydrationHostConfig = Required<
    Pick<
      HostConfig<Container, Instance, TextInstance>,
      | "getActivityBoundary"
      | "getFirstActivityHydratable"
      | "commitHydratedActivityBoundary"
    >
  >;
  type ActivityVisibilityHostConfig = Required<
    Pick<
      HostConfig<Container, Instance, TextInstance>,
      | "hideInstance"
      | "unhideInstance"
      | "hideTextInstance"
      | "unhideTextInstance"
    >
  >;
  const contextBits = new WeakMap<FigContext<unknown>, number>();
  let nextContextBit = 0;
  const roots = new WeakMap<object, R>();
  // Iterable view of live roots for hot-reload passes (dev-only; empty in prod).
  // Held via WeakRef so roots dropped without unmount() in dev/tests can still
  // be garbage-collected alongside the container WeakMap.
  const mountedRoots = __DEV__ ? new Set<WeakRef<R>>() : null;
  const mountedRootRefs = __DEV__ ? new WeakMap<R, WeakRef<R>>() : null;
  const mountedRootRegistry = __DEV__
    ? new FinalizationRegistry<WeakRef<R>>((ref) => {
        mountedRoots!.delete(ref);
      })
    : null;
  const crashedRoots = __DEV__ ? new WeakSet<R>() : null;
  const refreshResetErrorBoundaries = __DEV__ ? new WeakMap<R, Set<F>>() : null;
  let renderingRefreshedFiber = false;
  const childSlots: ChildSlot[] = [];
  const pendingRoots = new Set<R>();
  const batchedRoots = new Set<R>();
  let commitCoordinator: ReconcilerCommitCoordinator<
    Container,
    Instance
  > | null = null;
  let didWarnMissingViewTransitionCoordinator = false;
  let batchDepth = 0;
  let flushingSyncWork = false;
  let commitDepth = 0;
  let needsPostCommitSyncFlush = false;
  let flushingPostCommitSyncWork = false;
  let nestedPostCommitSyncFlushes = 0;
  const nestedUpdateLimit = 50;
  let currentCommitEffectPhase: EffectPhase | null = null;
  const hydrationHost = host as HostHydrationConfig<
    Container,
    Instance,
    TextInstance
  >;
  const hoistedHost = host as HostHoistedAssetConfig<
    Container,
    Instance,
    TextInstance
  >;
  const activityHydrationHost = host as ActivityHydrationHostConfig;
  const activityHost = host as ActivityVisibilityHostConfig;
  const singletonHost = host as HostSingletonConfig<
    Container,
    Instance,
    TextInstance
  >;
  let commitMutationSource: F | null = null;
  let commitHasHidden = false;
  // The host node after each fiber that hostSibling went past in this commit.
  let hostAnchors: Map<
    F,
    { host: HostNode<Instance, TextInstance> | null }
  > | null = null;
  let publishingRoot: R | null = null;
  let hasDataReads = false;
  let renderingFiber: F | null = null;
  let renderingRoot: R | null = null;
  let currentHooks = NoHooks;
  let wipHooks: Hook[] | null = null;
  let hookIndex = 0;
  let localIdCounter = 0;
  let renderingData: DataRead[] | null = null;
  // How long this turn has rebuilt the tree, and when that was last counted.
  let rebuildTime = 0;
  let lastTime = 0;

  function installCommitCoordinator(
    coordinator: ReconcilerCommitCoordinator<Container, Instance>,
  ): void {
    if (commitCoordinator === coordinator) return;
    if (commitCoordinator !== null) {
      throw new Error(
        `Cannot install commit coordinator "${coordinator.name}": commit ` +
          `coordination is already owned by "${commitCoordinator.name}".`,
      );
    }
    commitCoordinator = coordinator;
  }

  function commitPriority(lanes: Lanes): ReconcilerWorkPriority {
    const lane = getHighestPriorityLane(lanes);
    if (includesSomeLane(RetryLanes | SelectiveHydrationLane, lane)) {
      return "suspense";
    }
    if (includesSomeLane(TransitionLanes | DeferredLane, lane)) {
      return "transition";
    }
    if (includesSomeLane(IdleLane | OffscreenLane, lane)) return "idle";
    return "blocking";
  }

  // Argument-identical delegations are direct references (the function
  // declarations below are hoisted); only the effect hooks, which bind their
  // phase constant, need wrappers.
  const dispatcher: RenderDispatcher = {
    useState: updateStateHook,
    useOptimistic: updateOptimisticHook,
    useActionState: updateActionStateHook,
    useId: updateIdHook,
    useDeferredValue: updateDeferredValueHook,
    useMemo: updateMemoHook,
    useTransition: updateTransitionHook,
    useReactive(effect: EffectCallback, deps?: DependencyList): void {
      updateEffectHook(ReactiveEffect, effect, deps);
    },
    useBeforePaint(effect: EffectCallback, deps?: DependencyList): void {
      updateEffectHook(BeforePaintEffect, effect, deps);
    },
    useBeforeLayout(effect: EffectCallback, deps?: DependencyList): void {
      updateEffectHook(BeforeLayoutEffect, effect, deps);
    },
    useSyncExternalStore: updateExternalStoreHook,
    useStableEvent: updateStableEventHook,
    readBrowser(): void {},
    readContext: readContextValue,
    readData<TArgs extends unknown[], TValue>(
      resource: DataResource<TArgs, TValue>,
      args: TArgs,
    ): TValue {
      const fiber = requireRenderingFiber();
      const root = renderingRoot!;
      hasDataReads = true;
      record(root.attempt, fiber, DataDependencyFlag);
      const value = root.dataStore.readData(
        resource,
        args,
        dataReads(root.attempt, fiber),
      );
      if (root.results !== null)
        (renderingData ??= []).push({
          resource: resource as DataRead["resource"],
          args,
          value,
        });
      return value;
    },
    readPromise: readThenable,
  };

  function createRoot(
    container: Container,
    options: FigRootOptions = {},
  ): FigRoot {
    return rootHandle(rootForContainer(container, options, false));
  }

  function hydrateRoot(
    container: Container,
    children: FigNode,
    options: FigRootOptions = {},
  ): FigRoot {
    const root = rootForContainer(container, options, true);
    root.hydrationInitialElement = children;
    updateRoot(root, children);
    return rootHandle(root);
  }

  function rootForContainer(
    container: Container,
    options: FigRootOptions,
    hydrating: boolean,
  ): R {
    if (roots.has(container as object)) {
      const method = hydrating ? "hydrateRoot" : "createRoot";
      throw new Error(
        `Cannot call ${method} on a container that already has a Fig root. Use the existing root.render(...) to update it instead.`,
      );
    }

    if (__DEV__ && hydrating) {
      requireHost(
        "Hydration is",
        "getFirstHydratableChild",
        "getNextHydratableSibling",
        "canHydrateInstance",
        "canHydrateTextInstance",
        "clearContainer",
      );
    }

    const root = createFiberRoot(container, options);
    roots.set(container as object, root);
    if (__DEV__) {
      const ref = new WeakRef(root);
      mountedRoots!.add(ref);
      mountedRootRefs!.set(root, ref);
      mountedRootRegistry!.register(root, ref, root);
    }

    if (hydrating) {
      root.hydrationScope = { kind: "shell" };
      root.flags |= RootNeedsHydrationCompletionFlag;
    }

    return root;
  }

  function createRootFiber(stateNode: R | null): F {
    const node: F = createFiber(
      RootTag,
      null,
      null,
      { children: null },
      stateNode,
    );
    node.memoizedState = [createQueuedHook<FigNode>(StateHook, null, node)];
    return node;
  }

  function createFiberRoot(container: Container, options: FigRootOptions): R {
    const current = createRootFiber(null);
    if (options.dataStore !== undefined) hasDataReads = true;
    const dataStoreHost = {
      getLane: requestUpdateLane,
      schedule(owner: object, lane: unknown): void {
        scheduleFiber(owner as F, hiddenSubtreeLane(owner as F, lane as Lane));
      },
      watchSources: true,
    };
    const dataStore =
      options.dataStore === undefined
        ? createRootDataStore(dataStoreHost)
        : attachDataStore(
            options.dataStore,
            dataStoreHost,
            options.initialData,
          );
    const root: R = {
      container,
      current,
      identifierPrefix: options.identifierPrefix ?? "",
      nextClientId: 0,
      pendingLanes: NoLanes,
      suspendedLanes: NoLanes,
      pingedLanes: NoLanes,
      expiredLanes: NoLanes,
      entangledLanes: NoLanes,
      entanglements: createLaneMap(NoLanes),
      expirationTimes: createLaneMap(NoTimestamp),
      callback: null,
      callbackPriority: NoLane,
      wip: null,
      finishedWork: null,
      renderLanes: NoLanes,
      pendingCapture: null,
      flags: 0,
      coalescedReadyLanes: NoLanes,
      dataStore,
      contextValues: new Map(),
      contextStack: [],
      consecutiveStoreRetries: 0,
      pendingReactiveEffects: [],
      reactiveCallback: null,
      suspendedThenables: new WeakMap(),
      suspendedDataReads: [],
      attachedSuspenseRetries: new WeakMap(),
      onRecoverableError:
        options.onRecoverableError ?? defaultOnRecoverableError,
      onUncaughtError: options.onUncaughtError ?? null,
      recoverableErrors: [],
      uncaughtErrorInfo: null,
      attempt: createRenderAttempt((reads) =>
        dataStore.releaseDataReads(reads),
      ),
      committedCaughtErrors: [],
      hiddenStates: new Set(),
      hiddenUpdates: [],
      attemptId: 0,
      changedContextMask: 0,
      fullChildren: false,
      savedResults: new Map(),
      results: null,
      steps: 0,
      rebuildSteps: 0,
      kept: null,
      interleaved: [],
      hydrationScope: null,
      hydrationParent: null,
      hydratingRawText: null,
      hydratingPortal: null,
      dehydratedBoundaries: new Map(),
      nextHydratableInstance: null,
      clearContainerBeforeCommit: false,
      hydrationInitialElement: NoHydrationInitialElement,
    };
    if (__DEV__) {
      root.element = null;
      root.devtools = options.devtools ?? true;
    }
    if (options.dataStore === undefined && options.initialData !== undefined)
      dataStore.hydrate(options.initialData);
    current.stateNode = root;
    return root;
  }

  function defaultOnRecoverableError(error: unknown): void {
    console.error(error);
  }

  function rootHandle(root: R): FigRoot {
    let unmounted = false;
    return {
      data: root.dataStore,
      render: (children) => {
        if (unmounted) {
          throw new Error("Cannot update an unmounted root.");
        }
        updateRoot(root, children);
      },
      unmount: () => {
        if (unmounted) return;
        unmounted = true;
        // Tear the tree down synchronously so per-fiber data cleanup runs while
        // the store is still live; dispose is then the final teardown step.
        flushSync(() => updateRoot(root, null));
        root.dataStore.dispose();
        // Free the container so a later createRoot/render starts a fresh root
        // instead of reusing this one's now-disposed store.
        roots.delete(root.container as object);
        if (__DEV__) {
          const ref = mountedRootRefs!.get(root);
          if (ref !== undefined) {
            mountedRoots!.delete(ref);
            mountedRootRefs!.delete(root);
            mountedRootRegistry!.unregister(root);
          }
          crashedRoots!.delete(root);
          refreshResetErrorBoundaries!.delete(root);
          root.element = null;
        }
      },
    };
  }

  function hydrateTarget(
    container: Container,
    target: unknown,
    priority: EventPriority = "default",
  ): HydrationTargetResult {
    const lane = priority === "discrete" ? SyncLane : SelectiveHydrationLane;
    const root = roots.get(container as object);
    if (root === undefined) return "none";
    // Before the shell's first hydration commit nothing has handlers, so
    // every target is blocked — reporting "none" here would let a replayed
    // event dispatch into a slot-less tree and be consumed silently. A
    // discrete interaction pulls the whole initial hydration forward
    // synchronously, exactly like it does for a dehydrated boundary.
    if (rootShellPendingHydration(root)) {
      if (isSyncLane(lane)) performRoot(root, "forced");
      if (rootShellPendingHydration(root)) return "blocked";
    }
    if (root.dehydratedBoundaries.size === 0) return "none";

    const boundary = dehydratedBoundaryForTarget(root, target);
    if (boundary === null) return "none";

    scheduleFiber(boundary, lane);
    if (isSyncLane(lane)) performRoot(root, "forced");
    return dehydratedBoundaryForTarget(root, target) === null
      ? "hydrated"
      : "blocked";
  }

  // needsRootHydrationCompletion clears when every boundary hydrated, and
  // current.child fills at the first commit — together they mean "the shell
  // has not committed yet" (a root rendering null clears the flag at its
  // first commit, so the conjunction still breaks).
  function rootShellPendingHydration(root: R): boolean {
    return (
      (root.flags & RootNeedsHydrationCompletionFlag) !== 0 &&
      root.current.child === null
    );
  }

  function dehydratedBoundaryForTarget(root: R, target: unknown): F | null {
    if (host.getEnclosingSuspenseBoundaryStart === undefined) {
      return null;
    }

    // A start marker with no live dehydrated fiber belongs to a boundary
    // nested inside an outer dehydrated one (its content has no fibers yet),
    // so resume the marker walk outward from that marker.
    let start = host.getEnclosingSuspenseBoundaryStart(target);
    while (start !== null) {
      const fiber = root.dehydratedBoundaries.get(start);
      if (fiber !== undefined) return fiber;
      start = host.getEnclosingSuspenseBoundaryStart(start);
    }

    return null;
  }

  function flushSync<T>(callback: () => T): T {
    if (renderingFiber !== null) {
      throw new Error(
        "flushSync cannot be called while rendering a component.",
      );
    }

    try {
      return runWithPriority(SyncLane, callback);
    } finally {
      flushSyncWork("forced");
    }
  }

  function flushSyncWork(mode: "sync" | "forced", discreteOnly = false): void {
    if (commitDepth > 0) {
      needsPostCommitSyncFlush = true;
      return;
    }

    // Save/restore rather than force false: a nested flushSync (e.g. unmount()
    // from a commit-phase effect) must not clear the flag while an outer flush is
    // still running, or the outer flush's uncaught errors get misrouted.
    // Discrete post-event flushes run from a microtask rather than explicit
    // flushSync(), so they must route uncaught errors to onUncaughtError instead
    // of rethrowing synchronously.
    const previousFlushingSyncWork = flushingSyncWork;
    if (!discreteOnly) flushingSyncWork = true;
    try {
      for (const root of pendingRoots) {
        if (root.pendingCapture && mode !== "forced") continue;
        if (discreteOnly && root.callbackPriority !== SyncLane) continue;
        if (root.pendingLanes !== NoLanes) {
          root.callback?.cancel();
          clearRootCallback(root);
          performRoot(root, mode);
        } else {
          pendingRoots.delete(root);
        }
      }
    } finally {
      flushingSyncWork = previousFlushingSyncWork;
    }
  }

  function flushPostCommitSyncWork(): void {
    if (
      commitDepth > 0 ||
      !needsPostCommitSyncFlush ||
      flushingPostCommitSyncWork
    ) {
      return;
    }

    flushingPostCommitSyncWork = true;
    try {
      do {
        nestedPostCommitSyncFlushes += 1;
        if (nestedPostCommitSyncFlushes > nestedUpdateLimit) {
          throw new Error("Maximum update depth exceeded.");
        }
        needsPostCommitSyncFlush = false;
        flushSyncWork("sync");
      } while (needsPostCommitSyncFlush);
    } finally {
      nestedPostCommitSyncFlushes = 0;
      flushingPostCommitSyncWork = false;
    }
  }

  function batchedUpdates<T>(callback: () => T): T {
    batchDepth += 1;

    try {
      return callback();
    } finally {
      batchDepth -= 1;
      if (batchDepth === 0) {
        for (const root of batchedRoots) scheduleRoot(root);
        batchedRoots.clear();
      }
    }
  }

  function updateRoot(root: R, children: FigNode): void {
    if (shouldClientRenderEarlyHydrationUpdate(root, children)) {
      // A client render cannot continue a tree that adopted server nodes.
      resetRootWork(root);
      forceClientRender(root);
    }

    const lane = requestUpdateLane();
    if (__DEV__) {
      root.element = children;
      crashedRoots!.delete(root);
    }
    const state = root.current.memoizedState[0] as QueuedHook<FigNode>;
    // Root renders follow the same priority/rebase rules as component state.
    // A high-priority child update must not publish pending transition props.
    scheduleHookUpdate(state.queue, () => children, lane);
  }

  function markRootPending(root: R, lane: Lane): void {
    markRootUpdated(root, lane);
    transitionOptionsHooks.record?.(root, lane);
    pendingRoots.add(root);
    if (currentCommitEffectPhase === BeforePaintEffect && isSyncLane(lane)) {
      needsPostCommitSyncFlush = true;
    }
  }

  function markRootCompleted(root: R, remainingLanes: Lanes): void {
    markRootFinished(root, remainingLanes);
    for (const lanes of root.savedResults.keys()) {
      if (
        includesSomeLane(lanes, root.renderLanes) ||
        (lanes & ~remainingLanes) !== NoLanes
      )
        root.savedResults.delete(lanes);
    }
    root.results = null;
    // Release hidden Suspense primary updates once their batch commits, and
    // hidden Activity markers once their batch commits (keeping interleaved
    // markers that arrived during this render for the next batch).
    const hidden = root.hiddenUpdates;
    if (hidden.length > 0) {
      let pending = 0;
      for (const marker of hidden) {
        if (
          includesSomeLane(remainingLanes, marker.lane) &&
          (marker.interleaved !== false ||
            !includesSomeLane(root.renderLanes, marker.lane))
        ) {
          hidden[pending++] = marker;
        } else {
          marker.lane = NoLane;
          if (marker.interleaved) marker.interleaved = false;
        }
      }
      hidden.length = pending;
    }
    const suspended = root.suspendedDataReads;
    if (suspended.length > 0) {
      root.suspendedDataReads = [];
      for (const held of suspended) {
        held.lanes &= remainingLanes;
        if (held.lanes !== NoLanes) {
          if (
            findSuspendedDataReads(root, held.owner, held.lanes) === undefined
          ) {
            root.suspendedDataReads.push(held);
            continue;
          }
          holdSuspendedDataReads(
            root,
            held.owner,
            held.lanes,
            held.reads.keys(),
          );
        }
        root.dataStore.releaseDataReads(held.reads);
      }
    }
    transitionOptionsHooks.complete?.(root, remainingLanes);
  }

  function effectPhaseFlag(phase: EffectPhase): Flag {
    return phase === BeforeLayoutEffect
      ? BeforeLayoutEffectFlag
      : phase === BeforePaintEffect
        ? BeforePaintEffectFlag
        : ReactiveEffectFlag;
  }

  function scheduleOrBatchRoot(root: R): void {
    if (batchDepth > 0) batchedRoots.add(root);
    else scheduleRoot(root);
  }

  function nextRootLanes(
    root: R,
    wipLanes = root.renderLanes,
    excluded = NoLanes,
  ): Lanes {
    const blocked = root.suspendedLanes;
    if (blocked !== NoLanes) {
      for (const marker of root.hiddenUpdates) {
        if (
          marker.interleaved !== undefined &&
          includesSomeLane(blocked, marker.lane)
        ) {
          excluded |= OffscreenLane;
          break;
        }
      }
    }
    const lanes = getNextLanes(root, wipLanes, excluded);
    // Without any of the root's own updates, a render would replace the
    // server's shell with nothing.
    return lanes !== NoLanes &&
      rootShellPendingHydration(root) &&
      !includesSomeLane(lanes, root.current.lanes)
      ? lanes | root.current.lanes
      : lanes;
  }

  function scheduleRoot(root: R): void {
    // Scheduled sync work waits for capture readiness. Only a caller that
    // explicitly requires completion before returning may interrupt capture.
    if (root.pendingCapture) return;

    markStarvedLanesAsExpired(root, now());

    const nextLanes = nextRootLanes(root);
    if (nextLanes === NoLanes) {
      if (root.pendingLanes === NoLanes) pendingRoots.delete(root);
      return;
    }

    const priorityLane = getHighestPriorityLane(nextLanes);
    if (
      root.callback !== null &&
      !root.callback.discarded &&
      root.callbackPriority === priorityLane
    )
      return;

    root.callback?.cancel();
    root.callbackPriority = priorityLane;
    root.callback = scheduleCallback(
      getLaneSchedulerPriority(priorityLane),
      () => {
        performRoot(root, isSyncLane(priorityLane) ? "sync" : "concurrent");
      },
    );
  }

  function performRoot(root: R, mode: WorkMode): void {
    // Event-triggered hydration can reach here without going through flushSync.
    // Finish the active candidate before starting another render attempt.
    if (commitDepth > 0) {
      needsPostCommitSyncFlush = true;
      return;
    }
    try {
      performRootWork(root, mode);
    } catch (error) {
      if (error === PreservedSuspense) {
        const readyLanes = root.coalescedReadyLanes;
        const flushedLanes = resetRootWork(root);
        root.suspendedLanes &= ~(readyLanes | flushedLanes);
        scheduleRoot(root);
        return;
      }

      if (error === HydrationMismatch) {
        recoverFromHydrationMismatch(root);
        return;
      }

      if (isThenable(error)) {
        const suspendedLanes = root.renderLanes;
        const readyLanes = root.coalescedReadyLanes;
        const deferredAttempt = (root.flags & RootDeferredAttemptFlag) !== 0;
        holdSuspendedDataReads(
          root,
          root.current,
          suspendedLanes,
          readKeys(root.attempt),
        );
        const flushedLanes = resetRootWork(root);
        const newlySuspended = suspendedLanes & ~(readyLanes | flushedLanes);
        if (deferredAttempt && newlySuspended !== NoLanes)
          entangleDeferredLane(root, newlySuspended);
        markRootSuspended(root, newlySuspended);
        attachPing(root, error, suspendedLanes);
        scheduleRoot(root);
        return;
      }

      handleUncaughtRootError(root, error, flushingSyncWork);
    }
  }

  function handleUncaughtRootError(
    root: R,
    error: unknown,
    rethrowSync = false,
  ): void {
    const info = root.uncaughtErrorInfo ?? errorInfoFor(root.current, error);
    clearRootAfterUncaughtError(root);
    reportUncaughtError(root, error, info);

    // flushSync callers observe the error directly. Outside flushSync the
    // error must not escape into the scheduler tick (that would stall other
    // queued tasks), so without an onUncaughtError handler it is rethrown
    // from a detached task to surface as a global error.
    if (rethrowSync) throw error;
    if (root.onUncaughtError === null) {
      setTimeout(() => {
        throw error;
      });
    }
  }

  function clearRootCallback(root: R): void {
    root.callback = null;
    root.callbackPriority = NoLane;
  }

  function recoverFromHydrationMismatch(root: R): void {
    const scope = root.hydrationScope;
    resetRootWork(root);
    let recovery: RecoverableErrorInfo["recovery"] = "root";
    if (scope?.kind === "suspense") {
      const boundary = scope.state.boundary;
      const clearRoot = host.shouldRecoverSuspenseMismatchAtRoot?.(
        root.container,
        boundary,
      );
      boundary.forceClientRender = true;
      if (clearRoot) forceClientRender(root);
      else {
        recovery = "suspense";
        scheduleFiber(scope.boundary.alternate!, SelectiveHydrationLane);
      }
    } else if (scope?.kind === "activity") {
      scope.state.forceClientRender = true;
    } else {
      forceClientRender(root);
    }
    for (const record of root.recoverableErrors) {
      if (record.info.source === "hydration") record.info.recovery = recovery;
    }
    performRoot(root, "sync");
  }

  function shouldClientRenderEarlyHydrationUpdate(
    root: R,
    children: FigNode,
  ): boolean {
    return (
      root.hydrationScope?.kind === "shell" &&
      root.current.child === null &&
      root.hydrationInitialElement !== NoHydrationInitialElement &&
      root.hydrationInitialElement !== children
    );
  }

  function forceClientRender(root: R): void {
    deactivateHydration(root);
    root.clearContainerBeforeCommit = true;
    root.hydrationInitialElement = NoHydrationInitialElement;
  }

  function interruptCapture(root: R): void {
    // Keep commit-phase updates queued until restoration releases ownership.
    commitDepth += 1;
    try {
      root.pendingCapture!();
      if (root.pendingCapture !== null)
        throw new Error(
          "A commit coordinator must release capture synchronously when interrupted.",
        );
    } finally {
      commitDepth -= 1;
    }
  }

  function performRootWork(root: R, mode: WorkMode): void {
    const interruptedCapture = root.pendingCapture !== null;
    if (interruptedCapture) {
      if (mode !== "forced") return;
      interruptCapture(root);
    }
    // flushSync may finish work that already yielded. Finishing synchronously
    // does not undo an external-store mutation between its earlier chunks.
    const resumedConcurrentWork =
      root.wip !== null &&
      !isSyncLane(getHighestPriorityLane(root.renderLanes));

    if (root.pendingLanes === NoLanes && root.wip === null) {
      pendingRoots.delete(root);
      return;
    }

    flushReactiveEffects(root);

    let nextLanes: Lanes;
    if ((root.flags & RootParkedCommitFlag) !== 0) {
      root.flags &= ~RootParkedCommitFlag;
      const readyLanes = root.renderLanes;
      // The parked lanes have already rendered. Look beyond them for new work
      // instead of repeatedly selecting the same ready tree until commit.
      const candidate = getParkedCommitCandidate(root, readyLanes);
      if (candidate === NoLanes && root.finishedWork !== null) {
        if (!retryInconsistentStores(root)) {
          finishAndCommit(root, !interruptedCapture);
        }
        return;
      }
      resetRootWork(root);
      nextLanes = candidate;
      if (
        candidate !== NoLanes &&
        includesOnlyTransitions(readyLanes) &&
        includesOnlyTransitions(candidate)
      ) {
        // Extend one lane/dependency group at a time. If it suspends, retry the
        // previously ready work independently; shared-queue dependencies must
        // still suspend together. Successful extensions become the next ready
        // tree and can absorb another candidate before the animation finishes.
        root.coalescedReadyLanes =
          readyLanes & ~getEntangledLanes(root, candidate);
        nextLanes |= readyLanes;
      }
    } else {
      nextLanes = nextRootLanes(root);
    }
    if (nextLanes === NoLanes && root.wip === null) {
      clearRootCallback(root);
      return;
    }

    if (
      root.wip !== null &&
      nextLanes !== NoLanes &&
      nextLanes !== root.renderLanes
    ) {
      // Revealing an Activity can have added the offscreen lane.
      const saved = root.savedResults.get(root.renderLanes & ~OffscreenLane);
      if (saved !== undefined) {
        // Trying again right away is no use if catching up did not help.
        saved.stalled = root.rebuildSteps === 0 && root.steps <= saved.furthest;
        saved.furthest = Math.max(saved.furthest, root.steps);
      }
      resetRootWork(root);
    }

    if (root.wip === null) {
      root.renderLanes = nextLanes;
      root.attemptId += 1;
      root.results = resultsFor(root, nextLanes);
      root.steps = root.rebuildSteps = 0;
      const saved = root.savedResults.get(nextLanes);
      if (saved?.stalled) {
        saved.stalled = false;
        root.rebuildSteps = saved.furthest;
        root.kept = new Set();
      }
      root.changedContextMask = 0;
      root.fullChildren =
        commitCoordinator?.viewTransitions === true &&
        (nextLanes & ~ViewTransitionEligibleLanes) === NoLanes &&
        (root.current.subtreeFlags & ViewTransitionStaticFlag) !== 0;
      for (const marker of root.hiddenUpdates)
        if (marker.interleaved) marker.interleaved = false;
      resetContextStack(root);
      root.finishedWork = createWorkInProgress(root.current, {
        children: null,
      });
      root.wip = root.finishedWork;
      if (root.hydrationScope !== null) prepareToHydrateRoot(root);
    }

    const canYield =
      mode === "concurrent" &&
      !isSyncLane(getHighestPriorityLane(root.renderLanes));
    let wip: F | null = root.wip;
    let steps = root.steps;
    // Rebuilding the tree from kept results can take longer than the time until
    // the next interruption, and then no attempt ever finishes. So the time that
    // it takes to catch up doesn't count, and as much again may go to new work.
    rebuildTime = 0;
    let ranComponent = true;
    while (wip !== null) {
      // Reading the clock takes about as long as creating an element.
      if (
        canYield &&
        shouldYieldToHost(2 * rebuildTime, ranComponent || (steps & 7) === 0)
      )
        break;
      steps += 1;
      ranComponent = wip.tag === FunctionTag;
      if (root.kept !== null) {
        if (steps > root.rebuildSteps) root.kept = null;
        else lastTime = now();
      }
      try {
        begin(root, wip);
      } catch (error) {
        wip = handleThrownValue(root, wip, error);
        continue;
      }
      // A component is only kept with its own result. Hydration keeps nothing,
      // and the fallback of an error is made again.
      if (
        root.kept !== null &&
        wip.tag !== FunctionTag &&
        root.hydrationScope === null &&
        fiberErrorBoundaryState(wip) === null &&
        root.kept.has(wip.return!)
      )
        root.kept.add(wip);
      countRebuildTime(root, wip);
      // Completion can climb past boundaries that belong to the leaf.
      wip =
        (wip.flags & AdoptedFlag) === 0 && wip.child !== null
          ? wip.child
          : completeUnit(root, wip);
    }
    root.wip = wip;

    if (wip === null) {
      root.kept = null;
    } else {
      root.steps = steps;
      clearRootCallback(root);
      scheduleRoot(root);
      return;
    }

    if (
      (mode === "concurrent" || resumedConcurrentWork) &&
      !isSyncLane(getHighestPriorityLane(root.renderLanes)) &&
      retryInconsistentStores(root)
    )
      return;

    finishAndCommit(root, !interruptedCapture);
  }

  // Only the time of what kept results lead to is for rebuilding. The rest
  // could take any amount of time again in each attempt.
  function countRebuildTime(root: R, node: F): void {
    if (root.kept === null) return;
    const time = now();
    if (root.kept.has(node)) rebuildTime += time - lastTime;
    lastTime = time;
  }

  function finishAndCommit(root: R, coordinate: boolean): void {
    if (commitRoot(root, root.finishedWork!, coordinate)) return;
    finishRootWork(root);
    flushPostCommitSyncWork();
  }

  function finishRootWork(root: R): void {
    resetRootWork(root);

    if (root.pendingLanes !== NoLanes) scheduleRoot(root);
    else pendingRoots.delete(root);
  }

  function entangleQueueTransition<S>(
    root: R,
    queue: HookQueue<S>,
    lane: Lane,
  ): void {
    if (!includesSomeLane(TransitionLanes, lane)) return;
    // Only transitions sharing this state queue must render together. Keep
    // dependencies across suspended/parked renders, until they commit.
    queue.transitionLanes = (queue.transitionLanes & root.pendingLanes) | lane;
    markRootEntangled(root, queue.transitionLanes);
  }

  function flushInterleaved(root: R): Lanes {
    const entries = root.interleaved;
    if (entries.length === 0) return NoLanes;
    root.interleaved = [];
    let flushedLanes = NoLanes;
    for (const { fiber, queue, update } of entries) {
      const marker = update.hiddenUpdate;
      flushedLanes |= update.lane | (marker?.lane ?? NoLane);
      // Deletion cuts the fiber's path to the root, which is not a reveal.
      if (rootOfOrNull(fiber) === null) {
        // A dead marker would hold back other hidden Activities.
        if (marker !== undefined) marker.lane = NoLane;
        continue;
      }
      if (marker !== undefined && marker.lane !== NoLane) {
        const hidden = hiddenAncestor(fiber);
        if (hidden === null || hidden.type === null) {
          // The attempt revealed this Activity: restore the requested lane.
          // Completion re-adds OffscreenLane from the tree if work remains.
          root.pendingLanes &= ~OffscreenLane;
          update.lane = marker.lane;
          update.hiddenUpdate = undefined;
          marker.lane = NoLane;
          if (hidden !== null) root.hiddenUpdates.push(update);
          markRootPending(root, update.lane);
          if (isSyncLane(update.lane)) needsPostCommitSyncFlush = true;
          entangleQueueTransition(root, queue, update.lane);
        }
      }
      markInterleaved(root, fiber, update.lane);
    }
    return flushedLanes;
  }

  function markInterleaved(root: R, fiber: F, lane: Lane): void {
    for (let parent = fiber.return; parent !== null; parent = parent.return) {
      const state = fiberActivityState(parent);
      if (state?.hiddenByAttempt === root.attemptId) {
        // This commit hid a Suspense primary: its forest keeps no lanes, and
        // its boundary already has any that must retry.
        if (lane === OffscreenLane) state.parkedOffscreen = true;
        return;
      }
    }
    markLanes(fiber, lane);
    scheduleParentPath(fiber, lane);
  }

  function resetRootWork(root: R): Lanes {
    root.wip = null;
    root.finishedWork = null;
    root.kept = null;
    root.results = null;
    root.renderLanes = NoLanes;
    root.coalescedReadyLanes = NoLanes;
    root.flags &= ~RootDeferredAttemptFlag;
    clearRootCallback(root);
    rollback(root.attempt);
    const flushedLanes = flushInterleaved(root);
    // Keep shell hydration active across render restarts until first commit;
    // selective Suspense/Activity scopes belong only to the discarded attempt.
    if (root.hydrationScope !== null && root.hydrationScope.kind !== "shell") {
      root.hydrationScope = null;
    }
    resetHydrationCursor(root);
    resetContextStack(root);
    root.uncaughtErrorInfo = null;
    return flushedLanes;
  }

  function resetHydrationCursor(root: R): void {
    root.hydrationParent = null;
    root.hydratingRawText = null;
    root.hydratingPortal = null;
    root.nextHydratableInstance = null;
  }

  function deactivateHydration(root: R): void {
    root.hydrationScope = null;
    resetHydrationCursor(root);
  }

  function handleThrownValue(root: R, node: F, error: unknown): F | null {
    const mismatch = error === HydrationMismatch;
    const suspended = isThenable(error);
    // The return chain is also the handler stack. Restore each provider as
    // we leave its scope, stopping before the boundary that handles the throw.
    // A boundary cannot catch its own render, or catch again in its fallback.
    for (let frame: F | null = node; frame !== null; frame = frame.return) {
      if (frame !== node && frame.boundaryState === null) {
        if (
          suspended
            ? frame.tag === SuspenseTag
            : !mismatch && frame.tag === ErrorBoundaryTag
        ) {
          if (shouldHydrateFiber(root, frame)) {
            // The discarded content may have claimed server nodes. The fallback
            // has to match the server HTML from where the boundary began.
            root.hydrationParent = nextHydrationParent(frame);
            root.nextHydratableInstance = frame.hydrationCursor!;
            // The server marks every Suspense boundary, and this one had no
            // marker to claim.
            if (suspended) throwHydrationMismatch(root, frame, "<Suspense>");
          }
          return suspended
            ? captureSuspenseBoundary(root, frame, error)
            : captureErrorBoundary(root, frame, error, node);
        }
      }
      if (frame === root.hydratingRawText) root.hydratingRawText = null;
      if (frame === root.hydratingPortal) root.hydratingPortal = null;
      // Only a throw that leaves a Suspense or Activity abandons its hydration.
      // After one that is caught inside, the rest still has to match the server
      // HTML.
      if (!mismatch && root.hydrationScope?.boundary === frame) {
        deactivateHydration(root);
      }
      if (
        frame.tag === ContextProviderTag &&
        root.contextStack[root.contextStack.length - 1]?.provider === frame
      ) {
        popContextProvider(frame, root);
      }
    }

    if (!suspended && !mismatch) {
      root.uncaughtErrorInfo = errorInfoFor(node, error);
    }
    throw error;
  }

  function completeUnit(root: R, node: F): F | null {
    let next: F | null = node;
    while (next !== null) {
      complete(root, next);
      countRebuildTime(root, next);
      if (next.sibling !== null) return next.sibling;
      next = next.return;
    }
    return null;
  }

  function begin(root: R, node: F): void {
    const tag = node.tag;
    const alternate = node.alternate;

    // Before bailouts and descendants: stable props may still need host work,
    // updates must commit parent-first, and host predicate errors must unwind.
    // A host that a suspended attempt left was never committed. It mounts with
    // all of its props, so there is nothing to update.
    if (alternate !== null && alternate.committedProps !== null) {
      if (tag === HostTag) {
        const flags = hostUpdateFlags(alternate, node.props);
        if (flags !== NoFlags) record(root.attempt, node, flags);
      } else if (
        tag === TextTag &&
        alternate.committedProps.nodeValue !== node.props.nodeValue
      ) {
        record(root.attempt, node, UpdateFlag);
      }
    }

    // Recorded before any path that can render descendants (including the
    // clone-and-descend bailout), so a capture always has a fresh watermark.
    if (tag === SuspenseTag || tag === ErrorBoundaryTag) {
      node.renderCheckpoint = renderCheckpoint(root.attempt);
      node.hydrationCursor = root.nextHydratableInstance;
    }

    if (alternate !== null && canBailout(node, alternate, root)) {
      let hasChildWork = includesSomeLane(node.childLanes, root.renderLanes);
      if (!hasChildWork) {
        hasChildWork = lazilyPropagateParentContextChanges(node, root);
      }

      if (!hasChildWork) {
        // The whole subtree is clean: adopt the committed children without
        // cloning and skip them entirely.
        node.flags |= AdoptedFlag;
        node.child = alternate.child;
        return;
      }

      // Descendants have work but this fiber does not: clone children and
      // descend without re-rendering, preserving child props identity.
      // Suspense always runs begin so hidden-primary retries are handled.
      if (tag !== SuspenseTag) {
        if (tag === ContextProviderTag) pushContextProvider(node, root);
        cloneChildFibers(root, node);
        return;
      }
    }

    const hasOwnWork = includesSomeLane(node.lanes, root.renderLanes);
    node.lanes &= ~root.renderLanes;

    if (tag === HostTag) {
      const type = node.type as string;
      const children = hostChildren(node.props);
      // Only a new host needs to know where it goes.
      const parent = node.stateNode === null ? hostParent(node) : null;
      const hoisted =
        isHoistedFiber(node) ||
        (parent !== null && resolveHoistedFiber(node, parent, root));
      let singleton = isSingletonFiber(node)
        ? (node.stateNode as Instance)
        : null;
      if (!hoisted && parent !== null) {
        singleton = host.resolveSingletonInstance?.(type, parent) ?? null;
        if (__DEV__ && singleton !== null) {
          requireHost(
            "Host singletons are",
            "acquireSingletonInstance",
            "releaseSingletonInstance",
          );
        }
      }

      if (__DEV__) {
        let ancestors: string[] | null = null;

        if (!hoisted && alternate === null && host.validateInstanceNesting) {
          ancestors = hostAncestorTypes(node);
          host.validateInstanceNesting(type, node.props, ancestors);
        }

        // Text that becomes Text fibers is validated by the TextTag branch.
        if (host.validateTextNesting && shouldUseHostTextContent(node, root)) {
          const textContent = hostTextContent(children);
          if (textContent !== null) {
            ancestors ??= hostAncestorTypes(node);
            ancestors.unshift(type);
            host.validateTextNesting(textContent, ancestors);
          }
        }
      }

      if (!hoisted && tryHydrateInstance(node, root)) {
        if (singleton === node.stateNode) node.flags |= SingletonStaticFlag;
        reconcileCurrentChildren(node, children, root);
        return;
      }

      if (!hoisted) {
        if (singleton !== null) {
          node.stateNode = singleton;
          node.flags |= SingletonStaticFlag;
        } else if (parent !== null) {
          node.stateNode = host.createInstance(type, node.props, parent);
        }
      }

      const nextChildren =
        children === null || shouldUseHostTextContent(node, root)
          ? null
          : children;
      if (nextChildren !== null || alternate?.child != null) {
        reconcileCurrentChildren(node, nextChildren, root);
      }
      return;
    }

    if (tag === TextTag) {
      if (
        __DEV__ &&
        (alternate === null ||
          alternate.props.nodeValue !== node.props.nodeValue)
      ) {
        host.validateTextNesting?.(
          String(node.props.nodeValue),
          hostAncestorTypes(node),
        );
      }
      if (tryHydrateText(node, root)) return;
      node.stateNode ??= host.createTextInstance(String(node.props.nodeValue));
      return;
    }

    if (tag === FunctionTag) {
      renderFunction(node, root);
      return;
    }

    switch (tag) {
      case ContextProviderTag:
        pushContextProvider(node, root);
        break;
      case RootTag: {
        const previous = node.memoizedState[0] as QueuedHook<FigNode>;
        const state = { ...previous };
        processHookQueue(root, node, state, previous);
        node.memoizedState = [state];
        node.props.children = state.memoizedState;
        break;
      }
      case SuspenseTag:
        beginSuspense(root, node, hasOwnWork);
        return;
      case ErrorBoundaryTag:
        beginErrorBoundary(root, node);
        return;
      case ActivityTag: {
        const hidden = activityHidden(node.props);
        const state = ensureFiberActivityState(node);
        if (node.type !== null) beginActivity(root, node, hidden, state);
        else beginHiddenBoundary(root, node, hidden, state);
        return;
      }
      case PortalTag:
        // The server skips portals, so this one renders as a new tree.
        if (root.hydrationScope !== null) {
          root.hydratingPortal ??= node;
          if (node.alternate === null) node.flags |= PlacementFlag;
        }
        break;
      case ViewTransitionTag:
        beginViewTransition(root, node);
        return;
      case ThenableTag:
        reconcileCurrentChildren(
          node,
          readThenable(node.props.thenable as PromiseLike<AwaitedFigNode>),
          root,
        );
        return;
    }

    reconcileCurrentChildren(node, node.props.children, root);
  }

  function beginViewTransition(root: R, node: F): void {
    if (__DEV__) {
      const name = (node.props as ViewTransitionProps).name;
      if (name === "none" || name === "") {
        throw new Error(
          `<ViewTransition> received the reserved name "${name}". ` +
            '"none" disables the browser feature and "" is not a valid ' +
            'view-transition-name; use "auto" or omit the prop for a ' +
            "generated name.",
        );
      }
      if (
        commitCoordinator?.viewTransitions !== true &&
        !didWarnMissingViewTransitionCoordinator
      ) {
        didWarnMissingViewTransitionCoordinator = true;
        const coordinatorDescription =
          commitCoordinator === null
            ? "this renderer has no commit coordinator with View Transition support"
            : `the installed commit coordinator "${commitCoordinator.name}" does not provide View Transition support`;
        console.error(
          `A <ViewTransition> rendered, but ${coordinatorDescription}. ` +
            "Install View Transition support for this renderer. Fig DOM " +
            "applications can call enableViewTransitions() from " +
            '"@bgub/fig-dom/view-transitions".',
        );
      }
    }
    node.stateNode ??= { autoName: null };
    reconcileCurrentChildren(node, node.props.children, root);
  }

  function beginActivity(
    root: R,
    node: F,
    hidden: boolean,
    state: ActivityState<Instance>,
  ): void {
    if (state.dehydrated === null && tryDehydrateBoundary(root, node, state)) {
      // Server-hidden content stays dehydrated. If the client wants it visible,
      // leave work for a render after this one commits.
      if (!hidden) node.lanes |= DefaultLane;
      return;
    }

    if (state.dehydrated !== null) {
      if (hidden) return;
      if (!state.dehydrated.forceClientRender) {
        enterHydrationScope(
          root,
          { kind: "activity", boundary: node, state: state.dehydrated },
          activityHydrationHost.getFirstActivityHydratable(
            state.dehydrated.boundary,
          ),
        );
      }
      node.flags |= HydrationFlag | VisibilityFlag;
      reconcile(node, node.props.children, null, false, root);
      return;
    }

    beginHiddenBoundary(root, node, hidden, state);
  }

  function beginHiddenBoundary(
    root: R,
    node: F,
    hidden: boolean,
    state: ActivityState<Instance>,
  ): void {
    const hiddenPrimaryChild = node.hiddenPrimaryChild;
    const previousHidden = activityHidden(node.alternate?.props ?? {});

    // Only a commit sets the state, so an Activity that a suspended attempt left
    // hidden still has to be hidden for the first time.
    if (
      hidden ? !state.hidden : previousHidden || hiddenPrimaryChild !== null
    ) {
      node.flags |= VisibilityFlag;
      root.fullChildren = true;
    }

    // A reveal with pending offscreen work expands the render lanes so the
    // revealed subtree commits already up to date. Offscreen work skipped by
    // earlier bailouts is re-marked pending after commit.
    if (!hidden && previousHidden) {
      if (
        (includesSomeLane(node.childLanes, OffscreenLane) ||
          state.parkedOffscreen) &&
        !includesSomeLane(root.renderLanes, OffscreenLane)
      ) {
        root.renderLanes |= OffscreenLane;
        root.results = null;
      }
      // Deferred effects and parked hook updates (including committed hidden
      // Suspense primaries) can live below otherwise unchanged wrapper
      // components. Mark the committed hidden subtree so reveal traversal does
      // not adopt those wrappers and skip work underneath them.
      markSubtreeLanes(node.alternate!.child, root.renderLanes);
    }

    reconcile(
      node,
      node.props.children,
      hiddenPrimaryChild ?? node.alternate?.child ?? null,
      hiddenPrimaryChild !== null && node.alternate === null,
      root,
    );
    node.hiddenPrimaryChild = null;
  }

  function prepareToHydrateRoot(root: R): void {
    if (root.hydrationScope?.kind !== "shell") return;

    root.hydrationParent = root.finishedWork;
    root.nextHydratableInstance = hydrationHost.getFirstHydratableChild(
      root.container,
    );
  }

  function tryHydrateInstance(node: F, root: R): boolean {
    if (!shouldHydrateFiber(root, node)) return false;

    const hydratable = root.nextHydratableInstance;
    const type = String(node.type);

    if (
      hydratable === null ||
      !hydrationHost.canHydrateInstance(hydratable, type, node.props)
    ) {
      throwHydrationMismatch(root, node, `<${type}>`);
    }

    node.stateNode = hydratable as Instance;
    record(root.attempt, node, UpdateFlag | HydrationFlag);
    root.hydrationParent = node;
    if (
      !hasUnsafeHTML(node.props) &&
      host.canHydrateRawText?.(hydratable as Instance, null) === true
    ) {
      root.hydratingRawText = node;
      root.nextHydratableInstance = null;
    } else {
      root.nextHydratableInstance = hydrationHost.getFirstHydratableChild(
        hydratable as Instance,
        node.props,
      );
    }

    return true;
  }

  function tryHydrateText(node: F, root: R): boolean {
    if (!shouldHydrateFiber(root, node)) return false;

    const hydratable = root.nextHydratableInstance;
    const text = String(node.props.nodeValue);
    const suppressHydrationWarning =
      (node.return?.tag === HostTag &&
        node.return.props.suppressHydrationWarning === true) ||
      (root.hydrationScope?.kind === "suspense" &&
        root.hydrationScope.state.wasPending);

    if (
      hydratable === null ||
      !hydrationHost.canHydrateTextInstance(
        hydratable,
        text,
        suppressHydrationWarning,
      )
    ) {
      throwHydrationMismatch(root, node, "text");
    }

    node.stateNode = hydratable as TextInstance;
    record(root.attempt, node, UpdateFlag);
    root.nextHydratableInstance =
      hydrationHost.getNextHydratableSibling(hydratable);

    return true;
  }

  // Whether the server rendered this part of the tree too.
  function isHydrating(root: R): boolean {
    return root.hydrationScope !== null && root.hydratingPortal === null;
  }

  function shouldHydrateFiber(root: R, node: F): boolean {
    return (
      isHydrating(root) &&
      root.hydratingRawText === null &&
      node.alternate === null &&
      node.stateNode === null &&
      !insideHydrationExemptHost(node)
    );
  }

  // A fresh host that rendered during hydration without claiming a DOM node
  // (its instance was created out-of-band) renders its subtree fresh, so
  // descendants must not consume the outer hydration cursor. The walk stops
  // at the nearest host ancestor, or at any cloned fiber: hydration only
  // occurs in fully fresh subtrees.
  function insideHydrationExemptHost(node: F): boolean {
    for (
      let parent = node.return;
      parent !== null && parent.alternate === null;
      parent = parent.return
    ) {
      if (parent.tag !== HostTag) continue;
      return hydrationBypassedHost(parent);
    }

    return false;
  }

  function completeHydration(root: R, node: F): void {
    const scope = root.hydrationScope;
    if (scope === null) return;

    if (scope.boundary === node) {
      if (scope.kind === "suspense") {
        const boundary = scope.state.boundary;
        if (
          boundary.status === "completed" &&
          !boundary.forceClientRender &&
          root.nextHydratableInstance !== boundary.end
        ) {
          throwHydrationMismatch(
            root,
            node,
            undefined,
            " in Suspense",
            boundary.id ?? undefined,
          );
        }
      } else if (root.nextHydratableInstance !== null) {
        throwHydrationMismatch(root, node, undefined, " in Activity");
      }
      deactivateHydration(root);
      return;
    }

    if (root.hydratingPortal === node) root.hydratingPortal = null;
    if (root.hydrationParent !== node) return;

    if (root.hydratingRawText === node) {
      root.hydratingRawText = null;
      const text = collectRawText(node.child);
      const suppress =
        node.props.suppressHydrationWarning === true ||
        (scope.kind === "suspense" && scope.state.wasPending);
      const instance = node.stateNode as Instance;
      if (text === null || !host.canHydrateRawText!(instance, text, suppress)) {
        throwHydrationMismatch(root, node, "text");
      }
      const single =
        node.child !== null &&
        node.child.tag === TextTag &&
        node.child.sibling === null
          ? node.child
          : null;
      const first =
        single !== null
          ? hydrationHost.getFirstHydratableChild(instance)
          : null;
      if (
        single !== null &&
        first !== null &&
        hydrationHost.getNextHydratableSibling(first) === null &&
        hydrationHost.canHydrateTextInstance(first, text, true)
      ) {
        single.stateNode = first as TextInstance;
        single.flags &= ~PlacementFlag;
        record(root.attempt, single, UpdateFlag);
      } else {
        node.flags |= TextContentFlag;
      }
    } else if (
      root.nextHydratableInstance !== null &&
      !(
        node.tag === HostTag &&
        host.canRetainHydrationTail?.(node.stateNode as Instance) === true
      )
    ) {
      throwHydrationMismatch(root, node);
    }

    root.hydrationParent = nextHydrationParent(node.return);
    root.nextHydratableInstance =
      node.tag === HostTag
        ? hydrationHost.getNextHydratableSibling(node.stateNode as Instance)
        : null;
  }

  function collectRawText(node: F | null): string | null {
    let text = "";
    for (let child = node; child !== null; child = child.sibling) {
      if (child.tag === TextTag) {
        text += String(child.props.nodeValue);
      } else if (
        child.tag === HostTag ||
        child.tag === SuspenseTag ||
        child.tag === ActivityTag
      ) {
        return null;
      } else if (child.tag !== PortalTag) {
        const nested = collectRawText(child.child);
        if (nested === null) return null;
        text += nested;
      }
    }
    return text;
  }

  function nextHydrationParent(node: F | null): F | null {
    for (let parent = node; parent !== null; parent = parent.return) {
      if (
        parent.tag === RootTag ||
        parent.tag === HostTag ||
        (parent.flags & HydrationFlag) !== 0
      ) {
        return parent;
      }
    }

    return null;
  }

  // Development-only check that a renderer implements every host method a
  // feature needs. Production trusts the host config.
  function requireHost(
    feature: string,
    ...methods: (keyof HostConfig<Container, Instance, TextInstance>)[]
  ): void {
    for (const method of methods) {
      if (host[method] === undefined) {
        throw new Error(
          `${feature} not supported by this renderer: missing ${method}.`,
        );
      }
    }
  }

  // The message and the recoverable-error fields derive from two facts: what
  // was expected (`<div>`/"text"; undefined means an unexpected extra node)
  // and whether the hydration cursor was empty: at null, or at the end marker of
  // the Suspense boundary that is hydrating.
  function throwHydrationMismatch(
    root: R,
    node: F,
    expected?: string,
    where = "",
    boundaryId?: string,
  ): never {
    const next = root.nextHydratableInstance;
    const scope = root.hydrationScope;
    const nothing =
      next === null ||
      (scope?.kind === "suspense" && next === scope.state.boundary.end);
    const message =
      expected === undefined
        ? `found an extra DOM node${where}`
        : nothing
          ? `expected ${expected}, but found no DOM node`
          : `expected ${expected}`;
    const error = new Error(`Hydration mismatch: ${message}.`);
    queueRecoverableError(root, node, error, {
      actual:
        expected === undefined
          ? "extra DOM node"
          : nothing
            ? "nothing"
            : "different DOM node",
      boundaryId,
      expected,
      recovery: "root",
      source: "hydration",
    });
    throw HydrationMismatch;
  }

  function canBailout(node: F, alternate: F, root: R): boolean {
    return (
      (node.flags & PlacementFlag) === 0 &&
      node.props === alternate.memoizedProps &&
      !includesSomeLane(node.lanes, root.renderLanes) &&
      !contextDependenciesChanged(node, root)
    );
  }

  function contextDependenciesChanged(node: F, root: R): boolean {
    const dependencies = node.contextDependencies;
    if (dependencies === null) return false;

    for (const dependency of dependencies) {
      if (
        !Object.is(
          currentContextValue(root, dependency.context),
          dependency.memoizedValue,
        )
      ) {
        return true;
      }
    }

    return false;
  }

  function currentContextValue(root: R, context: FigContext<unknown>): unknown {
    return root.contextValues.has(context)
      ? root.contextValues.get(context)
      : context.defaultValue;
  }

  function shouldUseHostTextContent(node: F, root: R): boolean {
    return (
      host.setTextContent !== undefined &&
      // A host in a portal, or one created out-of-band during hydration
      // (hoisted instance), renders fresh: its text must replace any server
      // content wholesale rather than match against it.
      (!isHydrating(root) || hydrationBypassedHost(node)) &&
      // Hydration adopted the text as a child fiber (it had to match the
      // server's text node); keep that shape on re-renders. Collapsing to
      // textContent would delete the adopted fiber and rewrite identical
      // text — flag noise that reads as a real mutation (and made view
      // transitions animate the first post-hydration commit).
      !adoptedSingleTextChild(node) &&
      hostTextContent(node.props.children) !== null
    );
  }

  function adoptedSingleTextChild(node: F): boolean {
    const child = node.alternate?.child ?? node.child;
    return child !== null && child.tag === TextTag && child.sibling === null;
  }

  function hydrationBypassedHost(node: F): boolean {
    return (
      node.alternate === null &&
      node.stateNode !== null &&
      (node.flags & HydrationFlag) === 0
    );
  }

  function resolveHoistedFiber(
    node: F,
    parent: Parent<Container, Instance>,
    root: R,
  ): boolean {
    const instance =
      host.resolveHoistedInstance?.(String(node.type), node.props, parent) ??
      null;
    if (instance === null) return false;

    if (__DEV__) {
      requireHost(
        "Hoisted assets are",
        "commitHoistedInstance",
        "removeHoistedInstance",
        "updateHoistedInstance",
      );
    }
    // The resource lives out-of-band, so leave the hydration cursor for the
    // next ordinary sibling and route acquisition through placement commit.
    if (shouldHydrateFiber(root, node)) node.flags |= PlacementFlag;
    node.stateNode = instance;
    node.flags |= HoistedStaticFlag | OutOfBandStaticFlag;
    return true;
  }

  function isHoistedFiber(node: F): boolean {
    return (node.flags & HoistedStaticFlag) !== 0;
  }

  function renderFunction(node: F, root: R): void {
    // Hot reload: run the latest version of this component's family and flag
    // whether this committed fiber swapped implementations so memos/effects
    // invalidate once. In production the whole block strips out.
    if (__DEV__ && hasRefreshHandler())
      node.type = resolveLatestType(node.type) as F["type"];
    const result = reuseResult(node, root);
    if (result !== null) {
      root.kept?.add(node);
      reconcileCurrentChildren(node, result.children, root);
      return;
    }
    if (__DEV__)
      renderingRefreshedFiber =
        node.alternate !== null && node.type !== node.alternate.type;
    prepareHookRender(node, root);

    const previousDispatcher = setCurrentDispatcher(dispatcher);
    const previousDataStore = setCurrentDataStore(root.dataStore);
    try {
      if (__DEV__) {
        // Strict shadow pass: invoke the component once and discard every
        // trace so impure renders surface in development. Skipping
        // reconciliation keeps the pass free of child and deletion effects.
        const nextClientIdBefore = root.nextClientId;
        const checkpoint = renderCheckpoint(root.attempt);
        const flags = node.flags;
        const shadowResult = (node.type as Component)(node.props);
        // Discarded promise children can still reject. Observe them without
        // comparing identities: mount-time useMemo intentionally recomputes
        // between the passes, while the committed result owns rendering.
        observeDiscardedPromiseChildren(shadowResult);
        if (hookIndex < currentHooks.length) {
          throw hookOrderError("fewer");
        }
        // Client ids are attempt-scoped during the strict shadow pass: the
        // real invocation must observe the same allocation sequence.
        root.nextClientId = nextClientIdBefore;
        // Discard queue acknowledgements along with reads and effects.
        rollback(root.attempt, checkpoint);
        node.flags = flags;
        prepareHookRender(node, root);
        node.effects = null;
      }
      const rendered = (node.type as Component)(node.props);
      if (hookIndex < currentHooks.length) {
        throw hookOrderError("fewer");
      }
      node.memoizedState = wipHooks ?? (hookIndex > 0 ? currentHooks : NoHooks);
      if (root.results !== null) {
        const earlier = findResult(root.results, node.alternate ?? node.props);
        if (earlier !== undefined && earlier.attemptId !== root.attemptId)
          compareElements(root.results, earlier.children, rendered);
        saveResult(root.results[0], node, root, rendered);
      }
      reconcileCurrentChildren(node, rendered, root);
    } finally {
      if (__DEV__) renderingRefreshedFiber = false;
      node.memoizedState = wipHooks ?? (hookIndex > 0 ? currentHooks : NoHooks);
      setCurrentDataStore(previousDataStore);
      setCurrentDispatcher(previousDispatcher);
      renderingFiber = null;
      renderingRoot = null;
      currentHooks = NoHooks;
      wipHooks = null;
      hookIndex = 0;
      localIdCounter = 0;
      renderingData = null;
    }
  }

  // Urgent renders do not yield, so they keep no results. Offscreen renders keep
  // none because what a hidden component reads depends on the pending batches of
  // visible lanes. An attempt for more transitions than an earlier one can use
  // its results as well: a component with work in the others has none.
  function resultsFor(root: R, lanes: Lanes): ComponentResults[] | null {
    if (
      isSyncLane(getHighestPriorityLane(lanes)) ||
      includesSomeLane(lanes, OffscreenLane)
    )
      return null;
    const { savedResults } = root;
    let own = savedResults.get(lanes);
    if (own === undefined)
      savedResults.set(
        lanes,
        (own = { results: new WeakMap(), furthest: 0, stalled: false }),
      );
    const results = [own.results];
    if (savedResults.size > 1 && includesOnlyTransitions(lanes)) {
      for (const [savedLanes, saved] of savedResults) {
        if (saved !== own && (savedLanes & ~lanes) === NoLanes)
          results.push(saved.results);
      }
    }
    return results;
  }

  function saveResult(
    results: ComponentResults,
    node: F,
    root: R,
    children: FigNode,
  ): void {
    const { alternate } = node;
    if (
      // It skipped updates or scheduled more work.
      node.lanes !== NoLanes ||
      // Server snapshots and ids belong to hydration.
      root.hydrationScope !== null ||
      // Hiding drops optimistic updates without a trace.
      node.memoizedState.some(hasOptimisticUpdate)
    )
      return;
    const result: ComponentResult = {
      attemptId: root.attemptId,
      type: node.type,
      props: node.props,
      previousProps: alternate && alternate.props,
      previousHooks: alternate && alternate.memoizedState,
      hooks: node.memoizedState,
      contexts: node.contextDependencies,
      data: renderingData,
      flags: node.flags & HookFlags,
      effects: node.effects,
      children,
    };
    results.set(node.props, result);
    if (alternate !== null) results.set(alternate, result);
  }

  function findResult(
    saved: ComponentResults[],
    key: object,
  ): ComponentResult | undefined {
    for (const results of saved) {
      const result = results.get(key);
      if (result !== undefined) return result;
    }
    return undefined;
  }

  // A component that runs again makes new elements. This lets the components
  // among them find their earlier results: one with equal props takes it, and
  // otherwise its own elements are compared once it has run. Without results it
  // only tells whether they are equal.
  function compareElements(
    saved: ComponentResults[] | null,
    previous: FigNode,
    next: FigNode,
    depth = 0,
  ): boolean {
    if (Object.is(previous, next)) return true;
    // Taking an equal element for a new one only costs time.
    if (depth > 500) return false;
    if (Array.isArray(previous) && Array.isArray(next)) {
      let equal = previous.length === next.length;
      let keyed: Map<Key | null, FigNode> | undefined;
      // Unlike the array methods, this does not skip holes.
      for (let index = 0; index < next.length; index += 1) {
        if (saved === null && !equal) return false;
        const key = elementKey(next[index]);
        let earlier = previous[index];
        if (key !== null && key !== elementKey(earlier)) {
          keyed ??= new Map(
            Array.from(previous, (item) => [elementKey(item), item]),
          );
          earlier = keyed.get(key);
          equal = false;
        }
        if (!compareElements(saved, earlier, next[index], depth + 1))
          equal = false;
      }
      return equal;
    }
    if (
      !isValidElement(previous) ||
      !isValidElement(next) ||
      previous.type !== next.type ||
      previous.key !== next.key
    )
      return false;

    const { props } = next;
    const previousProps = previous.props;
    if (previousProps === props) return true;
    const names = Reflect.ownKeys(props) as string[];
    const isComponent = tagFor(next) === FunctionTag;
    let equal =
      names.length === Reflect.ownKeys(previousProps).length &&
      names.every(
        (name) =>
          Object.hasOwn(previousProps, name) &&
          (name === "children" || Object.is(previousProps[name], props[name])),
      ) &&
      // Another decode of a payload brings its own assets.
      elementDelivery.get(previousProps) === elementDelivery.get(props);
    // What a component does with its children shows once it has run. If it keeps
    // its result, that still has the previous ones.
    if (equal || (!isComponent && saved !== null))
      equal =
        compareElements(
          isComponent ? null : saved,
          previousProps.children,
          props.children,
          depth + 1,
        ) && equal;
    if (isComponent && saved !== null) {
      const earlier = findResult(saved, previousProps);
      if (earlier !== undefined) {
        // It may still be from before other props that did not get rendered.
        if (equal && earlier.props === previousProps) earlier.props = props;
        saved[0].set(props, earlier);
      }
    }
    return equal;
  }

  // Gives the fiber the result of an earlier attempt if nothing it read has
  // changed. A hook with a new input needs a check here or in hookChanged.
  function reuseResult(node: F, root: R): ComponentResult | null {
    if (root.results === null || root.hydrationScope !== null) return null;
    const { alternate } = node;
    const result = findResult(root.results, alternate ?? node.props);
    if (
      result === undefined ||
      result.attemptId === root.attemptId ||
      result.type !== node.type ||
      result.props !== node.props ||
      // A commit in between rendered it again, so do not go back.
      result.previousProps !== (alternate && alternate.props) ||
      result.previousHooks !== (alternate && alternate.memoizedState) ||
      result.contexts?.some(
        ({ context, memoizedValue }) =>
          !Object.is(currentContextValue(root, context), memoizedValue),
      ) ||
      result.hooks.some((hook) => hookChanged(hook, result.effects)) ||
      (result.data !== null && !readSameData(node, root, result.data))
    )
      return null;

    result.attemptId = root.attemptId;
    node.memoizedState = result.hooks;
    node.contextDependencies = result.contexts;
    node.effects = result.effects;
    if (hasDataReads) record(root.attempt, node, DataDependencyFlag);
    if (result.flags !== NoFlags) record(root.attempt, node, result.flags);
    for (const [index, hook] of result.hooks.entries()) {
      if (hook.kind === ExternalStoreHook)
        observeStore(root.attempt, node, hook.memoizedState);
      if (alternate === null) {
        // The fiber that first rendered this component never mounted.
        const { queue } = hook as Partial<QueuedHook | OptimisticHookNode>;
        if (queue !== undefined) queue.owner = node;
      } else if (isQueuedHook(hook)) {
        // It has none if it suspended before it ever committed.
        const previous = alternate.memoizedState[index] as
          | QueuedHook
          | undefined;
        if (previous !== undefined && previous !== hook)
          recordQueuedHook(root.attempt, hook, previous);
      }
    }
    if (alternate === null)
      for (const effect of result.effects ?? [])
        effect.owner = node as Fiber<unknown, unknown, unknown>;
    return result;
  }

  function hasOptimisticUpdate(hook: Hook): boolean {
    return (
      hook.kind === OptimisticHook &&
      (hook as OptimisticHookNode).queue.entries.length !== 0
    );
  }

  function hookChanged(hook: Hook, effects: Effect[] | null): boolean {
    if (isQueuedHook(hook)) {
      const { offset, pending } = hook.queue;
      return hook.readThrough !== offset + (pending?.length ?? 0);
    }
    if (hook.kind === ExternalStoreHook)
      return snapshotChanged(hook.memoizedState);
    if (hasOptimisticUpdate(hook)) return true;
    if (!isEffectHook(hook.kind)) return false;
    // Hiding stops the effects that this render left running.
    const effect: Effect = hook.memoizedState;
    return (
      effect.instance.controller?.signal.aborted !== false &&
      !effects?.includes(effect)
    );
  }

  // Reads through the store again, which also holds and revalidates entries.
  function readSameData(node: F, root: R, data: DataRead[]): boolean {
    const checkpoint = renderCheckpoint(root.attempt);
    const reads = dataReads(root.attempt, node);
    try {
      const same = root.dataStore.run(() =>
        data.every(({ resource, args, value }) =>
          Object.is(root.dataStore.readData(resource, args, reads), value),
        ),
      );
      if (same) return true;
    } catch {
      // The component reads it again and throws the same error.
    }
    rollback(root.attempt, checkpoint);
    return false;
  }

  function prepareHookRender(node: F, root: R): void {
    renderingFiber = node;
    renderingRoot = root;
    currentHooks = node.alternate?.memoizedState ?? NoHooks;
    wipHooks = null;
    hookIndex = 0;
    localIdCounter = 0;
    renderingData = null;
    node.memoizedState = NoHooks;
    node.contextDependencies = null;
    node.flags &= ~LiveHookStaticFlag;
    if (hasDataReads) record(root.attempt, node, DataDependencyFlag);
  }

  function beginSuspense(root: R, node: F, hasOwnWork: boolean): void {
    const previousSuspenseState = fiberSuspenseState(node.alternate);

    node.boundaryState = null;

    if (previousSuspenseState?.kind === "dehydrated" && !hasOwnWork) {
      node.boundaryState = previousSuspenseState;
      return;
    }
    // A boundary that took over suspended reads drops them when it renders
    // again; it holds whatever its new attempt suspends on, if anything.
    if (hasDataReads) record(root.attempt, node, DataDependencyFlag);

    if (previousSuspenseState?.kind === "dehydrated") {
      hydrateDehydratedSuspenseBoundary(root, node, previousSuspenseState);
      return;
    }

    if (tryDehydrateBoundary(root, node)) return;

    const currentPrimary = suspensePrimaryFiber(node.alternate);
    // An uncommitted primary has discarded read observations and subscription
    // work to rebuild, so it cannot adopt completed child output. A committed
    // hidden primary receives the same marking during its Activity reveal walk.
    if (previousSuspenseState !== null && currentPrimary === null) {
      markSubtreeLanes(previousSuspenseState.primaryChild, root.renderLanes);
    }
    node.child = suspensePrimaryWorkInProgress(
      node,
      currentPrimary,
      "visible",
      previousSuspenseState?.primaryChild,
    );
    if (previousSuspenseState !== null)
      appendDeletions(root, node, suspenseFallbackFiber(node.alternate));
  }

  function markSubtreeLanes(node: F | null, lanes: Lanes): void {
    for (let child = node; child !== null; child = child.sibling) {
      child.lanes |= lanes;
      child.childLanes |= lanes;
      markSubtreeLanes(child.child, lanes);
    }
  }

  function suspensePrimaryWorkInProgress(
    boundary: F,
    currentPrimary: F | null,
    mode: "visible" | "hidden",
    capturedPrimary: F | null = null,
  ): F {
    const props: Props = { mode, children: boundary.props.children };

    const primary: F =
      currentPrimary === null
        ? createFiber(ActivityTag, null, null, props)
        : createWorkInProgress(currentPrimary, props);

    primary.hiddenPrimaryChild = capturedPrimary;
    primary.index = 0;
    primary.return = boundary;
    primary.sibling = null;
    return primary;
  }

  function suspenseFallbackWorkInProgress(
    boundary: F,
    currentFallback: F | null,
    index: number,
  ): F {
    const props: Props = { children: boundary.props.fallback };
    const fallback: F =
      currentFallback === null
        ? createFiber(FragmentTag, null, null, props)
        : createWorkInProgress(currentFallback, props);

    fallback.index = index;
    fallback.return = boundary;
    fallback.sibling = null;
    if (currentFallback === null) fallback.flags |= PlacementFlag;
    return fallback;
  }

  function suspensePrimaryFiber(node: F | null | undefined): F | null {
    const child = node?.child ?? null;
    return child?.tag === ActivityTag && child.type === null ? child : null;
  }

  function suspenseFallbackFiber(node: F | null | undefined): F | null {
    const primary = suspensePrimaryFiber(node);
    return primary === null ? (node?.child ?? null) : primary.sibling;
  }

  function tryDehydrateBoundary(
    root: R,
    node: F,
    activity?: ActivityState<Instance>,
  ): boolean {
    const next = root.nextHydratableInstance;
    if (next === null || !shouldHydrateFiber(root, node)) return false;
    let end: HostNode<Instance, TextInstance>;
    if (activity !== undefined) {
      if (host.getActivityBoundary === undefined) return false;
      // A hidden Activity starts with its own template. A visible one may have no
      // markup, and then reaches a template that belongs to a later Activity.
      const boundary = host.getActivityBoundary(
        next,
        activityHidden(node.props)
          ? null
          : fiberPath(node, root.hydrationParent),
      );
      if (boundary === null) return false;
      if (__DEV__) {
        requireHost(
          "Activity hydration is",
          "getFirstActivityHydratable",
          "commitHydratedActivityBoundary",
        );
      }
      activity.dehydrated = { boundary, idPath: hydrationIdPath(root, node) };
      end = boundary;
    } else {
      const boundary = host.getSuspenseBoundary?.(next);
      if (boundary == null) return false;
      node.boundaryState = {
        boundary,
        idPath: hydrationIdPath(root, node),
        kind: "dehydrated",
        retrySuppressed: false,
        wasPending: boundary.status === "pending",
      };
      end = boundary.end;
    }
    root.nextHydratableInstance = hydrationHost.getNextHydratableSibling(end);
    return true;
  }

  function hydrateDehydratedSuspenseBoundary(
    root: R,
    node: F,
    state: DehydratedSuspenseState<Instance, TextInstance>,
  ): void {
    const boundary = state.boundary;

    if (!boundary.forceClientRender) {
      if (boundary.status === "completed") {
        // An empty boundary starts at its end marker, where every other one stops.
        enterHydrationScope(
          root,
          { kind: "suspense", boundary: node, state },
          hydrationHost.getNextHydratableSibling(boundary.start),
        );
      } else if (boundary.status === "pending") {
        node.boundaryState = state;
        return;
      }
    }

    if (boundary.status === "client-rendered") {
      queueClientRenderedSuspenseError(root, node, boundary);
    }

    node.boundaryState = null;
    node.flags |= HydrationFlag;
    node.child = suspensePrimaryWorkInProgress(node, null, "visible");
  }

  function queueClientRenderedSuspenseError(
    root: R,
    node: F,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): void {
    const boundaryError = boundary.error;
    const error = new Error(
      boundaryError?.message ??
        "The server could not finish this Suspense boundary. Switched to client rendering.",
    );
    if (boundaryError?.digest !== undefined) {
      (error as Error & { digest?: string }).digest = boundaryError.digest;
    }
    queueRecoverableError(root, node, error, {
      boundaryId: boundary.id ?? undefined,
      digest: boundaryError?.digest,
      recovery: "suspense",
      source: "server",
    });
  }

  function enterHydrationScope(
    root: R,
    scope: Extract<
      HydrationScope<Container, Instance, TextInstance>,
      { boundary: F }
    >,
    firstHydratable: HostNode<Instance, TextInstance> | null,
  ): void {
    resetHydrationCursor(root);
    root.hydrationScope = scope;
    root.hydrationParent = scope.boundary;
    root.nextHydratableInstance = firstHydratable;
  }

  function beginErrorBoundary(root: R, node: F): void {
    const previousErrorState =
      __DEV__ &&
      node.alternate !== null &&
      refreshResetErrorBoundaries!.get(root)?.has(node.alternate) === true
        ? null
        : fiberErrorBoundaryState(node.alternate);

    node.boundaryState = previousErrorState;

    reconcileCurrentChildren(
      node,
      previousErrorState === null
        ? node.props.children
        : errorBoundaryFallback(node, previousErrorState),
      root,
    );
  }

  function errorBoundaryFallback(node: F, state: ErrorBoundaryState): FigNode {
    const fallback = node.props.fallback as ErrorBoundaryProps["fallback"];
    return typeof fallback === "function" && !isThenable(fallback)
      ? fallback(state.error, state.info)
      : (fallback as FigNode);
  }

  function updateStateHook<S>(
    initialState: S | (() => S),
  ): [S, StateSetter<S>] {
    const hook = updateQueuedHook(StateHook, initialState);
    const queue = hook.queue;
    queue.dispatch ??= createStateSetter(queue);
    return [hook.memoizedState, queue.dispatch];
  }

  // Only mount captures a queue. Updates reuse this closure.
  function createStateSetter<S>(queue: HookQueue<S>): StateSetter<S> {
    return (action) => {
      if (renderingFiber !== null) {
        throw new Error(
          "State updates are not allowed while rendering a component.",
        );
      }
      scheduleHookUpdate(queue, action, requestUpdateLane());
    };
  }

  function updateOptimisticHook<S>(value: S): [S, StateSetter<S>] {
    const oldHook = readOldHook(OptimisticHook) as OptimisticHookNode<S> | null;
    const fiber = renderingFiber!;
    const root = renderingRoot!;
    // Even an idle, reused hook owns listeners after its setter runs.
    record(root.attempt, fiber, LiveHookStaticFlag);
    const queue =
      oldHook?.queue ?? createOptimisticQueue<S>(permanentOf(fiber));

    // Retire only on the candidate. A suspended or abandoned attempt must
    // leave the shared entries available to intervening urgent renders.
    let retired: Set<ActiveTransitionScope> | null = null;
    for (const { scope, action } of queue.entries) {
      if (scope.signal.aborted) {
        if (
          scope.cancelled ||
          includesSomeLane(root.renderLanes, scope.lane) ||
          !includesSomeLane(root.pendingLanes | root.suspendedLanes, scope.lane)
        ) {
          (retired ??= new Set()).add(scope);
          continue;
        }
        fiber.lanes |= scope.lane;
      }
      value = applyStateUpdate(value, action);
    }

    if (
      oldHook !== null &&
      retired === null &&
      Object.is(oldHook.memoizedState, value)
    ) {
      keepOldHook(oldHook);
    } else {
      const hook: OptimisticHookNode<S> = {
        kind: OptimisticHook,
        memoizedState: value,
        queue,
        retired,
      };
      writeHook(hook);
    }
    return [value, queue.dispatch];
  }

  function createOptimisticQueue<S>(fiber: F): OptimisticQueue<S> {
    const queue: OptimisticQueue<S> = {
      owner: fiber,
      entries: [],
      live: false,
      listeners: null,
      dispatch(action) {
        if (renderingFiber !== null) {
          throw new Error(
            "State updates are not allowed while rendering a component.",
          );
        }
        checkUpdatePhase();
        const scope = currentTransitionScope;
        if (scope === null) {
          if (__DEV__) {
            throw new Error(
              "Optimistic state updates must occur inside a transition or action.",
            );
          }
          return;
        }
        if (!queue.live || scope.signal.aborted) return;
        const listeners = (queue.listeners ??= new Map());

        queue.entries.push({ scope, action });
        if (!listeners.has(scope)) {
          const onAbort = () => {
            listeners.delete(scope);
            const lane = scope.cancelled ? DefaultLane : scope.lane;
            // A retained Suspense primary must retry on the settling lane
            // even when the optimistic value's promise never resolves.
            scheduleFiber(queue.owner as F, lane);
          };
          listeners.set(scope, onAbort);
          scope.signal.addEventListener("abort", onAbort, { once: true });
        }
        const owner = queue.owner as F;
        scheduleFiber(owner, hiddenSubtreeLane(owner, SyncLane));
      },
    };
    return queue;
  }

  function updateActionStateHook<S, Args extends unknown[]>(
    action: ActionStateAction<S, Args>,
    initialState: S,
  ): [S, ActionStateRunner<Args>, boolean] {
    const hook = updateQueuedHook(ActionStateHook, () =>
      createActionState(action, initialState),
    ) as ActionHook<S, Args>;
    const queue = hook.queue;
    record(renderingRoot!.attempt, renderingFiber!, LiveHookStaticFlag);
    const instance = hook.memoizedState.instance;
    // Callback identity belongs to the candidate, outside replayable queue
    // state. Only publication updates the shared runner.
    hook.action = action;

    if (instance.runner === null) {
      instance.runner = (...args: Args) => {
        if (renderingFiber !== null) {
          throw new Error(
            "Action state updates are not allowed during render.",
          );
        }

        // Last-run-wins: a new run aborts and retires the previous one,
        // releasing its pending slot now (on DefaultLane — the retired run's
        // held transition lane may never render). A retired run's settlement
        // — value or rejection — never touches state, error, or pending.
        runLatest(
          instance,
          queue,
          (signal) => instance.action(instance.value, ...args, signal),
          (lane, value, failed) => {
            scheduleHookUpdate(
              queue,
              (state) => ({
                ...state,
                error: failed ? value : NoActionStateError,
                pending: Math.max(0, state.pending - 1),
                value: failed ? state.value : (value as S),
              }),
              lane,
            );
          },
        );
      };
    }

    if (hook.memoizedState.error !== NoActionStateError) {
      throw hook.memoizedState.error;
    }

    return [
      hook.memoizedState.value,
      instance.runner,
      hook.memoizedState.pending > 0,
    ];
  }

  function updateIdHook(): string {
    const oldHook = readOldHook(IdHook) as Hook<string> | null;
    const localId = localIdCounter++;
    if (oldHook !== null) {
      keepOldHook(oldHook);
      return oldHook.memoizedState;
    }
    const id = createFiberId(renderingRoot!, renderingFiber!, localId);
    writeHook(createHook(IdHook, id));
    return id;
  }

  function updateMemoHook<T>(calculate: () => T, deps: DependencyList): T {
    const oldHook = readOldHook(MemoHook) as Hook<MemoState<T>> | null;
    if (
      oldHook !== null &&
      !(__DEV__ && renderingRefreshedFiber) &&
      areHookInputsEqual(deps, oldHook.memoizedState.deps)
    ) {
      keepOldHook(oldHook);
      return oldHook.memoizedState.value;
    }
    const state = { deps, value: calculate() };
    writeHook(createHook(MemoHook, state));
    return state.value;
  }

  function updateDeferredValueHook<T>(
    value: T,
    initialValue: T | undefined,
    hasInitialValue: boolean,
  ): T {
    const oldHook = readOldHook(DeferredValueHook) as Hook<T> | null;
    const fiber = renderingFiber!;
    const root = renderingRoot!;
    // Server rendering uses the current value, so hydration must match it.
    // Only a client mount should briefly render the optional initial value.
    let next =
      oldHook === null
        ? isHydrating(root) || !hasInitialValue
          ? value
          : (initialValue as T)
        : oldHook.memoizedState;

    if (!Object.is(next, value)) {
      if (isTransitionOrDeferredRender(root)) next = value;
      else {
        root.flags |= RootDeferredAttemptFlag;
        scheduleFiber(fiber, DeferredLane);
      }
    }

    writeHook(createHook(DeferredValueHook, next));
    return next;
  }

  function isTransitionOrDeferredRender(root: R): boolean {
    return (
      includesOnlyTransitions(root.renderLanes) ||
      includesSomeLane(root.renderLanes, DeferredLane)
    );
  }

  function updateTransitionHook(): [boolean, StartTransition] {
    const hook = updateQueuedHook<TransitionState>(TransitionHook, () => ({
      instance: { controller: null, live: false, scope: null },
      pending: 0,
      start: null,
    }));
    record(renderingRoot!.attempt, renderingFiber!, LiveHookStaticFlag);
    const queue = hook.queue;

    let start = hook.memoizedState.start;
    if (start === null) {
      const instance = hook.memoizedState.instance;
      start = (callback: TransitionCallback, options?: TransitionOptions) => {
        if (renderingFiber !== null) {
          throw new Error(
            "Transitions cannot be started while rendering a component.",
          );
        }

        // One cancellation domain per hook: a new start aborts and retires
        // the previous pending run, releasing its pending slot now so an
        // ignored signal or hung promise can never pin isPending. The
        // decrement goes to DefaultLane — the retired run's own transition
        // lane is held until its callback settles (possibly never), and a
        // cancelled run has nothing to commit atomically with.
        runLatest(
          instance,
          queue,
          (signal, update) =>
            callback(signal, (run) => {
              // Teardown retires all owners before individual cleanups abort
              // their signals. Saved updates must respect that earlier cutoff.
              if (instance.live) update(run);
            }),
          (lane, value, failed, asynchronous) => {
            schedulePendingDelta(queue, -1, lane);
            if (failed) {
              if (!asynchronous) throw value;
              queueMicrotask(() => {
                throw value;
              });
            }
          },
          options,
        );
      };
      hook.memoizedState.start = start;
    }

    return [hook.memoizedState.pending > 0, start];
  }

  function schedulePendingDelta<S extends PendingRunState>(
    queue: HookQueue<S>,
    delta: 1 | -1,
    lane: Lane,
  ): void {
    scheduleHookUpdate(
      queue,
      (state) => ({ ...state, pending: Math.max(0, state.pending + delta) }),
      lane,
    );
  }

  // A transition and an action are the same cancellable effect up to how
  // their result is folded into state. This owns the shared protocol: one
  // scope, one owning controller, and settlements from only the latest run.
  function runLatest<S extends PendingRunState, T>(
    instance: RunInstance,
    queue: HookQueue<S>,
    run: TransitionCallback<T | PromiseLike<T>>,
    settled: (
      lane: Lane,
      value: unknown,
      failed: boolean,
      asynchronous: boolean,
    ) => void,
    options?: TransitionOptions,
  ): void {
    const lane = claimNextTransitionLane();
    const controller = new AbortController();
    const scope = createTransitionScope(lane, controller);
    const store = rootOfOrNull(queue.owner as F)?.dataStore;
    const live = instance.live && store !== undefined;
    if (live) {
      const previous = instance.controller;
      // Publish ownership and its pending slot before abort listeners can
      // start a newer run. A reentrant start must supersede this invocation.
      if (instance.scope !== null) instance.scope.cancelled = true;
      instance.scope = scope;
      instance.controller = controller;
      if (previous !== null) schedulePendingDelta(queue, -1, DefaultLane);
      schedulePendingDelta(queue, 1, SyncLane);
      if (previous !== null) abort(previous);
    } else abort(controller);

    const settle = (
      value: unknown,
      failed: boolean,
      asynchronous: boolean,
    ): void => {
      if (instance.controller !== controller) return;
      instance.controller = null;
      instance.scope = null;
      settled(lane, value, failed, asynchronous);
    };

    // A stale starter still receives its callback, but its explicit update
    // handle has no authority after the owner unmounts.
    const invoke = () =>
      runWithTransitionLane(lane, run, options, controller, settle, scope);
    if (store === undefined) invoke();
    else store.run(invoke);
  }

  function renderOnlyError(caller = "Hooks"): never {
    throw new Error(
      `${caller} can only be called while rendering a component.`,
    );
  }

  function requireRenderingFiber(caller?: string): F {
    return renderingFiber ?? renderOnlyError(caller);
  }

  function updateQueuedHook<S>(
    kind: QueuedHookKind,
    initialState: S | (() => S),
  ): QueuedHook<S> {
    const oldHook = readOldHook(kind) as QueuedHook<S> | null;
    // Action state also publishes a new action when its queue is idle.
    if (
      oldHook !== null &&
      kind !== ActionStateHook &&
      oldHook.baseQueue === null &&
      oldHook.queue.pending === null
    ) {
      keepOldHook(oldHook);
      return oldHook;
    }
    const hook =
      oldHook === null
        ? createQueuedHook(
            kind,
            resolveInitialState(initialState),
            permanentOf(renderingFiber!),
          )
        : { ...oldHook };
    writeHook(hook);
    if (oldHook !== null)
      processHookQueue(renderingRoot!, renderingFiber!, hook, oldHook);
    return hook;
  }

  function updateExternalStoreHook<T>(
    subscribe: ExternalStoreSubscribe,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T {
    const oldHook = readOldHook(ExternalStoreHook) as Hook<
      ExternalStoreState<T, F>
    > | null;
    const fiber = renderingFiber!;
    const root = renderingRoot!;
    const value = readExternalStoreSnapshot(
      root,
      getSnapshot,
      getServerSnapshot,
    );
    const instance = oldHook?.memoizedState.instance ?? {
      committedSubscribe: null,
      getSnapshot,
      owner: null,
      unsubscribe: null,
      value,
    };

    const state = { getSnapshot, instance, subscribe, value };
    record(root.attempt, fiber, ExternalStoreFlag | LiveHookStaticFlag);
    // Server reads intentionally differ from client snapshots until hydration
    // commits. Only client reads create precommit validation obligations.
    if (!isHydrating(root)) {
      observeStore(root.attempt, fiber, state);
    }
    writeHook(createHook(ExternalStoreHook, state));
    return value;
  }

  function updateStableEventHook<Args extends unknown[], Result>(
    handler: (...args: Args) => Result,
  ): (...args: StableEventCallerArgs<Args>) => Result {
    const oldHook = readOldHook(
      StableEventHook,
    ) as Hook<StableEventState> | null;
    const instance =
      oldHook?.memoizedState.instance ?? createStableEventInstance();

    record(renderingRoot!.attempt, renderingFiber!, LiveHookStaticFlag);
    if (oldHook !== null && oldHook.memoizedState.next === handler)
      keepOldHook(oldHook);
    else
      writeHook(
        createHook(StableEventHook, {
          instance,
          next: handler as StableEventHandler,
        }),
      );
    return instance.stable as (...args: StableEventCallerArgs<Args>) => Result;
  }

  function createStableEventInstance(): StableEventInstance {
    const instance: StableEventInstance = {
      controller: null,
      scope: null,
      handler: null,
      live: false,
      stable: (...args) => {
        if (renderingFiber !== null) {
          throw new Error(
            "Stable events cannot be called while rendering a component.",
          );
        }

        const handler = instance.handler;
        if (handler === null) {
          throw new Error(
            "Stable events cannot be called before their first commit.",
          );
        }

        const previous = instance.controller;
        const controller = new AbortController();
        // Abort listeners are synchronous and may re-enter this event. Publish
        // this invocation first, so a nested invocation can retire it rather
        // than being overwritten when the outer abort returns.
        instance.controller = controller;
        if (previous !== null) abort(previous);
        if (!instance.live) abort(controller);
        return handler(...args, controller.signal);
      },
    };

    return instance;
  }

  function readExternalStoreSnapshot<T>(
    root: R,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T {
    if (!isHydrating(root)) {
      const value = getSnapshot();
      if (__DEV__ && !Object.is(value, getSnapshot())) {
        throw new Error(
          "The result of getSnapshot should be cached to avoid an infinite loop.",
        );
      }
      return value;
    }

    if (getServerSnapshot === undefined) {
      throw new Error(
        "useSyncExternalStore requires getServerSnapshot during hydration.",
      );
    }

    return getServerSnapshot();
  }

  function processHookQueue<S>(
    root: R,
    owner: F,
    hook: QueuedHook<S>,
    committed: QueuedHook<S>,
  ): void {
    const queue = hook.queue;
    const pending = queue.pending;
    let updates = hook.baseQueue;
    if (
      pending === null &&
      updates === null &&
      queue.transitionLanes === NoLanes
    )
      return;

    // A suspended mount may already have read the pending prefix. Commit
    // still owes the acknowledgement even when there is nothing to replay.
    recordQueuedHook(root.attempt, hook, committed);
    if (pending !== null) {
      const start = hook.readThrough - queue.offset;
      // Leave updates that arrived during this attempt for the next one.
      let end = pending.length;
      while (end > start && pending[end - 1].attempt === root.attemptId) end--;
      if (start < end) {
        const unread = pending.slice(start, end);
        hook.readThrough = queue.offset + end;
        updates = updates === null ? unread : updates.concat(unread);
      }
    }
    if (updates === null) return;
    const { renderLanes } = root;

    let hiddenInWip: boolean | undefined;
    let state = hook.baseState;
    let newBaseState = state;
    let replay: HookUpdate<S>[] | null = null;
    for (const update of updates) {
      // A reveal adds OffscreenLane, but it must not pull in a later
      // batch whose visible updates are still pending. Rebase that update
      // onto its original lane only once its Activity is visible; a
      // still-hidden Activity keeps its work on OffscreenLane so it cannot
      // block visible commits.
      const marker = update.hiddenUpdate;
      const deferred =
        marker !== undefined &&
        marker.lane !== NoLane &&
        includesSomeLane(renderLanes, OffscreenLane) &&
        (marker.interleaved ||
          includesSomeLane(root.pendingLanes, marker.lane));
      const stillHidden =
        deferred && (hiddenInWip ??= hiddenAncestor(owner, true) !== null);
      const lane = deferred && !stillHidden ? marker.lane : update.lane;
      if (
        lane !== NoLane &&
        (stillHidden ||
          marker?.interleaved ||
          !includesSomeLane(renderLanes, lane))
      ) {
        owner.lanes |= lane;
        if (replay === null) {
          newBaseState = state;
          replay = [];
        }
        replay.push(
          lane === update.lane ? update : { action: update.action, lane },
        );
      } else {
        state = applyStateUpdate(state, update.action);
        if (replay !== null)
          replay.push({ action: update.action, lane: NoLane });
      }
    }
    hook.memoizedState = state;
    hook.baseState = replay === null ? state : newBaseState;
    hook.baseQueue = replay;
  }

  function checkUpdatePhase(): void {
    if (__DEV__ && currentCommitEffectPhase === BeforeLayoutEffect) {
      throw new Error(
        "State updates are not allowed from useBeforeLayout effects.",
      );
    }
  }

  function scheduleHookUpdate<S>(
    queue: HookQueue<S>,
    action: StateUpdate<S>,
    lane: Lane,
  ): void {
    checkUpdatePhase();
    const fiber = queue.owner as F;
    const requestedLane = lane;
    const hidden = hiddenAncestor(fiber);
    if (hidden !== null && hidden.type !== null) lane = OffscreenLane;
    const update: HookUpdate<S> = { action, lane };
    const root = rootOfOrNull(hidden ?? fiber);
    if (hidden !== null && root !== null) {
      if (hidden.type === null) {
        root.hiddenUpdates.push(update);
      } else if (requestedLane !== OffscreenLane) {
        update.hiddenUpdate = {
          lane: requestedLane,
          interleaved: root.finishedWork !== null,
        };
        root.hiddenUpdates.push(update.hiddenUpdate);
      }
    }
    if (root !== null) entangleQueueTransition(root, queue, lane);
    (queue.pending ??= []).push(update);
    if (
      root !== null &&
      root.finishedWork !== null &&
      root.current !== root.finishedWork &&
      publishingRoot !== root
    ) {
      update.attempt = root.attemptId;
      root.interleaved.push({
        fiber,
        queue: queue as HookQueue<unknown>,
        update: update as HookUpdate<unknown>,
      });
      markRootPending(root, lane);
      scheduleOrBatchRoot(root);
      return;
    }
    scheduleFiber(fiber, lane);
  }

  function rootHasHiddenBoundaries(root: R, tree: F | null): boolean {
    return (
      root.hiddenStates.size > 0 ||
      (tree !== null && hasAnyFlag(tree, VisibilityFlag))
    );
  }

  // An explicit hidden Activity owns offscreen prerendering even across
  // nested Suspense boundaries. A hidden Suspense primary alone must keep
  // queued updates in the same batch as their visible siblings.
  function hiddenAncestor(node: F, wip = false): F | null {
    let primary: F | null = null;
    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (
        wip
          ? parent.tag !== ActivityTag ||
            parent.type === null ||
            !activityHidden(parent.props)
          : !fiberActivityState(parent)?.hidden
      ) {
        continue;
      }
      if (parent.type !== null) return parent;
      primary = parent;
    }
    return primary;
  }

  function hiddenSubtreeLane(node: F, lane: Lane): Lane {
    return lane === OffscreenLane || hiddenAncestor(node) !== null
      ? OffscreenLane
      : lane;
  }

  function createFiberId(root: R, fiber: F, localId: number): string {
    if (!isHydrating(root) || insideHydrationExemptHost(fiber)) {
      const id = root.nextClientId;
      root.nextClientId += 1;
      // Server paths contain only lowercase base-32 segments. The uppercase
      // client discriminator therefore cannot collide with hydrated ids.
      return `${root.identifierPrefix}fig-C-${id.toString(32)}`;
    }

    return `${root.identifierPrefix}fig-${hydrationIdPath(root, fiber)}-${localId.toString(32)}`;
  }

  function hydrationIdPath(root: R, fiber: F): string {
    const scope = root.hydrationScope;
    if (scope === null || scope.kind === "shell") return fiberPath(fiber, null);
    const base = scope.state.idPath;
    const relative = fiberPath(fiber, scope.boundary);
    return relative === "" ? base : `${base}-${relative}`;
  }

  function fiberPath(fiber: F, stopBefore: F | null): string {
    const parts: string[] = [];

    for (
      let node: F | null = fiber;
      node !== null && node !== stopBefore && node.tag !== RootTag;
      node = node.return
    ) {
      // Suspense inserts a private Activity fiber around its primary tree.
      // The server has no corresponding element, so it is transparent to the
      // canonical id path just like React's implementation-only indirections.
      if (node.tag !== ActivityTag || node.type !== null) {
        parts.push(node.index.toString(32));
      }
    }

    return parts.reverse().join("-");
  }

  function writeHook(hook: Hook): void {
    // Include the slot being replaced so updating the last hook does not
    // immediately grow and recopy the array after slicing its prefix.
    wipHooks ??= hookIndex === 0 ? [] : currentHooks.slice(0, hookIndex + 1);
    wipHooks[hookIndex++] = hook;
  }

  function keepOldHook(oldHook: Hook): void {
    wipHooks?.push(oldHook);
    hookIndex += 1;
  }

  function updateEffectHook(
    phase: EffectPhase,
    create: EffectCallback,
    deps?: DependencyList,
  ): void {
    const oldHook = readOldHook(phase) as Hook<Effect> | null;
    const fiber = renderingFiber!;
    const nextDeps = deps ?? null;
    const previousEffect = oldHook?.memoizedState ?? null;
    const instance: EffectInstance = previousEffect?.instance ?? {
      controller: null,
      scope: null,
      live: false,
      pending: null,
    };
    if (
      oldHook !== null &&
      instance.controller !== null &&
      !instance.controller.signal.aborted &&
      !(__DEV__ && renderingRefreshedFiber) &&
      areHookInputsEqual(nextDeps, oldHook.memoizedState.deps)
    ) {
      keepOldHook(oldHook);
      record(renderingRoot!.attempt, fiber, LiveHookStaticFlag);
      return;
    }
    const effect: Effect = {
      phase,
      create,
      deps: nextDeps,
      owner: permanentOf(fiber) as Fiber<unknown, unknown, unknown>,
      instance,
    };
    writeHook(createHook(phase, effect));
    (fiber.effects ??= []).push(effect);
    record(
      renderingRoot!.attempt,
      fiber,
      LiveHookStaticFlag | effectPhaseFlag(phase),
    );
  }

  function readContextValue<T>(context: FigContext<T>): T {
    const fiber = requireRenderingFiber("readContext");
    const contextKey = context as FigContext<unknown>;
    const value = currentContextValue(renderingRoot!, contextKey);

    addContextDependency(fiber, contextKey, value);
    return value as T;
  }

  function pushContextProvider(node: F, root: R): void {
    const context = node.type as FigContext<unknown>;
    const values = root.contextValues;
    const hadPrevious = values.has(context);
    const previous = values.get(context);
    values.set(context, node.props.value);
    root.contextStack.push({ context, hadPrevious, previous, provider: node });
    if (changedContextProvider(node)) {
      root.changedContextMask |= contextBit(context);
    }
  }

  function popContextProvider(node: F, root: R): void {
    const entry = root.contextStack.pop();
    if (entry === undefined || entry.provider !== node) {
      resetContextStack(root);
    } else if (entry.hadPrevious) {
      root.contextValues.set(entry.context, entry.previous);
    } else {
      root.contextValues.delete(entry.context);
    }
  }

  function resetContextStack(root: R): void {
    if (root.contextValues.size !== 0) root.contextValues.clear();
    if (root.contextStack.length !== 0) root.contextStack.length = 0;
  }

  function addContextDependency(
    node: F,
    context: FigContext<unknown>,
    memoizedValue: unknown,
  ): void {
    node.contextDependencies ??= [];
    const dependency = contextDependency(node, context);

    if (dependency === null) {
      node.contextDependencies.push({ context, memoizedValue });
    } else {
      dependency.memoizedValue = memoizedValue;
    }
  }

  function contextDependency(
    node: F,
    context: FigContext<unknown>,
  ): ContextDependency | null {
    return (
      node.contextDependencies?.find(
        (dependency) => dependency.context === context,
      ) ?? null
    );
  }

  // Collisions only broaden traversal; exact context identity and value checks
  // still decide which consumers update. Bits are stable for this renderer.
  function contextBit(context: FigContext<unknown>): number {
    let bit = contextBits.get(context);
    if (bit === undefined) {
      bit = 1 << (nextContextBit++ & 31);
      contextBits.set(context, bit);
    }
    return bit;
  }

  function readOldHook(kind: HookKind): Hook | null {
    if (hookIndex >= currentHooks.length) {
      if (requireRenderingFiber().alternate?.memoizedProps != null) {
        throw hookOrderError("more");
      }
      return null;
    }

    const hook = currentHooks[hookIndex];
    if (hook.kind !== kind) {
      throw new Error(
        `Hook order changed: expected ${hookKindName(hook.kind)}, ` +
          `received ${hookKindName(kind)}.`,
      );
    }

    return hook;
  }

  function hookOrderError(direction: "fewer" | "more"): Error {
    return new Error(
      `Rendered ${direction} hooks than during the previous render.`,
    );
  }

  function complete(root: R, node: F): void {
    if (root.hydrationScope !== null) completeHydration(root, node);

    if ((node.flags & AdoptedFlag) !== 0) {
      // The clone already carries the current lanes, context mask and
      // memoized props. A bailout only needs the skipped subtree's flags.
      const alternate = node.alternate!;
      node.subtreeFlags = alternate.subtreeFlags;
      node.flags |= alternate.flags & StaticFlagsMask;
      if (!__DEV__) node.flags &= ~AdoptedFlag;
      return;
    }

    summarizeChildren(node);

    switch (node.tag) {
      case HostTag:
        if (
          node.committedProps === null &&
          (node.flags &
            (HydrationFlag | SingletonStaticFlag | HoistedStaticFlag)) ===
            0
        ) {
          if (
            host.finalizeInitialInstance?.(
              node.stateNode as Instance,
              node.props,
              node.type as string,
            )
          )
            node.flags |= AttachFlag;
          const initialText =
            host.setTextContent !== undefined
              ? hostTextContent(node.props.children)
              : null;
          if (initialText !== null) {
            host.setTextContent!(node.stateNode as Instance, initialText);
          } else if (node.child !== null) {
            appendAllHostChildren(node.stateNode as Instance, node.child);
          }
          if (host.appendInitialChild !== undefined)
            node.flags |= AssembledFlag;
        }
        break;
      case ContextProviderTag:
        popContextProvider(node, root);
        break;
      case PortalTag:
        node.flags |= PortalStaticFlag;
        break;
      case ViewTransitionTag:
        node.flags |= ViewTransitionStaticFlag;
        break;
      case ErrorBoundaryTag:
      case SuspenseTag:
        node.hydrationCursor = null;
        if (fiberSuspenseState(node)?.kind === "dehydrated") {
          node.flags |= DehydratedStaticFlag;
        }
        break;
      case AssetsTag:
        node.flags |= OutOfBandStaticFlag;
        if (
          host.commitAssetResources !== undefined &&
          (node.committedProps === null ||
            node.committedProps.assets !== node.props.assets)
        ) {
          record(root.attempt, node, AssetFlag);
        }
        break;
    }

    node.memoizedProps = node.props;
  }

  function summarizeChildren(node: F): void {
    let childLanes = NoLanes;
    let subtreeFlags = NoFlags;
    let contextMask = 0;
    if (node.contextDependencies !== null) {
      for (const dependency of node.contextDependencies) {
        contextMask |= contextBit(dependency.context);
      }
    }

    const partial = (node.flags & PartialChildrenFlag) !== 0;
    let visited = node.child;
    let child = partial ? node.alternate!.child : visited;
    if (!partial) {
      for (; child !== null; child = child.sibling) {
        childLanes |= child.lanes | child.childLanes;
        subtreeFlags |= childSubtreeFlags(child);
        contextMask |= child.contextMask;
      }
    }
    // A partial list is the permanent list with the visited children in place of
    // their permanent fibers. insertHostChildren and firstHostNode walk it the
    // same way; sharing the walk through a callback slows every update.
    while (child !== null) {
      const next: F | null = child.sibling;
      if (visited?.alternate === child) {
        child = visited;
        visited = child.sibling;
      }
      childLanes |= child.lanes | child.childLanes;
      subtreeFlags |= childSubtreeFlags(child);
      contextMask |= child.contextMask;
      child = next;
    }

    node.childLanes = childLanes;
    node.subtreeFlags = subtreeFlags;
    node.contextMask = contextMask;
  }

  function appendAllHostChildren(parent: Instance, child: F | null): void {
    if (host.appendInitialChild === undefined) return;
    for (let node = child; node !== null; node = node.sibling) {
      const tag = node.tag;
      if (tag === HostTag || tag === TextTag) {
        if ((node.flags & HoistedStaticFlag) !== 0) continue;
        host.appendInitialChild(parent, hostNode(node));
      } else if (tag !== PortalTag && node.child !== null) {
        appendAllHostChildren(parent, node.child);
      }
    }
  }

  function reconcileCurrentChildren(
    parent: F,
    children: FigNode,
    root: R,
  ): void {
    reconcile(parent, children, parent.alternate?.child ?? null, false, root);
  }

  function reconcile(
    parent: F,
    children: FigNode,
    currentFirstChild: F | null,
    forcePlacement: boolean,
    root: R,
    inPlace = true,
  ): void {
    parent.child = null;
    parent.deletions = null;
    parent.flags &= ~PartialChildrenFlag;

    // Zero-allocation fast paths for empty, text, and single-element children.
    if (children == null || typeof children === "boolean" || children === "") {
      appendDeletions(root, parent, currentFirstChild);
      return;
    }

    const isHydratingNewTree =
      isHydrating(root) &&
      root.hydratingRawText === null &&
      currentFirstChild === null;

    // A key getter can synchronously flush a different renderer. Keep the
    // single child local and reuse slots only within this renderer.
    const slots = childSlots;
    if (slots.length !== 0) slots.length = 0;
    const single =
      typeof children === "string" || isValidElement(children)
        ? children
        : null;
    const nextChildren =
      single === null ? collectChildren(children, slots) : null;
    const seenKeys = __DEV__ ? new Set<string>() : null;
    const nextLen = nextChildren?.length ?? 1;

    let previous: F | null = null;
    let old = currentFirstChild;
    // Unchanged children are left out for as long as every child is where it
    // was. Anything else reconciles the whole list again.
    let leaveOut =
      inPlace &&
      !forcePlacement &&
      old !== null &&
      old === parent.alternate?.child &&
      canLeaveOutChildren(root, parent);
    let lastPlacedIndex = 0;
    let remaining:
      | { keyed: Map<string, F>; unkeyed: Map<ChildSlot, F> }
      | undefined;

    for (let index = 0; index < nextLen; index += 1) {
      const child = single ?? nextChildren![index];
      const slot = slots[index] ?? index;
      if (__DEV__) validateChildKey(child, seenKeys!);

      // Consume the matching prefix directly. Only a mismatch needs maps,
      // with separate namespaces for explicit keys and implicit slots.
      let next: F | null = null;
      if (old !== null && sameChildKey(old, child, slot)) {
        if (leaveOut && isSameChild(old, child) && !hasWork(root, old)) {
          parent.flags |= PartialChildrenFlag;
          old = old.sibling;
          continue;
        }
        next = reuseChild(old, child);
        if (next !== null) old = old.sibling;
      }
      if (next === null) {
        if ((parent.flags & PartialChildrenFlag) !== 0) {
          reconcile(
            parent,
            children,
            currentFirstChild,
            forcePlacement,
            root,
            false,
          );
          return;
        }
        leaveOut = false;
        if (old !== null) {
          remaining = { keyed: new Map(), unkeyed: new Map() };
          for (; old !== null; old = old.sibling) {
            if (old.key === null) remaining.unkeyed.set(old.slot, old);
            else remaining.keyed.set(String(old.key), old);
          }
        }
        if (remaining !== undefined) {
          const key = childRawKey(child);
          const map: Map<ChildSlot, F> =
            key === null ? remaining.unkeyed : remaining.keyed;
          const identity = key === null ? slot : String(key);
          const candidate = map.get(identity);
          if (candidate !== undefined) {
            next = reuseChild(candidate, child);
            if (next !== null) map.delete(identity);
          }
        }
      }

      // Reused work still carries its old index until placement is decided.
      if (next === null) {
        next = fiberFrom(child);
        if (!isHydratingNewTree) next.flags |= PlacementFlag;
      } else if (forcePlacement || next.index < lastPlacedIndex) {
        next.flags |= PlacementFlag;
      } else {
        lastPlacedIndex = next.index;
      }
      next.index = index;
      next.slot = slot;
      next.return = parent;
      previous = appendChild(parent, previous, next);
    }

    if (old !== null) {
      if ((parent.flags & PartialChildrenFlag) !== 0) {
        reconcile(
          parent,
          children,
          currentFirstChild,
          forcePlacement,
          root,
          false,
        );
        return;
      }
      appendDeletions(root, parent, old);
    }
    if (remaining !== undefined) {
      // Preserve the existing keyed-before-unkeyed cleanup order.
      for (const child of remaining.keyed.values())
        appendDeletion(root, parent, child);
      for (const child of remaining.unkeyed.values())
        appendDeletion(root, parent, child);
    }
  }

  function appendDeletions(root: R, parent: F, firstChild: F | null): void {
    for (let child = firstChild; child !== null; child = child.sibling) {
      appendDeletion(root, parent, child);
    }
  }

  function appendDeletion(root: R, parent: F, child: F): void {
    (parent.deletions ??= []).push(child);
    record(root.attempt, parent, DeletionFlag);
  }

  function hostUpdateFlags(current: F, nextProps: Props): Flag {
    const previousProps = current.committedProps!;
    let flags = NoFlags;

    if (hostPropsChanged(previousProps, nextProps)) {
      flags |= UpdateFlag;
    }
    if (
      host.shouldCommitUpdate?.(
        current.type as string,
        previousProps,
        nextProps,
      )
    ) {
      flags |= UpdateFlag;
    }
    if (
      host.setTextContent !== undefined &&
      hostTextContentChanged(current, nextProps)
    ) {
      flags |= TextContentFlag;
    }

    return flags;
  }

  function hostTextContentChanged(current: F, next: Props): boolean {
    // Compare with the last rendered children, not committedProps: replacing a
    // hydration-adopted text needs no host update, so committedProps can still
    // hold text that is long gone.
    const previous = current.props;
    if (previous.children === next.children && current.child === null)
      return false;
    if (hasUnsafeHTML(next)) return false;
    // Hydration-adopted single-text children keep their fiber shape: the
    // text fiber owns updates (commitTextUpdate). Setting textContent here
    // would replace the very node that fiber points at.
    if (adoptedSingleTextChild(current)) return false;

    const previousText = hostTextContent(previous.children);
    const nextText = hostTextContent(next.children);

    return (
      previousText !== nextText || (nextText !== null && current.child !== null)
    );
  }

  function hostPropsChanged(previous: Props, next: Props): boolean {
    if (previous === next) return false;
    let previousCount = 0;

    for (const key in previous) {
      if (key === "children") continue;
      previousCount += 1;
      if (previous[key] !== next[key] || !Object.hasOwn(next, key)) return true;
    }

    let nextCount = 0;

    for (const key in next) if (key !== "children") nextCount += 1;

    return previousCount !== nextCount;
  }

  function commitRoot(root: R, finishedWork: F, coordinate = true): boolean {
    if (
      coordinate &&
      commitCoordinator?.suspend?.(root, () => scheduleRoot(root)) === true
    ) {
      parkCoordinatedCommit(root);
      return true;
    }

    commitDepth += 1;
    try {
      if (coordinate && commitCoordinator !== null) {
        return coordinateCommit(root, finishedWork, commitCoordinator);
      }
      publishCommit(root, finishedWork);
      return false;
    } finally {
      commitDepth -= 1;
    }
  }

  // Only coordinated commits need a one-shot transaction. Capture ownership
  // is distinct from publication: a host can run either callback synchronously
  // before returning its interrupt handle.
  function coordinateCommit(
    root: R,
    finishedWork: F,
    coordinator: ReconcilerCommitCoordinator<Container, Instance>,
  ): boolean {
    let started = false;
    let settled = false;
    let released = false;
    let deferred = false;
    let abandoned = false;

    function captureFinished(): void {
      if (!settled)
        throw new Error(
          "A commit coordinator cannot finish capture before running the mutation transaction.",
        );
      released = true;
      if (!deferred || root.pendingCapture !== interrupt) return;
      root.pendingCapture = null;
      finishRootWork(root);
      // Another root may have consumed the post-commit flush request.
      if (isSyncLane(getHighestPriorityLane(root.pendingLanes)))
        needsPostCommitSyncFlush = true;
      flushPostCommitSyncWork();
    }

    // A fresh identity protects newer captures even if the host reuses a handle.
    function interrupt(): void {
      if (typeof result === "object") result.interrupt();
    }

    const context: ReconcilerCommitContext<Container> = {
      container: root.container,
      finishedWork,
      priority: commitPriority(root.renderLanes),
      root,
      captureFinished,
      runMutation(afterMutation) {
        if (started)
          throw new Error(
            "A commit coordinator may run its mutation transaction only once.",
          );
        started = true;
        if (abandoned) {
          settled = true;
          return { kind: "stale" };
        }
        if (deferred) commitDepth += 1;
        try {
          try {
            if (deferred && markInconsistentStores(root))
              return { kind: "stale" };
            publishCommit(root, finishedWork);
          } finally {
            rollback(root.attempt);
            settled = true;
          }
          return { kind: "committed", value: afterMutation() };
        } catch (error) {
          if (!deferred || root.pendingCapture !== interrupt) throw error;
          handleUncaughtRootError(root, error);
          return { kind: "failed" };
        } finally {
          if (deferred) commitDepth -= 1;
        }
      },
    };

    let result: ReconcilerCommitResult;
    try {
      result = coordinator.commit(context);
    } catch (error) {
      // An abandoned host callback must never publish the reused journal.
      abandoned = true;
      throw error;
    }
    if (typeof result === "object") {
      deferred = true;
      root.pendingCapture = interrupt;
      clearRootCallback(root);
      if (released) captureFinished();
      return true;
    }
    if (result === false) {
      if (started)
        throw new Error(
          __DEV__
            ? "A commit coordinator returned false after running the mutation transaction."
            : "Invalid commit result.",
        );
      started = true;
      publishCommit(root, finishedWork);
    } else if (!started) {
      abandoned = true;
      throw new Error(
        __DEV__
          ? 'A commit coordinator returned "committed" without running the mutation transaction.'
          : "Invalid commit result.",
      );
    }
    return false;
  }

  function publishCommit(root: R, finishedWork: F): void {
    const hasDeletions = hasAnyFlag(finishedWork, DeletionFlag);
    const deleted: F[] = [];
    const mutate = () => {
      try {
        const recoveringHydration = root.clearContainerBeforeCommit;
        if (recoveringHydration) {
          hydrationHost.clearContainer(root.container);
        }
        if (hasDeletions) {
          commitDeletions(root, deleted);
        }
        if (__DEV__) assertDeletionCommitParity(finishedWork);
        if (!recoveringHydration) {
          commitAssetResourceUpdates(root);
          if (__DEV__) assertAssetResourceCommitParity(finishedWork.child);
        }
        if (hasDataReads) {
          commitDataDependencies(root);
        }
        if (__DEV__) assertDataDependencyCommitParity(finishedWork.child);
        commitHostUpdates(root);
        if (__DEV__) assertHostUpdateCommitParity(finishedWork.child);
        if ((finishedWork.subtreeFlags & MutationMask) !== 0) {
          commitMutationEffects(root, finishedWork.child, false);
        }
        if (commitHasHidden) {
          visitVisibilityChanges(root, finishedWork.child, applyVisibility);
        }
        flushInterleaved(root);
        if (__DEV__) assertPlacedHostCommitParity(finishedWork.child, false);
        // Root hydration recovery clears the old document before placement.
        // Wait until the replacement <head> exists before acquiring assets.
        if (recoveringHydration) {
          commitAssetResourceUpdates(root);
          if (__DEV__) assertAssetResourceCommitParity(finishedWork.child);
        }
        root.clearContainerBeforeCommit = false;
      } catch (error) {
        if (commitMutationSource !== null) {
          root.uncaughtErrorInfo = errorInfoFor(commitMutationSource, error);
        }
        throw error;
      } finally {
        commitMutationSource = null;
        hostAnchors = null;
      }
    };
    const previousHasHidden = commitHasHidden;
    const previousPublishing = publishingRoot;
    commitHasHidden = rootHasHiddenBoundaries(root, finishedWork);
    publishingRoot = root;
    try {
      // A coordinator may defer this transaction. Publish hook instances
      // and run before-layout effects only when its host mutation begins.
      commitLiveHookInstances(root);
      if (commitHasHidden) {
        visitVisibilityChanges(root, finishedWork.child, retireHiddenContent);
      }
      if (__DEV__) assertLiveHookInstanceParity(finishedWork.child);
      if (hasDeletions) {
        // Retire every deleted owner before any effect, unsubscribe, or
        // data cleanup can call a hook in another deletion. Bound each
        // walk so kept siblings remain live.
        for (const owner of root.attempt.commitIndex) {
          if (owner.deletions === null) continue;
          for (const deleted of owner.deletions) {
            if (hasAnyFlag(deleted, LiveHookStaticFlag)) {
              walkFiberSubtree(deleted, deactivateFiberHooks);
            }
          }
        }
      }
      commitEffects(
        root,
        finishedEffects(finishedWork, BeforeLayoutEffect),
        BeforeLayoutEffect,
      );
      const activateHost = host.commitMutation
        ? host.commitMutation(root.container, mutate)
        : mutate();
      if (__DEV__) refreshResetErrorBoundaries!.delete(root);
      deactivateHydration(root);
      root.hydrationInitialElement = NoHydrationInitialElement;
      // Remaining work is read from the committed tree, not just from
      // pendingLanes minus renderLanes: an update dispatched after its
      // fiber rendered but before this line lands on a lane inside
      // renderLanes, so merging finishedWork.lanes | childLanes revives
      // exactly the work still owed without resurrecting completed lanes.
      markRootCompleted(
        root,
        (root.pendingLanes & ~root.renderLanes) |
          finishedWork.lanes |
          finishedWork.childLanes,
      );
      // Finish reading temporary fibers before running any more user code.
      const stores = externalStoreOwners(root);
      if (__DEV__) assertExternalStoreCommitParity(finishedWork.child, stores);
      const beforePaint = finishedEffects(finishedWork, BeforePaintEffect);
      settle(root, finishedWork);
      root.finishedWork = root.current;
      try {
        scheduleDehydratedSuspenseRetries(root);
        activateHost?.((instance, callback, assetOwner) => {
          try {
            callback();
          } catch (error) {
            // Deferred host callbacks no longer run on the mutation stack.
            // Shared instances need their declaring asset owner, not
            // whichever fiber last matched the DOM node.
            let source = root.current;
            if (assetOwner !== undefined) {
              source = assetOwner as unknown as F;
            } else {
              walkFiberSubtree(root.current, (node) => {
                if (isHost(node) && node.stateNode === instance) source = node;
              });
            }
            root.uncaughtErrorInfo = errorInfoFor(source, error);
            throw error;
          }
        });
        commitExternalStores(root, stores);
        attachCommittedSuspenseRetries(root, root.attempt.retries);
        commitEffects(root, beforePaint, BeforePaintEffect);
        flushCaughtBoundaryErrors(root);
        if (__DEV__) assertCaughtBoundaryErrorParity(root.current.child);
      } finally {
        scheduleReactiveEffects(root);
        deleted.forEach(unlinkFibers);
      }
      if (__DEV__ && root.devtools) {
        emitDevtoolsCommit(host, root);
      }
      flushRecoverableErrors(root);
      // Host mutations just landed: make the work loop yield at its next
      // check so the host paints before further scheduled work.
      requestPaint();
    } finally {
      commitHasHidden = previousHasHidden;
      publishingRoot = previousPublishing;
    }
  }

  function getParkedCommitCandidate(root: R, readyLanes: Lanes): Lanes {
    const candidate = nextRootLanes(root, NoLanes, readyLanes);
    if (candidate === NoLanes) return NoLanes;
    if (
      getHighestPriorityLane(candidate) < getHighestPriorityLane(readyLanes) ||
      (includesOnlyTransitions(readyLanes) &&
        includesOnlyTransitions(candidate))
    ) {
      return candidate;
    }
    return NoLanes;
  }

  function parkCoordinatedCommit(root: R): void {
    root.flags |= RootParkedCommitFlag;
    root.coalescedReadyLanes = NoLanes;
    // The scheduler callback that carried this attempt is spent; clear it so
    // the coordinator's resume callback (or a newer update) is not deduped.
    clearRootCallback(root);
    if (getParkedCommitCandidate(root, root.renderLanes) !== NoLanes) {
      scheduleRoot(root);
    }
  }

  function scheduleDehydratedSuspenseRetries(root: R): void {
    const previousCount = root.dehydratedBoundaries.size;
    const hasDehydratedSubtree =
      (root.current.subtreeFlags & DehydratedStaticFlag) !== 0;

    if (previousCount) root.dehydratedBoundaries.clear();
    if (hasDehydratedSubtree)
      collectDehydratedSuspense(root.current.child, root.dehydratedBoundaries);

    const nextCount = root.dehydratedBoundaries.size;
    if (previousCount === 0 && nextCount > 0) {
      if ((root.flags & RootNeedsHydrationCompletionFlag) === 0) {
        // Revealing a dehydrated Activity can expose new dehydrated Suspense
        // boundaries after shell hydration already completed.
        host.resumeRootHydration?.(root.container);
      }
    } else if (
      (previousCount > 0 ||
        (root.flags & RootNeedsHydrationCompletionFlag) !== 0) &&
      nextCount === 0
    ) {
      root.flags &= ~RootNeedsHydrationCompletionFlag;
      host.completeRootHydration?.(root.container);
    }

    if (nextCount === 0 || (root.flags & RootDehydratedRetryFlag) !== 0) return;
    for (const boundary of root.dehydratedBoundaries.values()) {
      if (retriableDehydratedSuspenseLane(boundary) === NoLane) continue;
      root.flags |= RootDehydratedRetryFlag;
      queueMicrotask(() => {
        root.flags &= ~RootDehydratedRetryFlag;
        for (const item of Array.from(root.dehydratedBoundaries.values())) {
          const lane = retriableDehydratedSuspenseLane(item);
          if (lane !== NoLane) scheduleFiber(item, lane);
        }
      });
      return;
    }
  }

  function collectDehydratedSuspense(
    node: F | null,
    byStartMarker: Map<HostNode<Instance, TextInstance>, F>,
  ): void {
    walkFiberForest(node, (cursor) => {
      const state = fiberSuspenseState(cursor);
      if (state?.kind === "dehydrated") {
        byStartMarker.set(state.boundary.start, cursor);
        if (state.boundary.status === "pending") {
          host.registerSuspenseBoundaryRetry?.(state.boundary, () =>
            scheduleFiber(cursor, DefaultLane),
          );
        }
        return false;
      }
      return (cursor.subtreeFlags & DehydratedStaticFlag) !== 0;
    });
  }

  function retriableDehydratedSuspenseLane(boundary: F): Lane {
    const state = fiberSuspenseState(boundary);
    if (
      state?.kind !== "dehydrated" ||
      (state.retrySuppressed && !state.boundary.forceClientRender)
    ) {
      return NoLane;
    }
    const dehydrated = state.boundary;
    if (
      dehydrated.forceClientRender ||
      dehydrated.status === "browser-rendered" ||
      dehydrated.status === "client-rendered"
    ) {
      return DefaultLane;
    }
    return dehydrated.status === "completed" ? DefaultHydrationLane : NoLane;
  }

  function flushRecoverableErrors(root: R): void {
    const errors = root.recoverableErrors;
    if (errors.length === 0) return;

    root.recoverableErrors = [];

    for (const { error, info } of errors) {
      try {
        root.onRecoverableError(error, info);
      } catch {
        // Recoverable error reporting should not break a successful commit.
      }
    }
  }

  function flushCaughtBoundaryErrors(root: R): void {
    if (root.committedCaughtErrors.length > 0) {
      const boundaries = root.committedCaughtErrors;
      root.committedCaughtErrors = [];
      for (const boundary of boundaries) {
        flushCaughtBoundaryError(root, permanentOf(boundary));
      }
    }

    for (const boundary of root.attempt.commitIndex) {
      flushCaughtBoundaryError(root, permanentOf(boundary));
    }
  }

  function assertCaughtBoundaryErrorParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      const state = fiberErrorBoundaryState(cursor);
      if (state !== null && !state.didReport) {
        throw parityError(
          "a caught boundary error was missing from the commit index.",
        );
      }
    });
  }

  function flushCaughtBoundaryError(root: R, node: F): void {
    const state = fiberErrorBoundaryState(node);
    if (state === null || state.didReport) return;

    state.didReport = true;

    const onError = node.props.onError;
    if (typeof onError !== "function") return;

    try {
      (onError as (error: unknown, info: ErrorInfo) => void)(
        state.error,
        state.info,
      );
    } catch (error) {
      reportUncaughtError(root, error, errorInfoFor(node, error));
    }
  }

  function reportUncaughtError(root: R, error: unknown, info: ErrorInfo): void {
    try {
      root.onUncaughtError?.(error, info);
    } catch {
      // Error reporting should not corrupt already-failed recovery work.
    }
  }

  function clearRootAfterUncaughtError(root: R): void {
    root.consecutiveStoreRetries = 0;
    root.reactiveCallback?.cancel();
    root.reactiveCallback = null;
    root.pendingReactiveEffects = [];
    if (__DEV__) {
      refreshResetErrorBoundaries!.delete(root);
      if (root.element !== null) crashedRoots!.add(root);
    }

    if (root.current.child !== null) {
      walkFiberForest(root.current.child, (cursor) => {
        deactivateFiberHooks(cursor);
        deleteFiberDataOwner(cursor, root);
      });
      abortFiberEffects(root.current);
    }

    if (host.clearContainer !== undefined) {
      releaseDetachedChildren(root.current);
      host.clearContainer(root.container);
    } else if (root.current.child !== null) {
      let child: F | null = root.current.child;
      while (child !== null) {
        const next: F | null = child.sibling;
        remove(child, root.container);
        child = next;
      }
    }

    if (root.current.alternate !== null) {
      root.current.alternate.stateNode = null;
    }
    unlinkFibers(root.current);
    const current = createRootFiber(root);
    current.memoizedProps = current.props;
    current.committedProps = current.props;
    root.current = current;
    resetRootWork(root);
    deactivateHydration(root);
    root.dehydratedBoundaries.clear();
    root.flags &= ~RootDehydratedRetryFlag;
    root.hiddenStates.clear();
    root.clearContainerBeforeCommit = false;
    root.hydrationInitialElement = NoHydrationInitialElement;
    root.committedCaughtErrors.length = 0;
    markRootCompleted(root, NoLanes);
    pendingRoots.delete(root);
  }

  function commitMutationEffects(
    root: R,
    node: F | null,
    hidden = false,
  ): void {
    let cursor = node;

    while (cursor !== null) {
      if (!hasAnyFlag(cursor, MutationMask)) {
        cursor = cursor.sibling;
        continue;
      }

      if ((cursor.flags & PlacementFlag) !== 0) {
        cursor = commitPlacementRun(root, cursor, hidden);
        continue;
      }

      if (cursor.tag === PortalTag) {
        commitPortal(root, cursor);
      }

      // Hydration commits are position-sensitive (Activity templates unpack
      // above, Suspense boundaries commit below), so they stay in the walk
      // rather than the host-update queue pass.
      if (
        (cursor.flags & HydrationFlag) !== 0 &&
        (cursor.flags & HostUpdateMask) !== 0
      ) {
        commitUpdate(cursor);
        commitMutationSource = null;
        if (hidden) setHostVisibility(cursor, true);
      }

      commitChildMutations(root, cursor, hidden || isHiddenBoundary(cursor));
      cursor = cursor.sibling;
    }
  }

  function commitChildMutations(root: R, node: F, hidden: boolean): void {
    const hydrating = (node.flags & HydrationFlag) !== 0;
    if (hydrating && node.tag === ActivityTag)
      commitHydratedActivityBoundary(node);
    if (
      (node.flags & AdoptedFlag) === 0 &&
      (node.subtreeFlags & MutationMask) !== 0
    ) {
      commitMutationEffects(root, node.child, hidden);
    }
    if (hydrating && node.tag === SuspenseTag)
      commitHydratedSuspenseBoundary(node);
  }

  function commitPlacementRun(
    root: R,
    firstPlaced: F,
    hidden: boolean,
  ): F | null {
    let lastPlaced = firstPlaced;
    while (
      lastPlaced.sibling !== null &&
      (lastPlaced.sibling.flags & PlacementFlag) !== 0
    ) {
      lastPlaced = lastPlaced.sibling;
    }
    const afterPlaced = lastPlaced.sibling;
    const before = hostSibling(root, lastPlaced);

    for (let placed: F | null = firstPlaced; placed !== afterPlaced;) {
      const current: F = placed!;
      const next: F | null = current.sibling;
      const placedHidden = hidden || isHiddenBoundary(current);
      // Hoisted acquisition owns its contents, including canonical text.
      // Its render-time children must not place into the shared instance.
      const hostOwnsChildren =
        isPreassembledHostSubtree(current) || isHoistedFiber(current);
      // Hide (suspending binds) BEFORE inserting so attach paths in the
      // host's insertBefore never run binds on hidden content; hide again
      // after, since a placement update may rewrite the inline style.
      // Preassembled subtrees also pre-hide nested hidden boundaries'
      // content, which never gets a placement of its own.
      if (placedHidden) hidePlacedNode(current);
      if (hostOwnsChildren && commitHasHidden)
        setSubtreeVisibility(current.child, null);
      commitPlacement(root, current, before);
      commitMutationSource = null;
      if (placedHidden) hidePlacedNode(current);
      if (!hostOwnsChildren) {
        commitChildMutations(root, current, placedHidden);
      } else if ((current.subtreeFlags & PortalStaticFlag) !== 0) {
        commitPortalsInPreassembledSubtree(root, current.child, placedHidden);
      }
      placed = next;
    }

    return afterPlaced;
  }

  function hidePlacedNode(node: F): void {
    if (isHost(node)) setHostVisibility(node, true);
    setSubtreeVisibility(node.child, true);
  }

  function commitPortalsInPreassembledSubtree(
    root: R,
    node: F | null,
    hidden: boolean,
  ): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if (!hasAnyFlag(cursor, PortalStaticFlag)) {
        continue;
      }
      const cursorHidden = hidden || isHiddenBoundary(cursor);
      if (cursor.tag === PortalTag) {
        if (cursorHidden) setSubtreeVisibility(cursor.child, true);
        if (commitHasHidden) {
          setSubtreeVisibility(cursor.child, null);
        }
        commitPortal(root, cursor);
        if (cursorHidden) setSubtreeVisibility(cursor.child, true);
        commitMutationEffects(root, cursor.child, cursorHidden);
      } else {
        commitPortalsInPreassembledSubtree(root, cursor.child, cursorHidden);
      }
    }
  }

  function isPreassembledHostSubtree(node: F): boolean {
    return (node.flags & AssembledFlag) !== 0;
  }

  function isSingletonFiber(node: F): boolean {
    return (node.flags & SingletonStaticFlag) !== NoFlags;
  }

  function commitPlacement(
    root: R,
    node: F,
    before: HostNode<Instance, TextInstance> | null,
  ): void {
    commitMutationSource = node;
    if (isHost(node)) {
      if (isSingletonFiber(node)) {
        if (node.committedProps === null) {
          singletonHost.acquireSingletonInstance(
            node.stateNode as Instance,
            node.props,
          );
        }
        markHostCommitted(node);
        return;
      }
      if (isHoistedFiber(node)) {
        // First commit only: a move keeps the out-of-band instance in place.
        if (node.committedProps === null) acquireHoistedInstance(node);
        markHostCommitted(node);
        markHostSubtreeCommitted(node, false, false, null);
        return;
      }
      // Before an update marks it as committed.
      const isNew =
        host.attachNewTree !== undefined &&
        node.committedProps === null &&
        isPreassembledHostSubtree(node);
      if (shouldCommitPlacementUpdate(node)) commitUpdate(node);
      const parent = hostParentFiber(node);
      host.insertBefore(
        hostParentFor(parent),
        hostNode(node),
        before,
        parent.tag === PortalTag
          ? {
              root: rootOf(parent).container,
              logicalParent: hostParent(parent, true),
            }
          : undefined,
        isNew,
      );
      markHostCommitted(node);
      if (isPreassembledHostSubtree(node)) {
        const canClearFlags =
          !root.clearContainerBeforeCommit &&
          (node.subtreeFlags &
            (WorkFiberFlag |
              PortalStaticFlag |
              EffectFlag |
              VisibilityFlag |
              HydrationFlag |
              DeletionFlag |
              ExternalStoreFlag)) ===
            0;
        const attached = markHostSubtreeCommitted(
          node,
          canClearFlags,
          isNew,
          isNew && (node.flags & AttachFlag) !== 0
            ? [node.stateNode as Instance]
            : null,
        );
        if (canClearFlags) {
          node.subtreeFlags &= StaticFlagsMask;
        }
        if (attached !== null)
          host.attachNewTree!(node.stateNode as Instance, attached);
      }
    } else {
      if (node.tag === PortalTag) {
        commitPortal(root, node);
        before = null;
      }
      if (node.alternate !== null) {
        insertHostChildren(root, node, before);
      }
    }
  }

  function commitPortal(root: R, node: F): void {
    commitMutationSource = node;
    host.preparePortalContainer?.(
      portalTarget(node),
      root.container,
      hostParent(node),
    );
    markHostCommitted(node);
    commitMutationSource = null;
  }

  function shouldCommitPlacementUpdate(node: F): boolean {
    if ((node.flags & (UpdateFlag | TextContentFlag)) !== 0) return true;
    if (node.alternate !== null || node.tag === TextTag) return false;
    return host.finalizeInitialInstance === undefined;
  }

  // Move retained hosts through their normal placement lifecycle. New or
  // explicitly moved children own their placement in the mutation walk.
  // Nested portals are separate containers and place their own children.
  function insertHostSubtree(
    root: R,
    node: F,
    before: HostNode<Instance, TextInstance> | null,
  ): void {
    if (isHost(node)) {
      if ((node.flags & PlacementFlag) === 0) {
        commitPlacement(root, node, before);
      }
      return;
    }
    if (node.tag === PortalTag) return;
    insertHostChildren(root, node, before);
  }

  // Walks a partial list like summarizeChildren.
  function insertHostChildren(
    root: R,
    parent: F,
    before: HostNode<Instance, TextInstance> | null,
  ): void {
    // Server HTML moves as a unit, and then hydrates in its new place.
    const template = dehydratedActivityBoundary(parent);
    if (template !== null) {
      host.insertBefore(hostParent(parent), template, before);
      return;
    }
    const boundary = committedDehydratedSuspense(parent);
    if (
      boundary !== null &&
      host.insertDehydratedSuspenseBoundary !== undefined
    ) {
      host.insertDehydratedSuspenseBoundary(
        hostParent(parent),
        boundary,
        before,
      );
      return;
    }

    const partial = (parent.flags & PartialChildrenFlag) !== 0;
    let visited = partial ? parent.child : null;
    for (
      let child = partial ? parent.alternate!.child : parent.child;
      child !== null;
    ) {
      const next: F | null = child.sibling;
      if (visited?.alternate === child) {
        child = visited;
        visited = child.sibling;
      }
      insertHostSubtree(root, child, before);
      child = next;
    }
  }

  function commitUpdate(node: F): void {
    commitMutationSource = node;
    if (node.tag === TextTag) {
      host.commitTextUpdate(
        node.stateNode as TextInstance,
        String(node.props.nodeValue),
      );
    } else if (isHoistedFiber(node)) {
      commitHoistedUpdate(node);
    } else if (
      (node.flags & HydrationFlag) !== 0 &&
      host.commitHydratedInstance !== undefined
    ) {
      host.commitHydratedInstance(node.stateNode as Instance, node.props);
      if ((node.flags & TextContentFlag) !== 0) {
        host.setTextContent?.(node.stateNode as Instance, "");
      }
    } else {
      const previousProps = previousCommittedProps(node);

      if ((node.flags & UpdateFlag) !== 0) {
        host.commitUpdate(
          node.stateNode as Instance,
          previousProps,
          node.props,
          node.type as string,
        );
      }

      if ((node.flags & TextContentFlag) !== 0) {
        const nextText = hostTextContent(node.props.children);
        if (nextText !== null) {
          host.setTextContent!(node.stateNode as Instance, nextText);
        } else if (
          (node.flags & HydrationFlag) !== 0 ||
          hostTextContent(previousProps.children) !== null
        ) {
          host.setTextContent!(node.stateNode as Instance, "");
        }
      }
    }

    markHostCommitted(node);
  }

  function commitHoistedUpdate(node: F): void {
    node.stateNode = hoistedHost.updateHoistedInstance(
      node.stateNode as Instance,
      previousCommittedProps(node),
      node.props,
      assetOwner(node),
    );
  }

  function commitHydratedSuspenseBoundary(node: F): void {
    const boundary = (
      node.alternate!.boundaryState as DehydratedSuspenseState<
        Instance,
        TextInstance
      >
    ).boundary;
    host.commitHydratedSuspenseBoundary?.(boundary);
  }

  function commitHydratedActivityBoundary(node: F): void {
    const state = node.boundaryState as ActivityState<Instance>;
    const dehydrated = state.dehydrated!;
    if (dehydrated.forceClientRender === true) {
      host.removeChild(hostParent(node), dehydrated.boundary);
    } else {
      activityHydrationHost.commitHydratedActivityBoundary(dehydrated.boundary);
    }
    state.dehydrated = null;
  }

  function previousCommittedProps(node: F): Props {
    return node.committedProps ?? {};
  }

  function markHostCommitted(node: F): void {
    node.committedProps = node.props;
  }

  function markHostSubtreeCommitted(
    parent: F,
    clearFlags: boolean,
    collectAttach: boolean,
    attach: Instance[] | null,
  ): Instance[] | null {
    walkFiberForest(parent.child, (child) => {
      // Not inserted yet: a portal's children have their own placement.
      if (child.tag === PortalTag) return false;
      if (child.committedProps === null && isHoistedFiber(child)) {
        acquireHoistedInstance(child);
      }
      if (collectAttach && (child.flags & AttachFlag) !== 0)
        (attach ??= []).push(child.stateNode as Instance);
      if (isHost(child)) markHostCommitted(child);
      if (clearFlags) clearTransientFlags(child);
      return true;
    });
    return attach;
  }

  function acquireHoistedInstance(node: F): void {
    const instance = node.stateNode as Instance;
    node.stateNode =
      hoistedHost.commitHoistedInstance(
        instance,
        node.props,
        assetOwner(node),
      ) ?? instance;
  }

  // Hosts see the permanent fiber only as an opaque ownership token.
  function assetOwner(node: F): AssetResourceOwner {
    return permanentOf(node) as unknown as AssetResourceOwner;
  }

  // Runs before the mutation walk, and owns only steady-state updates:
  // hydration commits stay in the walk (an Activity template must unpack
  // before its hydrated children bind, and Suspense boundary commits follow
  // their instances), and first commits stay with the placement/assembly
  // paths (committing an update first would set committedProps and defeat
  // hoisted acquisition and shouldCommitPlacementUpdate). Updates inside
  // subtrees the walk will place apply while those nodes are still at their
  // old position (or detached); the insertion carries them over.
  function commitHostUpdates(root: R): void {
    for (const cursor of root.attempt.commitIndex) {
      if ((cursor.flags & HostUpdateMask) === 0) continue;
      if ((cursor.flags & (HydrationFlag | PlacementFlag)) !== 0) continue;
      // First commits belong to placement/assembly — except text, whose
      // first "update" is how hydration applies a differing value.
      if (cursor.committedProps === null && cursor.tag !== TextTag) continue;
      commitUpdate(cursor);
      // Prerendered mutations inside hidden trees must stay hidden.
      if (isCommittedHidden(cursor)) setHostVisibility(cursor, true);
      // Own-fiber update bits never reach subtreeFlags, so the flag-clearing
      // walk cannot be relied on to reach them; the pass owns their cleanup.
      cursor.flags &= ~HostUpdateMask;
    }
    commitMutationSource = null;
  }

  function assertHostUpdateCommitParity(node: F | null): void {
    assertNoPendingWork(
      node,
      (cursor) =>
        (cursor.flags & HostUpdateMask) !== 0 &&
        (cursor.flags & (HydrationFlag | PlacementFlag)) === 0 &&
        (cursor.committedProps !== null || cursor.tag === TextTag),
      "a host fiber with pending updates",
    );
  }

  function commitDeletions(root: R, deleted: F[]): void {
    const needsData = hasDataReads || root.hiddenStates.size > 0;
    for (const cursor of root.attempt.commitIndex) {
      if (cursor.deletions === null) continue;
      const parent = isHostParent(cursor)
        ? hostParentFor(cursor)
        : hostParent(cursor);
      for (const child of cursor.deletions) {
        if (needsData || hasAnyFlag(child, LiveHookStaticFlag)) {
          walkFiberSubtreePostOrder(
            child,
            (node) =>
              needsData || (node.subtreeFlags & LiveHookStaticFlag) !== 0,
            (node) => {
              if (needsData) deleteFiberDataOwner(node, root);
              abortFiberHooks(node, false);
            },
          );
        }
        child.return = null;
        remove(child, parent);
        deleted.push(child);
      }
      cursor.deletions = null;
    }
  }

  // Code that still holds a state setter keeps its component's fiber, and an
  // unsettled promise keeps its boundary's. This empties the fibers, so they
  // don't keep the removed tree or its data in memory.
  function unlinkFibers(top: F): void {
    const nodes = [top];
    for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
      const state = fiberSuspenseState(node);
      for (let { child } = node; child !== null; child = child.sibling)
        nodes.push(child);
      if (state?.kind === "fallback") {
        let child = state.primaryChild;
        for (; child !== null; child = child.sibling) nodes.push(child);
      }
      node.return = node.child = node.sibling = node.alternate = null;
      node.stateNode = node.boundaryState = node.hiddenPrimaryChild = null;
      node.memoizedState = NoHooks;
      node.effects = node.contextDependencies = null;
      // A view transition still restores the hosts and calls onTransition.
      if (node.tag === HostTag || node.tag === ViewTransitionTag) continue;
      node.props = NoProps;
      node.memoizedProps = node.committedProps = null;
    }
  }

  function assertDeletionCommitParity(node: F): void {
    walkFiberSubtree(node, (cursor) => {
      if (cursor.deletions !== null) {
        throw parityError(
          "a fiber with pending deletions was missing from the commit index.",
        );
      }

      return (
        (cursor.flags & AdoptedFlag) === 0 &&
        (cursor.subtreeFlags & DeletionFlag) !== 0
      );
    });
  }

  function commitDataDependencies(root: R): void {
    for (const cursor of root.attempt.commitIndex) {
      if ((cursor.flags & DataDependencyFlag) === 0) continue;
      const consistent = root.dataStore.commitDataDependencies(
        permanentOf(cursor),
        root.attempt.reads.get(cursor),
      );
      cursor.flags &= ~DataDependencyFlag;
      if (!consistent) {
        const lane = isCommittedHidden(cursor) ? OffscreenLane : SyncLane;
        scheduleFiber(cursor, lane);
        if (isSyncLane(lane)) needsPostCommitSyncFlush = true;
      }
    }
  }

  function commitAssetResourceUpdates(root: R): void {
    if (host.commitAssetResources === undefined) return;

    for (const cursor of root.attempt.commitIndex) {
      if ((cursor.flags & AssetFlag) === 0) continue;
      commitMutationSource = cursor;
      host.commitAssetResources(
        (cursor.committedProps?.assets as FigAssetResourceList | undefined) ??
          null,
        cursor.props.assets as FigAssetResourceList,
        assetOwner(cursor),
      );
      markHostCommitted(cursor);
      cursor.flags &= ~AssetFlag;
    }
    commitMutationSource = null;
  }

  function assertAssetResourceCommitParity(node: F | null): void {
    assertNoPendingWork(
      node,
      (cursor) => (cursor.flags & AssetFlag) !== 0,
      "an Assets fiber with pending resource work",
    );
  }

  // Every host fiber that reaches the DOM through this commit — its own
  // placement or an ancestor's subtree insertion — must leave the mutation
  // phase marked committed. A live instance whose fiber still claims it
  // never mounted is the poison behind render-phase re-assembly of
  // committed DOM (in-place-reuse trap: insertion paths that skip commit
  // marking), so fail loudly at the commit that minted it.
  function assertPlacedHostCommitParity(node: F | null, placed: boolean): void {
    for (let child = node; child !== null; child = child.sibling) {
      const childPlaced = placed || (child.flags & PlacementFlag) !== 0;
      if (childPlaced && isHost(child) && child.committedProps === null) {
        throw parityError(
          "a placed host fiber has no committed props after the mutation phase (a subtree insertion skipped commit marking).",
        );
      }
      if (childPlaced || (child.subtreeFlags & PlacementFlag) !== 0) {
        assertPlacedHostCommitParity(child.child, childPlaced);
      }
    }
  }

  function assertDataDependencyCommitParity(node: F | null): void {
    assertNoPendingWork(
      node,
      (cursor) => (cursor.flags & DataDependencyFlag) !== 0,
      "a fiber with dirty data dependencies",
    );
  }

  // Each commit pass clears the flags it owns, so a flag left behind means the
  // commit index never listed that fiber.
  function assertNoPendingWork(
    node: F | null,
    pending: (cursor: F) => boolean,
    subject: string,
  ): void {
    walkFiberForest(node, (cursor) => {
      if (pending(cursor))
        throw parityError(`${subject} was missing from the commit index.`);
      return (cursor.flags & AdoptedFlag) === 0;
    });
  }

  function deleteFiberDataOwner(node: F, root: R): void {
    const store = root.dataStore;
    const suspended = root.suspendedDataReads;
    for (let i = suspended.length - 1; i >= 0; i -= 1) {
      if (suspended[i].owner === node) {
        store.releaseDataReads(suspended.splice(i, 1)[0].reads);
      }
    }
    if (hasDataReads) store.releaseDataOwner(node);
    const state = fiberActivityState(node);
    if (state !== null) root.hiddenStates.delete(state);
  }

  function dehydratedActivityBoundary(node: F): Instance | null {
    return node.tag === ActivityTag
      ? ((node.boundaryState as ActivityState<Instance> | null)?.dehydrated
          ?.boundary ?? null)
      : null;
  }

  function remove(node: F, parent: Parent<Container, Instance>): void {
    // Retained mount attempts can be reconciled away without ever acquiring
    // host ownership. Their hooks and return links are retired by deletion,
    // but their speculative instances must not remove or release live content.
    if (
      (isHost(node) || node.tag === PortalTag) &&
      node.committedProps === null
    ) {
      return;
    }
    const dehydratedActivity = dehydratedActivityBoundary(node);
    if (dehydratedActivity !== null) {
      host.removeChild(parent, dehydratedActivity);
      return;
    }

    const boundary = dehydratedSuspenseBoundary(node);
    if (
      boundary !== null &&
      host.removeDehydratedSuspenseBoundary !== undefined
    ) {
      host.removeDehydratedSuspenseBoundary(boundary);
      return;
    }

    if (node.tag === PortalTag) {
      const target = portalTarget(node);
      for (let child = node.child; child !== null; child = child.sibling) {
        remove(child, target);
      }
      host.removePortalContainer?.(target);
      return;
    }

    if (node.tag === AssetsTag) releaseAssetResources(node);

    if (isHoistedFiber(node)) {
      releaseHoistedInstance(node);
      return;
    }

    if (isSingletonFiber(node)) {
      const instance = node.stateNode as Instance;
      for (let child = node.child; child !== null; child = child.sibling) {
        remove(child, instance);
      }
      singletonHost.releaseSingletonInstance(instance, node.committedProps!);
      return;
    }

    if (isHost(node)) {
      releaseDetachedChildren(node);
      host.removeChild(parent, hostNode(node));
      return;
    }

    for (let child = node.child; child !== null; child = child.sibling) {
      remove(child, parent);
    }
  }

  // Removing a host node doesn't remove its portals or release asset owners.
  // Preserve portal-before-asset teardown order even in a mixed subtree.
  function releaseDetachedChildren(parent: F): void {
    if (parent.subtreeFlags & PortalStaticFlag)
      releaseDescendants(parent.child, PortalStaticFlag);
    if (parent.subtreeFlags & OutOfBandStaticFlag)
      releaseDescendants(parent.child, OutOfBandStaticFlag);
  }

  function releaseDescendants(node: F | null, mask: Flag): void {
    for (let child = node; child !== null; child = child.sibling) {
      if (child.tag === PortalTag) {
        if (mask === PortalStaticFlag) remove(child, portalTarget(child));
        continue;
      }
      if (child.flags & mask) {
        if (isHoistedFiber(child)) {
          if (child.committedProps !== null) releaseHoistedInstance(child);
          continue;
        }
        releaseAssetResources(child);
      }
      if (child.subtreeFlags & mask) releaseDescendants(child.child, mask);
    }
  }

  function releaseHoistedInstance(node: F): void {
    hoistedHost.removeHoistedInstance(
      node.stateNode as Instance,
      assetOwner(node),
    );
  }

  function releaseAssetResources(node: F): void {
    if (
      node.committedProps === null ||
      host.commitAssetResources === undefined
    ) {
      return;
    }
    host.commitAssetResources(
      node.committedProps.assets as FigAssetResourceList,
      null,
      assetOwner(node),
    );
    node.committedProps = null;
  }

  function hostParent(
    node: F,
    skipPortals = false,
  ): Parent<Container, Instance> {
    return hostParentFor(hostParentFiber(node, skipPortals));
  }

  function hostParentFiber(node: F, skipPortals = false): F {
    let parent = node.return;
    for (; parent !== null; parent = parent.return) {
      if (skipPortals && parent.tag === PortalTag) continue;
      if (isHostParent(parent)) break;
    }
    if (__DEV__ && parent === null)
      throw new Error("Could not find a host parent for fiber.");
    return parent!;
  }

  function hostAncestorTypes(node: F): string[] {
    const ancestors: string[] = [];

    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (parent.tag === HostTag) {
        ancestors.push(String(parent.type));
        continue;
      }

      // Fiber ancestry ends at portals and roots; seed the container's own
      // tag so nesting against the render target is still validated.
      if (parent.tag === PortalTag || parent.tag === RootTag) {
        const container = host.containerType?.(hostParentFor(parent));
        if (container != null) ancestors.push(container);
        break;
      }
    }

    return ancestors;
  }

  function hostSibling(
    root: R,
    node: F,
  ): HostNode<Instance, TextInstance> | null {
    // Root hydration recovery removes every existing host sibling before
    // placement. Keep the flag live through mutations so none of those
    // detached nodes can become an insertion anchor.
    if (root.clearContainerBeforeCommit) return null;

    const dehydratedBoundary =
      ((root.current.subtreeFlags | root.finishedWork!.subtreeFlags) &
        DehydratedStaticFlag) !==
      0
        ? dehydratedSuspenseParent(node)
        : null;
    if (dehydratedBoundary !== null) return dehydratedBoundary.start;

    for (let cursor = node; ; cursor = cursor.return!) {
      const parent = cursor.return;
      if (parent === null) return null;
      const partial = (parent.flags & PartialChildrenFlag) !== 0;
      const known = hostAnchors?.get(cursor);
      const found =
        known !== undefined
          ? known.host
          : firstHostNode(
              partial ? permanentOf(cursor).sibling : cursor.sibling,
              partial ? cursor.sibling : null,
              cursor,
            );
      if (found !== null || isHostParent(parent)) return found;
    }
  }

  // Walks a partial list like summarizeChildren, from any child onward. Placing
  // goes forward, so whatever is searched from a child that this passes gives
  // the same result. Without remembering it, many placements in a row would
  // each go past all the others.
  function firstHostNode(
    first: F | null,
    visited: F | null,
    from: F | null = null,
  ): HostNode<Instance, TextInstance> | null {
    let anchor: { host: HostNode<Instance, TextInstance> | null } | null = null;
    for (let child = first; child !== null;) {
      const next: F | null = child.sibling;
      if (visited?.alternate === child) {
        child = visited;
        visited = child.sibling;
      }
      const placed = (child.flags & PlacementFlag) !== 0;
      if (isHost(child)) {
        if (!placed && !isHoistedFiber(child)) {
          if (anchor !== null) anchor.host = hostNode(child);
          return hostNode(child);
        }
      } else {
        if (!placed && child.tag !== PortalTag) {
          const found =
            dehydratedActivityBoundary(child) ??
            committedDehydratedSuspense(child)?.start ??
            ((child.flags & PartialChildrenFlag) !== 0
              ? firstHostNode(child.alternate!.child, child.child)
              : child.child !== null
                ? firstHostNode(child.child, null)
                : null);
          if (found !== null) {
            if (anchor !== null) anchor.host = found;
            else if (from !== null)
              (hostAnchors ??= new Map()).set(from, { host: found });
            return found;
          }
        }
      }
      if (anchor === null) {
        anchor = { host: null };
        hostAnchors ??= new Map();
        if (from !== null) hostAnchors.set(from, anchor);
      }
      hostAnchors!.set(child, anchor);
      child = next;
    }
    return null;
  }

  function dehydratedSuspenseParent(
    node: F,
  ): DehydratedSuspenseBoundary<Instance, TextInstance> | null {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      if ((parent.flags & HydrationFlag) !== 0) {
        const boundary = dehydratedSuspenseBoundary(parent.alternate);
        if (
          boundary !== null &&
          (boundary.status !== "completed" || boundary.forceClientRender)
        ) {
          return boundary;
        }
      }

      if (isHostParent(parent)) return null;
    }

    return null;
  }

  function isHostParent(node: F): boolean {
    return (
      node.tag === RootTag || node.tag === HostTag || node.tag === PortalTag
    );
  }

  function hostParentFor(node: F): Parent<Container, Instance> {
    if (node.tag === RootTag) return (node.stateNode as R).container;
    if (node.tag === HostTag) return node.stateNode as Instance;
    return portalTarget(node);
  }

  // The server HTML that this commit finds on the page, also if it hydrates it.
  function committedDehydratedSuspense(
    node: F,
  ): DehydratedSuspenseBoundary<Instance, TextInstance> | null {
    return dehydratedSuspenseBoundary(
      (node.flags & WorkFiberFlag) !== 0 ? node.alternate : node,
    );
  }

  function dehydratedSuspenseBoundary(
    node: F | null | undefined,
  ): DehydratedSuspenseBoundary<Instance, TextInstance> | null {
    const state = fiberSuspenseState(node);
    return state?.kind === "dehydrated" ? state.boundary : null;
  }

  function fiberBoundaryState<T>(
    node: F | null | undefined,
    tag: Tag,
  ): T | null {
    return node?.tag === tag ? (node.boundaryState as T | null) : null;
  }

  function fiberSuspenseState(
    node: F | null | undefined,
  ): SuspenseState<Container, Instance, TextInstance> | null {
    return fiberBoundaryState(node, SuspenseTag);
  }

  function fiberErrorBoundaryState(
    node: F | null | undefined,
  ): ErrorBoundaryState | null {
    return fiberBoundaryState(node, ErrorBoundaryTag);
  }

  function fiberActivityState(
    node: F | null | undefined,
  ): ActivityState<Instance> | null {
    return fiberBoundaryState(node, ActivityTag);
  }

  function ensureFiberActivityState(node: F): ActivityState<Instance> {
    const current = fiberActivityState(node);
    if (current !== null) return current;

    const state: ActivityState<Instance> = {
      hidden: false,
      dehydrated: null,
      parkedOffscreen: false,
    };
    node.boundaryState = state;
    return state;
  }

  function scheduleFiber(node: F, lane: Lane): void {
    markLanes(node, lane);
    const root =
      node.tag === RootTag
        ? (node.stateNode as R)
        : scheduleParentPath(node, lane);
    if (root === null) return;

    markRootPending(root, lane);
    scheduleOrBatchRoot(root);
  }

  function scheduleParentPath(node: F, lane: Lanes): R | null {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      markChildLanes(parent, lane);

      if (parent.tag === RootTag) {
        return parent.stateNode as R;
      }
    }

    return null;
  }

  function attachPing(root: R, thenable: Thenable, lanes: Lanes): void {
    if (lanes === NoLanes) return;

    const previousLanes = root.suspendedThenables.get(thenable) ?? NoLanes;
    root.suspendedThenables.set(thenable, previousLanes | lanes);

    if (previousLanes !== NoLanes) return;
    attachThenableRetry(thenable, () => ping(root, thenable));
  }

  function ping(root: R, thenable: object): void {
    const lanes = root.suspendedThenables.get(thenable) ?? NoLanes;
    if (lanes === NoLanes) return;

    root.suspendedThenables.delete(thenable);
    markRootPinged(root, lanes);
    pendingRoots.add(root);
    scheduleRoot(root);
  }

  function findErrorBoundary(node: F): F | null {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (parent.tag === ErrorBoundaryTag && parent.boundaryState === null) {
        return parent;
      }
    }

    return null;
  }

  function captureSuspenseBoundary(
    root: R,
    boundary: F,
    thenable: Thenable,
  ): F | null {
    const lanes = root.renderLanes;
    const checkpoint = boundary.renderCheckpoint!;
    // Two pings per suspension. The root ping is identity-free: if this
    // render never commits (preserved suspension, restart, interruption),
    // the resolved thenable revives the suspended lanes at the root, and it
    // no-ops once the lanes committed (markRootPinged masks by
    // suspendedLanes). The boundary retry is recorded here but attached only
    // at commit, to the fiber identity the commit blessed.
    attachPing(root, thenable, lanes);

    // An alternate alone does not mean committed: inside a suspended boundary it
    // can be what an earlier attempt left. Then an ancestor is still mounting.
    let mounting: F | null = boundary;
    while (mounting !== null && mounting.alternate !== null)
      mounting = mounting.return;
    if (
      mounting === null &&
      boundary.alternate!.boundaryState === null &&
      (includesOnlyTransitions(lanes) || lanes === DeferredLane)
    ) {
      // The attempt is about to be discarded, but the transition still waits
      // for this data. Transfer boundary-owned reads to the boundary (so
      // deleting it releases them independently) and any reads from earlier
      // speculative siblings/captures to a root-level hold so attempt disposal
      // cannot evict a sibling push-only watch and trigger a retry loop.
      holdSuspendedDataReads(
        root,
        permanentOf(boundary),
        lanes,
        readKeys(root.attempt, checkpoint.readers),
      );
      if (checkpoint.readers > 0) {
        holdSuspendedDataReads(
          root,
          root.current,
          lanes,
          readKeys(root.attempt, 0, checkpoint.readers),
        );
      }
      markRootSuspended(root, lanes);
      throw PreservedSuspense;
    }

    const hydratingScope =
      root.hydrationScope?.kind === "suspense" &&
      root.hydrationScope.boundary === boundary
        ? root.hydrationScope
        : null;
    const current = mounting === null ? boundary.alternate : null;
    const currentPrimary = suspensePrimaryFiber(current);
    // An outer fallback owns wakeups from any discarded inner boundaries.
    const retries = root.attempt.retries;
    for (let i = checkpoint.retries; i < retries.length; i++)
      retries[i].boundary = boundary;
    const suspendedReads =
      root.attempt.readers.length > checkpoint.readers
        ? readKeys(root.attempt, checkpoint.readers)
        : null;
    // Only a fallback retaining a committed primary will replay its queues.
    rollbackBoundaryCommitWork(
      root,
      boundary,
      currentPrimary === null ? NoLanes : lanes,
    );
    if (suspendedReads?.length) {
      const reads = dataReads(root.attempt, boundary);
      for (const key of suspendedReads) root.dataStore.holdDataRead(reads, key);
    }
    record(root.attempt, boundary, hasDataReads ? DataDependencyFlag : NoFlags);
    retries.push({ boundary, thenable, lanes });

    if (hydratingScope !== null) {
      const dehydrated = hydratingScope.state;
      // Hydrating this boundary suspended. Abandon the attempt and stay
      // dehydrated so the server-rendered content survives; the retry
      // recorded above re-attempts hydration once the thenable settles, so
      // commit-time dehydrated retry scheduling must skip the boundary until
      // then. Writing a new state on the WIP fiber leaves the committed
      // alternate untouched if this render is later discarded.
      deactivateHydration(root);
      boundary.boundaryState = { ...dehydrated, retrySuppressed: true };
      boundary.flags &= ~HydrationFlag;
      boundary.child = null;
      return completeUnit(root, boundary);
    }

    // The attempt began by deleting the previous fallback. Keep it if it is on
    // screen; one that was never shown is replaced, so deletion retires it.
    if (current !== null) {
      boundary.deletions = null;
      boundary.flags &= ~DeletionFlag;
    }

    if (currentPrimary !== null) {
      let revealed: Set<F> | undefined;
      if (boundary.child !== null) {
        walkFiberForest(boundary.child.child, (wip) => {
          if ((wip.flags & AdoptedFlag) !== 0) return false;
          if (wip.tag === ActivityTag && wip.type !== null) {
            if (isHiddenBoundary(wip)) return false;
            if (wip.alternate !== null && isHiddenBoundary(wip.alternate)) {
              (revealed ??= new Set()).add(wip.alternate);
            }
          }
          return true;
        });
      }
      boundary.boundaryState = {
        kind: "fallback",
        primaryChild: null,
        revealed,
      };
      const primary = suspensePrimaryWorkInProgress(
        boundary,
        currentPrimary,
        "hidden",
        currentPrimary.child,
      );
      // Render may be abandoned: share the committed forest without changing
      // its parent links until this primary actually commits.
      primary.child = currentPrimary.child;
      // Retained hidden descendants advertise no live commit work, but keep
      // static reachability (dehydrated boundaries, portals, out-of-band,
      // live hooks) so post-commit sweeps and deletion teardown still see them.
      primary.subtreeFlags =
        currentPrimary.subtreeFlags &
        (DehydratedStaticFlag |
          PortalStaticFlag |
          LiveHookStaticFlag |
          OutOfBandStaticFlag);
      record(root.attempt, primary);
      primary.flags |= VisibilityFlag;
      primary.memoizedProps = primary.props;
      // The hidden primary is committed but not begun/completed this pass, so
      // its lanes are not recomputed — clear them (and the boundary will not see
      // OffscreenLane work blocked behind the still-suspended boundary).
      primary.lanes = NoLanes;
      primary.childLanes = NoLanes;
      boundary.child = primary;

      const fallback = suspenseFallbackWorkInProgress(
        boundary,
        currentPrimary.sibling,
        1,
      );
      primary.sibling = fallback;
      return fallback;
    }

    // There is no committed primary on an initial suspension. Keep the partial
    // render only as retry input; committing it hidden would publish an
    // incomplete host tree.
    boundary.boundaryState = {
      kind: "fallback",
      primaryChild:
        boundary.child?.tag === ActivityTag && boundary.child.type === null
          ? boundary.child.child
          : boundary.child,
    };
    const fallback = suspenseFallbackWorkInProgress(
      boundary,
      suspenseFallbackFiber(current),
      0,
    );
    boundary.child = fallback;
    return fallback;
  }

  function captureErrorBoundary(
    root: R,
    boundary: F,
    error: unknown,
    source: F,
  ): F | null {
    rollbackBoundaryCommitWork(root, boundary);
    record(root.attempt, boundary);
    const state = createErrorBoundaryState(error, source);
    boundary.boundaryState = state;
    reconcileCurrentChildren(
      boundary,
      errorBoundaryFallback(boundary, state),
      root,
    );
    return boundary.child ?? completeUnit(root, boundary);
  }

  function rollbackBoundaryCommitWork(
    root: R,
    boundary: F,
    retryLanes = NoLanes,
  ): void {
    // What it shows instead is new work.
    root.kept?.delete(boundary);
    const checkpoint = boundary.renderCheckpoint!;
    const commitIndex = root.attempt.commitIndex;
    for (let i = checkpoint.work; i < commitIndex.length; i += 1) {
      const owner = commitIndex[i];
      if (fiberErrorBoundaryState(owner)?.didReport !== false) continue;
      // A caught render error belongs to the abandoned attempt, not to the
      // partial tree Suspense may reuse. Retry its primary from scratch.
      owner.boundaryState = null;
      owner.child = null;
      // Stable ancestors must descend to that primary on any retry lane.
      for (
        let frame: F | null = owner;
        frame !== null && frame !== boundary;
        frame = frame.return
      ) {
        frame.memoizedProps = null;
      }
    }
    rollback(
      root.attempt,
      checkpoint,
      retryLanes,
      boundary.tag === SuspenseTag,
    );
  }

  function captureCommittedErrorBoundary(
    root: R,
    boundary: F,
    error: unknown,
    source: F,
  ): void {
    root.committedCaughtErrors.push(boundary);
    const state = createErrorBoundaryState(error, source);
    boundary.boundaryState = state;
    if (boundary.alternate !== null) boundary.alternate.boundaryState = state;
  }

  function createErrorBoundaryState(
    error: unknown,
    source: F,
  ): ErrorBoundaryState {
    return {
      error,
      info: errorInfoFor(source, error),
      didReport: false,
    };
  }

  function findSuspendedDataReads(root: R, owner: F, lanes: Lanes) {
    return root.suspendedDataReads.find(
      (item) => item.lanes === lanes && item.owner === owner,
    );
  }

  function holdSuspendedDataReads(
    root: R,
    owner: F,
    lanes: Lanes,
    keys: Iterable<string>,
  ): void {
    let held: (typeof root.suspendedDataReads)[number] | undefined;
    for (const key of keys) {
      if (held === undefined) {
        held = findSuspendedDataReads(root, owner, lanes);
        if (held === undefined) {
          held = { owner, lanes, reads: new Map() };
          root.suspendedDataReads.push(held);
        }
      }
      root.dataStore.holdDataRead(held.reads, key);
    }
  }

  // Boundary retries attach here, after the tree flipped: the recorded fiber
  // is in the committed tree by construction, so no tree-membership question
  // ever arises. A retry that fires after the boundary is deleted no-ops in
  // scheduleFiber, because deletion teardown severs the deleted subtree's
  // upward links and root lookup finds nothing.
  function attachCommittedSuspenseRetries(
    root: R,
    retries: readonly PendingSuspenseRetry<Container, Instance, TextInstance>[],
  ): void {
    for (const { boundary: work, thenable, lanes } of retries) {
      const boundary = permanentOf(work);
      // A boundary that re-suspends on a still-pending thenable in a later
      // commit would otherwise stack duplicate listeners; one is enough.
      let attached = root.attachedSuspenseRetries.get(thenable);
      if (attached === undefined) {
        attached = new WeakSet();
        root.attachedSuspenseRetries.set(thenable, attached);
      }
      if (attached.has(boundary)) continue;
      attached.add(boundary);

      const retry = () => scheduleFiber(boundary, suspenseRetryLane(lanes));
      attachThenableRetry(thenable, retry);
    }
  }

  // Context propagation is lazy: providers push new values without walking
  // their subtree, so a subtree about to be skipped is the only place a stale
  // consumer could get stranded. Every skip point (clean-childLanes bailout)
  // checks the providers above it and marks the consumers it is about to skip.
  // Consumers that are begun anyway are covered by canBailout's memoized
  // dependency check, so no eager walk is needed. Returns whether the node's
  // childLanes now intersect the render lanes; the early-false paths rely on
  // the caller only asking when childLanes were already clean.
  function lazilyPropagateParentContextChanges(node: F, root: R): boolean {
    if ((node.flags & ContextPropagationFlag) !== 0) return false;

    const current = node.alternate!;
    if (current.contextMask === 0 || current.child === null) return false;

    const contexts = changedParentContexts(node);
    node.flags |= ContextPropagationFlag;
    if (contexts === null) return false;

    for (const context of contexts) {
      if ((current.contextMask & contextBit(context)) === 0) {
        continue;
      }

      for (
        let child: F | null = current.child;
        child !== null;
        child = child.sibling
      ) {
        markContextConsumers(child, current, context, root.renderLanes);
      }
    }

    return includesSomeLane(node.childLanes, root.renderLanes);
  }

  function changedParentContexts(node: F): FigContext<unknown>[] | null {
    let seen =
      node.tag === ContextProviderTag
        ? [node.type as FigContext<unknown>]
        : null;
    let changed: FigContext<unknown>[] | null = null;

    for (let parent = node.return; parent !== null; parent = parent.return) {
      if ((parent.flags & ContextPropagationFlag) !== 0) break;
      if (parent.tag !== ContextProviderTag) continue;

      const context = parent.type as FigContext<unknown>;
      if (seen !== null && seen.includes(context)) continue;
      (seen ??= []).push(context);
      if (changedContextProvider(parent)) {
        (changed ??= []).push(context);
      }
    }

    return changed;
  }

  function markContextConsumers(
    node: F,
    propagationRoot: F,
    context: FigContext<unknown>,
    lanes: Lanes,
  ): void {
    if (node.tag === ContextProviderTag && node.type === context) {
      return;
    }

    if (contextDependency(node, context) !== null) {
      markLanes(node, lanes);
      markParentPath(node, propagationRoot, lanes);
    }

    if ((node.contextMask & contextBit(context)) === 0) return;

    for (let child = node.child; child !== null; child = child.sibling) {
      markContextConsumers(child, propagationRoot, context, lanes);
    }
  }

  // Marks childLanes up to and including stopAt: stopAt is the skip point
  // whose childLanes gate whether its subtree is adopted or descended into.
  function markParentPath(node: F, stopAt: F, lanes: Lanes): void {
    for (
      let parent = node.return;
      parent !== null && parent !== stopAt;
      parent = parent.return
    ) {
      markChildLanes(parent, lanes);
    }

    markChildLanes(stopAt, lanes);
  }

  function markLanes(node: F, lane: Lane): void {
    node.lanes |= lane;
    if (node.alternate !== null) node.alternate.lanes |= lane;
  }

  function markChildLanes(node: F, lane: Lane): void {
    node.childLanes |= lane;
    if (node.alternate !== null) node.alternate.childLanes |= lane;
  }

  // A node keeps one permanent fiber for life. A render works on temporary
  // fibers, whose alternate is the permanent one; a mount has no committed
  // content to protect, so it renders straight into its permanent fiber.
  function permanentOf(node: F): F {
    return (node.flags & WorkFiberFlag) !== 0 ? node.alternate! : node;
  }

  function createWorkInProgress(current: F, props: Props): F {
    if (__DEV__ && (current.flags & WorkFiberFlag) !== 0)
      throw new Error(
        "Fig internal error: a temporary fiber outlived its render.",
      );
    const mountingHost =
      current.committedProps === null &&
      (isHost(current) || current.tag === PortalTag) &&
      (current.flags & HydrationFlag) === 0;
    const nextStateNode =
      mountingHost &&
      (current.flags & (HoistedStaticFlag | SingletonStaticFlag)) === 0
        ? null
        : current.stateNode;
    // The same shape as createFiber, written once: renders make many of these.
    const next: F = {
      tag: current.tag,
      type: current.type,
      key: current.key,
      props,
      memoizedProps: current.memoizedProps,
      committedProps: current.committedProps,
      memoizedState: current.memoizedState,
      stateNode: nextStateNode,
      return: current.return,
      child: null,
      sibling: null,
      index: current.index,
      slot: current.slot,
      alternate: current,
      flags:
        (current.flags &
          (HoistedStaticFlag |
            SingletonStaticFlag |
            LiveHookStaticFlag |
            OutOfBandStaticFlag)) |
        (mountingHost ? PlacementFlag : NoFlags) |
        WorkFiberFlag,
      subtreeFlags: NoFlags,
      deletions: null,
      lanes: current.lanes,
      childLanes: current.childLanes,
      effects: null,
      contextDependencies: current.contextDependencies,
      contextMask: current.contextMask,
      boundaryState: current.boundaryState,
      hiddenPrimaryChild: null,
    };
    current.alternate = next;

    return next;
  }

  // A list of children in the same places can leave out the ones this render
  // has no reason to visit: no fiber, no begin, and no commit walk for them.
  function canLeaveOutChildren(root: R, parent: F): boolean {
    return (
      (parent.flags & WorkFiberFlag) !== 0 &&
      !root.fullChildren &&
      root.hydrationScope === null &&
      !root.clearContainerBeforeCommit &&
      // A host predicate may throw into this boundary, not past it.
      parent.tag !== ErrorBoundaryTag &&
      // An assembled host collects its children's instances again.
      (!isHost(parent) || parent.committedProps !== null)
    );
  }

  // Whether begin would do anything but adopt this child. A left-out child never
  // reaches begin, so anything new that begin does before it adopts a fiber
  // needs a check here too, or that work is silently skipped.
  function hasWork(root: R, child: F): boolean {
    return (
      !canBailout(child, child, root) ||
      includesSomeLane(child.childLanes, root.renderLanes) ||
      (child.contextMask & root.changedContextMask) !== 0 ||
      ((child.tag === HostTag || child.tag === AssetsTag) &&
        (child.committedProps === null ||
          (child.tag === HostTag &&
            host.shouldCommitUpdate?.(
              child.type as string,
              child.committedProps,
              child.props,
            ) === true)))
    );
  }

  function isSameChild(fiber: F, child: NormalizedChild): boolean {
    if (isValidElement(child)) {
      return (
        fiber.type === child.type &&
        fiber.props === child.props &&
        (!__DEV__ || matchesComponentFamily(fiber.type, child.type))
      );
    }
    return (
      typeof child === "string" &&
      fiber.tag === TextTag &&
      fiber.props.nodeValue === child &&
      fiber.committedProps?.nodeValue === child
    );
  }

  function cloneChildFibers(root: R, parent: F): void {
    let current = parent.alternate!.child;
    let previous: F | null = null;
    const partial = canLeaveOutChildren(root, parent);
    parent.child = null;
    parent.deletions = null;
    parent.flags &= ~PartialChildrenFlag;

    while (current !== null) {
      if (partial && !hasWork(root, current)) {
        parent.flags |= PartialChildrenFlag;
        current = current.sibling;
        continue;
      }
      const next = createWorkInProgress(current, current.props);
      next.return = parent;

      previous = appendChild(parent, previous, next);
      current = current.sibling;
    }
  }

  function appendChild(parent: F, previous: F | null, child: F): F {
    if (previous === null) parent.child = child;
    else previous.sibling = child;
    return child;
  }

  // Check type and select props together to avoid repeating brand checks.
  function reuseChild(fiber: F, child: NormalizedChild): F | null {
    if (isValidElement(child)) {
      const matches = __DEV__
        ? matchesComponentFamily(fiber.type, child.type)
        : fiber.type === child.type;
      return matches ? createWorkInProgress(fiber, child.props) : null;
    }
    if (typeof child === "string") {
      if (fiber.tag !== TextTag) return null;
      return createWorkInProgress(
        fiber,
        fiber.props.nodeValue === child ? fiber.props : { nodeValue: child },
      );
    }
    if (isPortal(child)) {
      return fiber.tag === PortalTag && fiber.props.target === child.target
        ? createWorkInProgress(fiber, portalProps(child))
        : null;
    }
    return fiber.tag === ThenableTag
      ? createWorkInProgress(fiber, { thenable: child })
      : null;
  }

  function fiberFrom(child: NormalizedChild): F {
    if (isValidElement(child)) {
      return createFiber(tagFor(child), child.type, child.key, child.props);
    }
    if (typeof child === "string") {
      return createFiber(TextTag, null, null, { nodeValue: child });
    }
    if (isPortal(child)) {
      return createFiber(PortalTag, null, child.key, portalProps(child));
    }
    return createFiber(ThenableTag, null, null, { thenable: child });
  }

  function portalTarget(node: F): Parent<Container, Instance> {
    return node.props.target as Parent<Container, Instance>;
  }

  function rootOf(node: F): R {
    const root = rootOfOrNull(node);
    if (__DEV__ && root === null)
      throw new Error("Could not find a root for fiber.");
    return root!;
  }

  // Deletion teardown severs return pointers, so fibers held past unmount
  // (transition starters, stale closures) legitimately have no root. Paths
  // reachable from user code after unmount take this form; render- and
  // commit-time paths keep the throwing rootOf invariant.
  function rootOfOrNull(node: F): R | null {
    for (let parent: F | null = node; parent !== null; parent = parent.return) {
      if (parent.tag === RootTag) return parent.stateNode as R | null;
    }

    return null;
  }

  function errorInfoFor(node: F, error?: unknown): ErrorInfo {
    const dataResourceKeys =
      error === undefined ? undefined : dataResourceKeysForError(error);

    return dataResourceKeys === undefined
      ? { componentStack: componentStackFor(node) }
      : { componentStack: componentStackFor(node), dataResourceKeys };
  }

  function queueRecoverableError(
    root: R,
    node: F,
    error: unknown,
    details: RecoverableDetails,
  ): void {
    root.recoverableErrors.push({
      error,
      info: { ...details, componentStack: componentStackFor(node) },
    });
  }

  function componentStackFor(node: F): string {
    const frames: string[] = [];

    for (let fiber: F | null = node; fiber !== null; fiber = fiber.return) {
      const name = componentStackName(fiber);
      if (name !== null) frames.push(`    at ${name}`);
    }

    return frames.length === 0 ? "" : `\n${frames.join("\n")}`;
  }

  function componentStackName(node: F): string | null {
    switch (node.tag) {
      case FunctionTag:
        return devtoolsTypeName(node.type, "Anonymous");
      case ContextProviderTag:
        return `${devtoolsTypeName(node.type, "Context")}.Provider`;
      case SuspenseTag:
        return "Suspense";
      case ErrorBoundaryTag:
        return "ErrorBoundary";
      case ViewTransitionTag:
        return "ViewTransition";
      case PortalTag:
        return "Portal";
      case AssetsTag:
        return "Assets";
      default:
        return null;
    }
  }

  return {
    batchedUpdates,
    flushDiscreteUpdates: () => flushSyncWork("sync", true),
    createRoot,
    hydrateRoot,
    hydrateTarget,
    flushSync,
    installCommitCoordinator,
    scheduleRefresh,
  };

  // Re-render every mounted instance of a changed component family. Updated
  // families re-render in place (hook state preserved); stale families (hook
  // signature changed) remount via their parent. The refresh runtime swaps each
  // family's `current` before calling this.
  // Each refresh function wraps its whole body in a block-form dev gate
  // (not an early return: esbuild only drops the bodies — and with them the
  // machinery — via parse-time branch elimination) so production builds ship
  // empty stubs.
  function scheduleRefresh(update: RefreshUpdate): void {
    if (__DEV__) {
      if (!hasRefreshHandler()) return;
      recordRefreshUpdate(update);
      if (
        mountedRoots!.size === 0 ||
        (update.staleFamilies.size === 0 && update.updatedFamilies.size === 0)
      ) {
        return;
      }

      let firstError: unknown;
      let hasError = false;
      for (const ref of mountedRoots!) {
        const root = ref.deref();
        if (root === undefined) {
          mountedRoots!.delete(ref);
          continue;
        }
        try {
          flushSync(() => {
            // A tree that has not committed may have used old versions.
            if (root.pendingCapture !== null && commitDepth === 0)
              interruptCapture(root);
            if (
              root.wip !== null ||
              (root.flags & RootParkedCommitFlag) !== 0
            ) {
              root.flags &= ~RootParkedCommitFlag;
              resetRootWork(root);
              scheduleOrBatchRoot(root);
            }
            if (crashedRoots!.has(root) && root.element !== null) {
              crashedRoots!.delete(root);
              updateRoot(root, root.element);
            } else {
              scheduleFamilyRefresh(root, root.current.child, update);
            }
          });
        } catch (error) {
          if (!hasError) {
            hasError = true;
            firstError = error;
          }
        }
      }
      if (hasError) throw firstError;
    }
  }

  function scheduleFamilyRefresh(
    root: R,
    firstChild: F | null,
    update: RefreshUpdate,
  ): void {
    if (__DEV__) {
      for (let node = firstChild; node !== null; node = node.sibling) {
        if (fiberSuspenseState(node)?.kind === "fallback") {
          // A suspended boundary is currently showing its fallback; refresh
          // only the fallback here so we don't force beginSuspense to tear
          // down and remount it. Primary fibers will pick up latest types and
          // family epochs automatically when the boundary retries.
          scheduleFamilyRefresh(root, suspenseFallbackFiber(node), update);
          continue;
        }

        if (fiberErrorBoundaryState(node) !== null) {
          let boundaries = refreshResetErrorBoundaries!.get(root);
          if (boundaries === undefined) {
            boundaries = new Set();
            refreshResetErrorBoundaries!.set(root, boundaries);
          }
          boundaries.add(node);
          scheduleFiber(node, hiddenSubtreeLane(node, SyncLane));
          continue;
        }

        if (node.tag === FunctionTag) {
          const family = refreshFamilyFor(node.type);
          if (family !== undefined) {
            if (update.staleFamilies.has(family)) {
              remountForRefresh(node);
            } else if (update.updatedFamilies.has(family)) {
              // Mark the instance dirty so render bailouts don't skip it.
              scheduleFiber(node, hiddenSubtreeLane(node, SyncLane));
            }
          }
        }

        scheduleFamilyRefresh(root, node.child, update);
      }
    }
  }

  // A stale component must drop its hook state. Re-render its parent so the
  // child reconciles as an incompatible type and remounts; for a top-level
  // component re-render the whole root.
  function remountForRefresh(node: F): void {
    if (__DEV__) {
      const parent = node.return;
      if (parent === null || parent.tag === RootTag) {
        const root = rootOf(node);
        updateRoot(root, root.element);
      } else {
        scheduleFiber(parent, hiddenSubtreeLane(parent, SyncLane));
      }
    }
  }

  function isHiddenBoundary(node: F): boolean {
    return node.tag === ActivityTag && activityHidden(node.props);
  }

  // `hidden` is whether a boundary above the visited one hides it.
  function visitVisibilityChanges(
    root: R,
    node: F | null,
    visit: (root: R, boundary: F, hidden: boolean) => void,
    hidden = false,
  ): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if (
        (cursor.flags & AdoptedFlag) !== 0 ||
        !hasAnyFlag(cursor, VisibilityFlag)
      ) {
        continue;
      }
      if ((cursor.flags & VisibilityFlag) !== 0) visit(root, cursor, hidden);
      if ((cursor.subtreeFlags & VisibilityFlag) !== 0) {
        visitVisibilityChanges(
          root,
          cursor.child,
          visit,
          hidden || isHiddenBoundary(cursor),
        );
      }
    }
  }

  function retireHiddenContent(root: R, boundary: F, hidden: boolean): void {
    if (!isHiddenBoundary(boundary) || boundary.child === null) return;
    const state = boundary.boundaryState as ActivityState<Instance>;
    if (boundary.type === null) state.hiddenByAttempt = root.attemptId;
    const suspenseState =
      boundary.type === null && boundary.return !== null
        ? fiberSuspenseState(boundary.return)
        : null;
    const revealed =
      suspenseState?.kind === "fallback" ? suspenseState.revealed : undefined;
    if (suspenseState?.kind === "fallback") {
      suspenseState.revealed = undefined;
    }
    let retryLanes = NoLanes;
    // Bailouts can leave descendants outside the commit index. Retire
    // the whole forest before cleanup in this or any sibling boundary.
    const hideForest = (first: F | null, collectRetry: boolean): void => {
      walkFiberForest(first, (owner) => {
        // Internal Suspense primaries park work until retry. Ordinary
        // Activity boundaries must retain their offscreen work.
        if (boundary.type === null) {
          if (includesSomeLane(owner.lanes | owner.childLanes, OffscreenLane)) {
            state.parkedOffscreen = true;
          }
          owner.lanes = NoLanes;
          owner.childLanes = NoLanes;
          const nestedHidden =
            isHiddenBoundary(owner) &&
            owner.type !== null &&
            !revealed?.has(owner);
          retryLanes |= trackHiddenHookUpdates(
            root,
            owner,
            collectRetry && !nestedHidden,
          );
          deactivateFiberHooks(owner, true);
          if (collectRetry && nestedHidden) {
            hideForest(owner.child, false);
            return false;
          }
        } else {
          deactivateFiberHooks(owner, false);
        }
        return true;
      });
    };
    hideForest(boundary.child, !hidden);
    if (retryLanes !== NoLanes && boundary.return !== null) {
      // Pending updates from other batches (such as an Idle/Transition
      // update that arrived before fallback) must still retry this
      // Suspense boundary when their batch commits on the visible tree.
      boundary.return.lanes |= retryLanes;
      scheduleParentPath(boundary.return, retryLanes);
    }
  }

  function applyVisibility(root: R, boundary: F, hidden: boolean): void {
    const boundaryHidden = isHiddenBoundary(boundary);
    const effectiveHidden = hidden || boundaryHidden;
    const state = boundary.boundaryState as ActivityState<Instance>;
    // Its own mode only: when an Activity around it reveals, this one does
    // not change, and no commit would correct the state.
    state.hidden = boundaryHidden;
    if (boundaryHidden) root.hiddenStates.add(state);
    else root.hiddenStates.delete(state);
    if (!effectiveHidden) state.parkedOffscreen = false;
    setSubtreeVisibility(boundary.child, effectiveHidden);
    if (effectiveHidden && boundary.child !== null)
      abortFiberEffects(boundary.child, true);
    if (
      !effectiveHidden &&
      includesSomeLane(boundary.childLanes, OffscreenLane)
    ) {
      // Pending hidden work upgrades to prompt processing on reveal.
      markRootPending(root, DefaultLane);
      markRootEntangled(root, DefaultLane | OffscreenLane);
      scheduleOrBatchRoot(root);
    }
  }

  function trackHiddenHookUpdates(
    root: R,
    owner: F,
    collectRetry: boolean,
  ): Lanes {
    let retryLanes = NoLanes;
    for (const hook of owner.memoizedState) {
      if (!isQueuedHook(hook)) continue;
      retryLanes |= trackHiddenUpdates(root, hook.baseQueue, collectRetry);
      retryLanes |= trackHiddenUpdates(root, hook.queue.pending, collectRetry);
    }
    return retryLanes;
  }

  function trackHiddenUpdates(
    root: R,
    updates: readonly HookUpdate<unknown>[] | null,
    collectRetry: boolean,
  ): Lanes {
    if (updates === null) return NoLanes;
    let retryLanes = NoLanes;
    for (const update of updates) {
      if (update.lane !== NoLane && update.lane !== OffscreenLane) {
        if (
          includesSomeLane(root.renderLanes, update.lane) &&
          update.attempt !== root.attemptId
        ) {
          // This commit includes the update even if rendering suspended before
          // reading it. Release it now: a later update can keep its lane pending.
          update.lane = NoLane;
        } else if (!root.hiddenUpdates.includes(update)) {
          root.hiddenUpdates.push(update);
        }
      }
      if (!collectRetry) continue;
      const lane = update.hiddenUpdate?.lane || update.lane;
      if (
        lane !== NoLane &&
        lane !== OffscreenLane &&
        (update.hiddenUpdate?.interleaved ||
          update.attempt === root.attemptId ||
          (!includesSomeLane(root.renderLanes, lane) &&
            includesSomeLane(root.pendingLanes, lane)))
      ) {
        retryLanes |= lane;
      }
    }
    return retryLanes;
  }

  // A null mode scans newly assembled content for nested hidden boundaries.
  // Ordinary hide/reveal leaves independently hidden subtrees untouched.
  function setSubtreeVisibility(node: F | null, hidden: boolean | null): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if (isHiddenBoundary(cursor)) {
        if (hidden === null) setSubtreeVisibility(cursor.child, true);
        else continue;
      } else if (hidden !== null) {
        if (isHost(cursor)) setHostVisibility(cursor, hidden);
        else if (cursor.tag === SuspenseTag) {
          const boundary = dehydratedSuspenseBoundary(cursor);
          if (boundary !== null)
            host.setDehydratedSuspenseVisibility?.(boundary, hidden);
        }
      }
      setSubtreeVisibility(cursor.child, hidden);
    }
  }

  function setHostVisibility(node: F, hidden: boolean): void {
    if (__DEV__) {
      requireHost(
        "Activity is",
        "hideInstance",
        "unhideInstance",
        "hideTextInstance",
        "unhideTextInstance",
      );
    }
    if (node.tag === HostTag) {
      if (hidden) activityHost.hideInstance(node.stateNode as Instance);
      else activityHost.unhideInstance(node.stateNode as Instance, node.props);
    } else if (hidden) {
      activityHost.hideTextInstance(node.stateNode as TextInstance);
    } else {
      activityHost.unhideTextInstance(
        node.stateNode as TextInstance,
        String(node.props.nodeValue),
      );
    }
  }

  function commitLiveHookInstances(root: R): void {
    for (const { candidate, committed, retryLanes } of root.attempt
      .queuedHooks) {
      const queue = candidate.queue;
      if (retryLanes === NoLanes) {
        acknowledgeQueue(queue, candidate.readThrough);
        // Entanglement survives speculative reads until their prefix commits.
        if (candidate.baseQueue === null && queue.pending === null) {
          queue.transitionLanes = NoLanes;
        }
      } else {
        // The hidden clone shares its committed hook. Publish retry lanes
        // only now; an abandoned fallback must leave rebase history intact.
        releaseQueueLanes(queue, candidate.readThrough, retryLanes);
        if (committed.baseQueue !== null) {
          committed.baseQueue = committed.baseQueue.map((update) =>
            !update.hiddenUpdate?.interleaved &&
            includesSomeLane(
              update.hiddenUpdate?.lane || update.lane,
              retryLanes,
            )
              ? { action: update.action, lane: NoLane }
              : update,
          );
        }
      }
    }

    for (const owner of root.attempt.commitIndex) {
      if ((owner.flags & LiveHookStaticFlag) === 0) continue;

      let hidden: boolean | undefined;
      for (const hook of owner.memoizedState) {
        if (isStableEventHook(hook)) {
          hook.memoizedState.instance.handler = hook.memoizedState.next;
        } else if (hook.kind === ActionStateHook) {
          const state = hook.memoizedState as ActionState<unknown, unknown[]>;
          state.instance.action = (
            hook as ActionHook<unknown, unknown[]>
          ).action;
          state.instance.value = state.value;
        } else if (hook.kind === OptimisticHook) {
          const optimistic = hook as OptimisticHookNode;
          const { queue, retired } = optimistic;
          hidden ??= isCommittedHidden(owner);
          queue.live = !hidden;
          if (retired !== null) {
            queue.entries = queue.entries.filter(
              ({ scope }) => !retired.has(scope),
            );
            optimistic.retired = null;
          }
        }
        const instance = liveHookInstance(hook);
        if (instance !== null) {
          hidden ??= isCommittedHidden(owner);
          instance.live = !hidden;
        }
      }
    }
  }

  // Bailed-out (cloned) fibers share their hook state objects with the last
  // rendered generation, so their instances already hold the published values
  // unless Suspense moves them under a hidden primary. Reveal rendering also
  // marks every visible descendant so hooks re-run and re-arm their own
  // effects and phase flags during render. This single dev walk proves both
  // invariants on every commit.
  function assertLiveHookInstanceParity(rootChild: F | null): void {
    const stack: Array<{ node: F; hidden: boolean; revealing: boolean }> = [];
    if (rootChild !== null) {
      stack.push({ node: rootChild, hidden: false, revealing: false });
    }
    while (stack.length > 0) {
      const { node, hidden, revealing } = stack.pop()!;
      for (let owner: F | null = node; owner !== null; owner = owner.sibling) {
        const visible = !hidden;
        for (const hook of owner.memoizedState) {
          if (isStableEventHook(hook)) {
            const instance = hook.memoizedState.instance;
            if (
              instance.handler !== hook.memoizedState.next ||
              instance.live !== visible
            ) {
              throw parityError(
                "a stable-event hook was not published by the commit index.",
              );
            }
            continue;
          }

          if (hook.kind === ActionStateHook) {
            const state = hook.memoizedState as ActionState<unknown, unknown[]>;
            if (
              state.instance.action !==
                (hook as ActionHook<unknown, unknown[]>).action ||
              state.instance.value !== state.value ||
              state.instance.live !== visible
            ) {
              throw parityError(
                "an action-state hook was not published by the commit index.",
              );
            }
            continue;
          }

          if (hook.kind === OptimisticHook) {
            const { queue } = hook as OptimisticHookNode;
            if (queue.live !== visible) {
              throw parityError(
                "an optimistic hook was not published by the commit index.",
              );
            }
            continue;
          }

          if (hook.kind === TransitionHook) {
            if (
              (hook.memoizedState as TransitionState).instance.live !== visible
            ) {
              throw parityError(
                "a transition hook was not published by the commit index.",
              );
            }
            continue;
          }

          if (isEffectHook(hook.kind)) {
            const effect = hook.memoizedState as Effect;
            if (effect.instance.live !== visible) {
              throw parityError(
                "an effect hook was not published by the commit index.",
              );
            }
            if (
              revealing &&
              visible &&
              effect.instance.controller === null &&
              (owner.effects === null ||
                !owner.effects.includes(effect) ||
                (owner.flags & effectPhaseFlag(effect.phase)) === 0)
            ) {
              throw parityError(
                "a revealed effect was not re-armed by render.",
              );
            }
          }
        }

        const nextHidden = hidden || isHiddenBoundary(owner);
        const nextRevealing =
          !nextHidden &&
          (revealing ||
            ((owner.flags & VisibilityFlag) !== 0 &&
              !activityHidden(owner.props)));
        if (
          owner.child !== null &&
          ((owner.flags & AdoptedFlag) === 0 || nextRevealing)
        ) {
          stack.push({
            node: owner.child,
            hidden: nextHidden,
            revealing: nextRevealing,
          });
        }
      }
    }
  }

  function isCommittedHidden(node: F): boolean {
    return commitHasHidden && isInsideHiddenBoundary(node);
  }

  function isInsideHiddenBoundary(node: F): boolean {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (isHiddenBoundary(parent)) return true;
    }

    return false;
  }

  function isStableEventHook(hook: Hook): hook is Hook<StableEventState> {
    return hook.kind === StableEventHook;
  }

  function retryInconsistentStores(root: R): boolean {
    if (!markInconsistentStores(root)) return false;
    resetRootWork(root);
    performRootWork(root, "sync");
    return true;
  }

  function markInconsistentStores(root: R): boolean {
    let inconsistent = false;
    const lane = getHighestPriorityLane(root.renderLanes);
    const hasHidden = rootHasHiddenBoundaries(root, root.finishedWork);
    for (const reads of root.attempt.readers) {
      const owner = reads.owner;
      if (hasHidden && isInsideHiddenBoundary(owner)) continue;
      let changed =
        reads.data !== undefined &&
        !root.dataStore.areDataDependenciesConsistent(reads.data);
      if (!changed && reads.stores !== undefined)
        changed = reads.stores.some(snapshotChanged);
      if (!changed) continue;
      inconsistent = true;
      // Preserve the render's lanes, but invalidate even props-equal readers
      // on both trees so the retry cannot adopt a stale committed snapshot.
      markLanes(owner, lane);
      scheduleParentPath(owner, lane);
    }
    if (inconsistent) recordStoreRetry(root);
    return inconsistent;
  }

  function recordStoreRetry(root: R): void {
    root.consecutiveStoreRetries += 1;
    if (root.consecutiveStoreRetries > nestedUpdateLimit) {
      throw new Error("Maximum update depth exceeded.");
    }
  }

  // Subscriptions under hidden boundaries are deferred until reveal.
  function externalStoreOwners(root: R): F[] {
    const owners: F[] = [];
    for (const cursor of root.attempt.commitIndex) {
      if (
        (cursor.flags & ExternalStoreFlag) !== 0 &&
        !isCommittedHidden(cursor)
      )
        owners.push(permanentOf(cursor));
    }
    return owners;
  }

  function commitExternalStores(root: R, owners: readonly F[]): void {
    let retry = false;
    for (const cursor of owners) {
      for (const hook of cursor.memoizedState) {
        if (
          isExternalStoreHook(hook) &&
          commitExternalStore(cursor, hook.memoizedState)
        ) {
          retry = true;
        }
      }
    }

    // Store retries can span scheduler callbacks. Count once per commit,
    // regardless of how many readers saw a change.
    if (retry) recordStoreRetry(root);
    else root.consecutiveStoreRetries = 0;
  }

  function assertExternalStoreCommitParity(
    node: F | null,
    owners: readonly F[],
  ): void {
    walkFiberForest(node, (cursor) => {
      if ((cursor.flags & AdoptedFlag) !== 0) return false;

      if (
        (cursor.flags & ExternalStoreFlag) !== 0 &&
        !owners.includes(permanentOf(cursor))
      ) {
        throw parityError(
          "an external-store hook was missing from the commit index.",
        );
      }

      return (
        !isHiddenBoundary(cursor) &&
        (cursor.subtreeFlags & ExternalStoreFlag) !== 0
      );
    });
  }

  function commitExternalStore(
    owner: F,
    state: ExternalStoreState<unknown, F>,
  ): boolean {
    const instance = state.instance;

    if (instance.committedSubscribe !== state.subscribe) {
      unsubscribeExternalStore(state);
      instance.committedSubscribe = state.subscribe;
    }

    instance.getSnapshot = state.getSnapshot;
    instance.owner = owner;
    instance.value = state.value;
    instance.unsubscribe ??= state.subscribe(() => {
      const lane = requestUpdateLane();
      scheduleExternalStoreIfChanged(
        instance.owner,
        instance,
        lane === DefaultLane ? SyncLane : lane,
      );
    });
    return scheduleExternalStoreIfChanged(instance.owner, instance, SyncLane);
  }

  function scheduleExternalStoreIfChanged(
    owner: F | null,
    instance: ExternalStoreInstance<unknown, F>,
    lane: Lane,
  ): boolean {
    if (owner === null || !snapshotChanged(instance)) return false;
    scheduleFiber(owner, lane);
    return true;
  }

  function snapshotChanged(read: {
    getSnapshot: () => unknown;
    value: unknown;
  }): boolean {
    try {
      return !Object.is(read.getSnapshot(), read.value);
    } catch {
      // Retry in render, where the nearest ErrorBoundary can handle it.
      return true;
    }
  }

  function finishedEffects(
    finishedWork: F,
    phase: EffectPhase,
  ): readonly Effect[] {
    const phaseFlag = effectPhaseFlag(phase);
    if ((finishedWork.subtreeFlags & phaseFlag) === 0) return EmptyEffects;
    const active: Effect[] = [];
    walkFiberForestPostOrder(
      finishedWork.child,
      (cursor) =>
        (cursor.flags & AdoptedFlag) === 0 &&
        !isHiddenBoundary(cursor) &&
        (cursor.subtreeFlags & phaseFlag) !== 0,
      (cursor) => {
        if (cursor.effects === null || (cursor.flags & phaseFlag) === 0) return;
        for (const effect of cursor.effects) {
          if (effect.phase === phase) active.push(effect);
        }
      },
    );
    return active;
  }

  function commitEffects(
    root: R,
    active: readonly Effect[],
    phase: typeof BeforeLayoutEffect | typeof BeforePaintEffect,
  ): void {
    if (active.length === 0) return;

    const runEffects = () => {
      const previousPhase = currentCommitEffectPhase;
      currentCommitEffectPhase = phase;
      try {
        flushEffectBatch(root, active, false);
      } finally {
        currentCommitEffectPhase = previousPhase;
      }
    };

    if (phase === BeforePaintEffect) {
      runWithPriority(SyncLane, runEffects);
    } else {
      runEffects();
    }
  }

  // Moves the finished render into the permanent fibers. This is the last
  // reader of transient flags, so it also clears them: adopted subtrees must
  // never expose stale commit state.
  function settle(root: R, finishedWork: F): void {
    for (const effect of finishedEffects(finishedWork, ReactiveEffect)) {
      effect.instance.pending = effect;
      root.pendingReactiveEffects.push(effect);
    }
    if (finishedWork.child === root.current.child)
      moveToPermanent(finishedWork, false);
    else settleTree(finishedWork, false);
  }

  // Hidden subtrees keep their deferred effects for reveal.
  function settleTree(top: F, hidden: boolean): void {
    const parents = [top];
    for (let parent = parents.pop(); parent; parent = parents.pop()) {
      const node = permanentOf(parent);
      // Permanent sibling links only change on structural updates (placements,
      // deletions, hydration, or boundary swaps) or mounts adopting a primary.
      const link =
        (parent.flags & PartialChildrenFlag) === 0 &&
        (parent !== node
          ? (parent.flags & DeletionFlag) !== 0 ||
            (parent.subtreeFlags & (PlacementFlag | HydrationFlag)) !== 0 ||
            node.child === null
          : (parent.subtreeFlags & WorkFiberFlag) !== 0);
      let previous: F | null = null;
      if (link && parent.child === null) node.child = null;
      for (let child = parent.child; child !== null;) {
        const next: F | null = child.sibling;
        if (link) {
          const permanent = permanentOf(child);
          permanent.return = node;
          permanent.sibling = null;
          previous = appendChild(node, previous, permanent);
        }
        if (
          (child.flags & WorkFiberFlag) !== 0
            ? child.child === child.alternate!.child
            : (child.subtreeFlags & ~StaticFlagsMask) === NoFlags
        ) {
          moveToPermanent(child, hidden);
        } else if (!hidden && isHiddenBoundary(child)) {
          settleTree(child, true);
        } else {
          parents.push(child);
        }
        child = next;
      }
      moveToPermanent(parent, hidden);
    }
  }

  function moveToPermanent(work: F, hidden: boolean): void {
    const node = permanentOf(work);
    if (!hidden && work.effects !== null) work.effects = null;
    if (work !== node) {
      if (__DEV__) node.type = work.type;
      node.props = work.props;
      node.memoizedProps = work.memoizedProps;
      node.committedProps = work.committedProps;
      node.stateNode = work.stateNode;
      node.index = work.index;
      node.slot = work.slot;
      node.flags = work.flags & StaticFlagsMask;
      node.subtreeFlags = work.subtreeFlags & StaticFlagsMask;
      node.lanes = work.lanes;
      node.childLanes = work.childLanes;
      node.contextMask = work.contextMask;
      node.alternate = null;
      if (node.tag === HostTag || node.tag === TextTag) return;
      node.memoizedState = work.memoizedState;
      node.effects = work.effects;
      node.contextDependencies = work.contextDependencies;
      node.boundaryState = work.boundaryState;
    } else {
      node.flags &= StaticFlagsMask;
      node.subtreeFlags &= StaticFlagsMask;
      if (node.tag === HostTag || node.tag === TextTag) return;
    }
    if (node.tag === SuspenseTag) {
      const state = fiberSuspenseState(node);
      if (state?.kind === "fallback" && state.primaryChild !== null)
        state.primaryChild = settleCapturedPrimary(state.primaryChild, node);
    }
  }

  function settleLinks(first: F | null, parent: F): F | null {
    let previous: F | null = null;
    let head: F | null = null;
    for (let child = first; child !== null;) {
      const next: F | null = child.sibling;
      const node = permanentOf(child);
      node.return = parent;
      node.sibling = null;
      if (previous === null) head = node;
      else previous.sibling = node;
      previous = node;
      child = next;
    }
    return head;
  }

  // A captured primary may have suspended anywhere, so its summaries cannot
  // prune the walk. Nothing in it was committed: only the retry reads it.
  function settleCapturedPrimary(first: F, parent: F): F {
    if (first.return === parent) return first;
    const stack: F[] = [];
    let temporary = false;
    for (let child: F | null = first; child !== null; child = child.sibling) {
      if ((child.flags & WorkFiberFlag) !== 0) temporary = true;
    }
    if (temporary) {
      walkFiberForestPostOrder(
        first,
        (cursor) =>
          (cursor.flags & WorkFiberFlag) === 0 ||
          cursor.child !== cursor.alternate!.child,
        (cursor) => stack.push(cursor),
      );
      for (const cursor of stack) {
        const node = permanentOf(cursor);
        if ((cursor.flags & PartialChildrenFlag) === 0)
          node.child = settleLinks(cursor.child, node);
        if (cursor !== node) moveToPermanent(cursor, true);
      }
    }
    return settleLinks(first, parent)!;
  }

  function scheduleReactiveEffects(root: R): void {
    if (
      root.pendingReactiveEffects.length === 0 ||
      (root.reactiveCallback !== null && !root.reactiveCallback.discarded)
    ) {
      return;
    }

    root.reactiveCallback = scheduleCallback(NormalPriority, () => {
      performReactiveEffects(root);
    });
  }

  // The standalone reactive flush has no performRoot frame around its
  // scheduler tick, so uncaught effect errors (handleEffectError rethrows
  // when no ancestor boundary exists) are routed here exactly like
  // performRoot's catch: clear the committed UI, report to onUncaughtError,
  // and keep the error out of the scheduler tick — a throw there would
  // strand queued tasks until the next scheduleCallback. Boundary-captured
  // errors never reach the catch; they schedule the boundary instead.
  function performReactiveEffects(root: R): void {
    try {
      flushReactiveEffects(root);
    } catch (error) {
      handleUncaughtRootError(root, error);
    }
  }

  function flushReactiveEffects(root: R): void {
    root.reactiveCallback?.cancel();
    root.reactiveCallback = null;

    const effects = root.pendingReactiveEffects;
    if (effects.length === 0) return;
    root.pendingReactiveEffects = [];
    flushEffectBatch(root, effects, true);
  }

  function flushEffectBatch(
    root: R,
    effects: readonly Effect[],
    requirePending: boolean,
  ): void {
    const ready: Effect[] = [];
    for (const effect of effects) {
      const instance = effect.instance;
      if (!instance.live || (requirePending && instance.pending !== effect)) {
        continue;
      }
      // Keep this effect as the ownership token across the abort pass so a
      // re-entrant superseding effect (even one that throws and leaves
      // controller === null) prevents this stale effect from starting in pass 2.
      instance.pending = effect;
      ready.push(effect);
      retireRun(instance);
    }
    for (const effect of ready) startEffect(root, effect);
  }

  function isExternalStoreHook(
    hook: Hook,
  ): hook is Hook<ExternalStoreState<unknown, F>> {
    return hook.kind === ExternalStoreHook;
  }

  function canStartEffect(
    instance: EffectInstance,
    pending: Effect | null = null,
  ): boolean {
    return (
      instance.live &&
      instance.pending === pending &&
      instance.controller === null
    );
  }

  function startEffect(root: R, effect: Effect): void {
    const instance = effect.instance;
    // An abort listener or earlier sibling setup may unmount/hide the owner,
    // queue or flush a newer effect, or synchronously start a controller.
    if (!canStartEffect(instance, effect)) return;
    instance.pending = null;
    let runStrict = false;
    if (__DEV__) {
      // Marked before create so renders nested inside the effect carry it
      // forward and never re-enter the strict cycle.
      runStrict = !instance.strictRan;
      instance.strictRan = true;
    }
    let controller = new AbortController();
    instance.controller = controller;
    // Effects run with the ambient data store set, like render and event
    // dispatch, so readDataStore can capture the owning store inside them.
    const dataStore = root.dataStore;
    try {
      dataStore.run(() => effect.create(controller.signal));
      if (
        __DEV__ &&
        runStrict &&
        instance.live &&
        instance.pending === null &&
        instance.controller === controller
      ) {
        // Strict re-run: abort and re-invoke first-time effects so work that
        // ignores its AbortSignal surfaces in development.
        instance.pending = effect;
        retireRun(instance);
        if (!canStartEffect(instance, effect)) return;
        instance.pending = null;
        controller = new AbortController();
        instance.controller = controller;
        dataStore.run(() => effect.create(controller.signal));
      }
    } catch (error) {
      if (instance.controller === controller) instance.controller = null;
      abort(controller);
      handleEffectError(root, effect, error);
    }
  }

  function handleEffectError(root: R, effect: Effect, error: unknown): void {
    let owner = effect.owner as F;
    // Before the tree settles, only temporary fibers know this commit's
    // boundary states.
    if (currentCommitEffectPhase === BeforeLayoutEffect)
      owner = owner.alternate ?? owner;

    const boundary = findErrorBoundary(owner);
    if (boundary !== null) {
      captureCommittedErrorBoundary(root, boundary, error, owner);
      scheduleFiber(boundary, DefaultLane);
      return;
    }

    root.uncaughtErrorInfo = errorInfoFor(owner, error);
    throw error;
  }

  // retirePending: hide keeps the tree alive, so retired transition/action
  // runs must also release their pending slots on the offscreen lane so reveal
  // applies the decrement without joining an unrelated visible batch; deletions
  // and root unmount skip the scheduling — the fiber is going away, so only the
  // abort matters.
  // Walks the node AND its siblings (a hiding boundary tears down all of
  // its content children). Deletion teardown must NOT use this: deletion
  // entries' sibling pointers reference kept fibers — it walks each deleted
  // subtree itself and calls abortFiberHooks per fiber.
  function abortFiberEffects(node: F, retirePending = false): void {
    walkFiberForestPostOrder(
      node,
      (cursor) => (cursor.subtreeFlags & LiveHookStaticFlag) !== 0,
      (cursor) => {
        abortFiberHooks(cursor, retirePending);
      },
    );
  }

  function liveHookInstance(hook: Hook): RunInstance | null {
    return hook.kind === StableEventHook ||
      hook.kind === TransitionHook ||
      hook.kind === ActionStateHook ||
      isEffectHook(hook.kind)
      ? (hook.memoizedState as { instance: RunInstance }).instance
      : null;
  }

  // This pass invokes no user code. Controllers stay attached until cleanup
  // so their signals and pending slots are retired exactly once as before.
  function deactivateFiberHooks(owner: F, retainOptimistic = false): boolean {
    if ((owner.flags & LiveHookStaticFlag) !== 0) {
      for (const hook of owner.memoizedState) {
        const instance = liveHookInstance(hook);
        if (instance !== null) instance.live = false;
        if (hook.kind === OptimisticHook) {
          const queue = (hook as OptimisticHookNode).queue;
          queue.live = false;
          if (!retainOptimistic && queue.listeners !== null) {
            for (const [scope, listener] of queue.listeners) {
              scope.signal.removeEventListener("abort", listener);
            }
            queue.listeners = null;
            queue.entries.length = 0;
          }
        }
      }
    }
    return (owner.subtreeFlags & LiveHookStaticFlag) !== 0;
  }

  function abortFiberHooks(owner: F, retirePending: boolean): void {
    if ((owner.flags & LiveHookStaticFlag) === 0) return;
    for (const hook of owner.memoizedState) {
      if (isExternalStoreHook(hook)) {
        unsubscribeExternalStore(hook.memoizedState);
        continue;
      }
      const instance = liveHookInstance(hook);
      if (instance === null) continue;
      // Retire before invoking synchronous abort listeners: a listener may
      // re-enter this hook during unmount or hide.
      instance.live = false;
      if (isEffectHook(hook.kind)) {
        (instance as EffectInstance).pending = null;
      }
      if (
        retireRun(instance) &&
        retirePending &&
        (hook.kind === TransitionHook || hook.kind === ActionStateHook)
      ) {
        schedulePendingDelta(
          (hook as QueuedHook<PendingRunState>).queue,
          -1,
          OffscreenLane,
        );
      }
    }
  }

  function unsubscribeExternalStore(
    state: ExternalStoreState<unknown, F>,
  ): void {
    const unsubscribe = state.instance.unsubscribe;
    // Retire before user cleanup: it may synchronously notify this listener,
    // or throw and cause root error recovery to visit these hooks again.
    state.instance.unsubscribe = null;
    state.instance.committedSubscribe = null;
    state.instance.owner = null;
    unsubscribe?.();
  }
}

function observeDiscardedPromiseChildren(node: FigNode): void {
  if (Array.isArray(node)) {
    for (const child of node) observeDiscardedPromiseChildren(child);
    return;
  }

  if (isValidElement(node)) {
    observeDiscardedPromiseChildren(node.props.children);
    return;
  }

  if (isPortal(node)) {
    observeDiscardedPromiseChildren(node.children);
    return;
  }

  if (isThenable(node)) trackThenable(node);
}

function activityHidden(props: Props): boolean {
  return props.mode === "hidden";
}

// Dev-only (inline-gated at call sites): maps a numeric kind back to its
// public FigDevtoolsHookKind name for readable errors.
function hookKindName(kind: HookKind): string | number {
  return __DEV__ ? hookKindNames[kind] : kind;
}

function createHook<S>(kind: HookKind, state: S): Hook<S> {
  return { kind, memoizedState: state };
}

// Development only: the finished tree disagrees with what the commit applied.
function parityError(message: string): Error {
  return new Error(`Fig internal parity error: ${message}`);
}

function isQueuedHook(hook: Hook): hook is QueuedHook {
  return (
    hook.kind === StateHook ||
    hook.kind === TransitionHook ||
    hook.kind === ActionStateHook
  );
}

function createQueuedHook<S>(
  kind: QueuedHookKind,
  state: S,
  owner: object,
): QueuedHook<S> {
  return {
    kind,
    memoizedState: state,
    baseState: state,
    baseQueue: null,
    readThrough: 0,
    queue: {
      pending: null,
      offset: 0,
      dispatch: null,
      owner,
      transitionLanes: NoLanes,
    },
  };
}

// Aborts and retires the instance's live run (if any): clearing ownership
// makes any later settlement inert. Returns whether a run was
// retired, so callers release its pending slot exactly once.
function retireRun(instance: RunInstance): boolean {
  const controller = instance.controller;
  if (controller === null) return false;
  instance.controller = null;
  if (instance.scope !== null) {
    instance.scope.cancelled = true;
    instance.scope = null;
  }
  abort(controller);
  return true;
}

function createActionState<S, Args extends unknown[]>(
  action: ActionStateAction<S, Args>,
  value: S,
): ActionState<S, Args> {
  return {
    error: NoActionStateError,
    instance: {
      action,
      controller: null,
      scope: null,
      live: false,
      runner: null,
      value,
    },
    pending: 0,
    value,
  };
}

function applyStateUpdate<S>(state: S, action: StateUpdate<S>): S {
  return typeof action === "function"
    ? (action as (previous: S) => S)(state)
    : action;
}

function resolveInitialState<S>(initialState: S | (() => S)): S {
  return typeof initialState === "function"
    ? (initialState as () => S)()
    : initialState;
}

function portalProps(child: FigPortal): Props {
  return { children: child.children, target: child.target };
}

function validateChildKey(child: NormalizedChild, seenKeys: Set<string>): void {
  const raw = childRawKey(child);
  if (raw === null) return;
  const key = String(raw);
  if (seenKeys.has(key)) throw duplicateKeyError(key);
  seenKeys.add(key);
}

function hasAnyFlag<Container, Instance, TextInstance>(
  node: Fiber<Container, Instance, TextInstance>,
  mask: Flag,
): boolean {
  return ((node.flags | node.subtreeFlags) & mask) !== 0;
}

function sameChildKey<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
  child: NormalizedChild,
  slot: ChildSlot,
): boolean {
  const key = childRawKey(child);
  if (fiber.key === key) return key !== null || fiber.slot === slot;
  return (
    key !== null && fiber.key !== null && String(fiber.key) === String(key)
  );
}

function childRawKey(child: NormalizedChild): Key | null {
  return isValidElement(child) || isPortal(child) ? child.key : null;
}

function elementKey(node: FigNode): Key | null {
  return isValidElement(node) ? node.key : null;
}

function duplicateKeyError(key: string | number): Error {
  return new Error(`Duplicate key "${String(key)}" found among siblings.`);
}

function isHost<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
): boolean {
  return fiber.tag === HostTag || fiber.tag === TextTag;
}

function hostNode<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
): HostNode<Instance, TextInstance> {
  return fiber.stateNode as HostNode<Instance, TextInstance>;
}

function areHookInputsEqual(
  nextDeps: DependencyList | null,
  previousDeps: DependencyList | null,
): boolean {
  if (nextDeps === null || previousDeps === null) return false;
  if (nextDeps.length !== previousDeps.length) return false;

  for (let index = 0; index < nextDeps.length; index += 1) {
    if (!Object.is(nextDeps[index], previousDeps[index])) return false;
  }

  return true;
}

function changedContextProvider<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
): boolean {
  return (
    fiber.alternate !== null &&
    !Object.is(fiber.props.value, fiber.alternate.memoizedProps?.value)
  );
}

// Retries of a committed fallback render at retry-lane priority rather than
// the lane of the update that originally suspended. A boundary that suspends
// again while retrying keeps its existing retry lane so successive retries of
// one boundary stay grouped instead of claiming a new lane per ping.
function suspenseRetryLane(lanes: Lanes): Lane {
  const retryLanes = lanes & RetryLanes;
  return retryLanes === NoLanes
    ? claimNextRetryLane()
    : getHighestPriorityLane(retryLanes);
}
