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
  type Props,
  type StartTransition,
  type StateSetter,
  type TransitionOptions,
  type TransitionCallback,
  type ViewTransitionProps,
} from "@bgub/fig";
import {
  attachThenableRetry,
  type ChildSlot,
  collectChildren,
  attachDataStore,
  dataResourceKeysForError,
  type FigDataStore,
  type FigDataReads,
  invalidChildError,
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
  RenderAttempt,
  type RenderCheckpoint,
  type CommitCandidate,
} from "./render-attempt.ts";
import { emitDevtoolsCommit } from "./devtools-snapshot.ts";
import { devtoolsTypeName } from "./devtools-internal.ts";
import type {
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
import { walkFiberForest, walkFiberSubtree } from "./fiber-traversal.ts";
import {
  AssetFlag,
  AdoptedFlag,
  AssembledFlag,
  childSubtreeFlags,
  clearTransientFlags,
  ContextPropagationFlag,
  DeletionFlag,
  EffectFlag,
  HoistedStaticFlag,
  type Flag,
  HostUpdateMask,
  HydrationFlag,
  MutationMask,
  NoFlags,
  PlacementFlag,
  SingletonStaticFlag,
  StaticFlagsMask,
  ExternalStoreFlag,
  TextContentFlag,
  UpdateFlag,
  ViewTransitionStaticFlag,
  VisibilityFlag,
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
  AllTransitionLanes,
  claimNextRetryLane,
  claimNextTransitionLane,
  createLaneMap,
  currentTransitionScope,
  DefaultHydrationLane,
  DefaultLane,
  DeferredLane,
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
  mergeLanes,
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
} from "./lanes.ts";
import {
  hasRefreshHandler,
  matchesComponentFamily,
  refreshFamilyFor,
  resolveLatestType,
  runWithStaleRefreshFamilies,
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

function hydrationLaneForPriority(priority: EventPriority): Lane {
  return priority === "discrete" ? SyncLane : SelectiveHydrationLane;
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
  finalizeInitialInstance?(instance: Instance, props: Props): void;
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
  ): void;
  removeChild(
    parent: Parent<Container, Instance>,
    child: HostNode<Instance, TextInstance>,
  ): void;
  commitUpdate(
    instance: Instance,
    previousProps: Props,
    nextProps: Props,
  ): void;
  commitHydratedInstance?(instance: Instance, nextProps: Props): void;
  getActivityBoundary?(node: HostNode<Instance, TextInstance>): Instance | null;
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
  getEnclosingSuspenseBoundaryStart?(
    target: unknown,
  ): HostNode<Instance, TextInstance> | null;
  isTargetWithinSuspenseBoundary?(
    target: unknown,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): boolean;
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
  removeDehydratedSuspenseBoundary?(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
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
      | "isTargetWithinSuspenseBoundary"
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
  next: Hook<any> | null;
}

interface QueuedHook<S = any> extends Hook<S> {
  kind: QueuedHookKind;
  baseState: S;
  baseQueue: HookUpdate<S>[] | null;
  // Absolute queue position observed by this render candidate.
  readThrough: number;
  queue: HookQueue<S>;
}

interface RetryQueueRead {
  candidate: QueuedHook;
  committed: QueuedHook | null;
  lanes: Lanes;
}

interface Effect {
  phase: EffectPhase;
  create: EffectCallback;
  controller: AbortController | null;
  deps: DependencyList | null;
  owner: Fiber<unknown, unknown, unknown>;
  // Carried across renders like controller; gates the dev-only strict
  // re-run to once per hook lifetime so renders nested inside an effect
  // (e.g. flushSync) cannot re-trigger the cycle.
  strictRan: boolean;
}

type StableEventHandler = (...args: unknown[]) => unknown;

interface StableEventInstance {
  controller: AbortController | null;
  handler: StableEventHandler | null;
  live: boolean;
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
  controller: AbortController | null;
  live: boolean;
  scope: ActiveTransitionScope | null;
}

interface OptimisticEntry<S> {
  action: StateUpdate<S>;
  scope: ActiveTransitionScope;
}

interface OptimisticQueue<S> {
  dispatch: StateSetter<S> | null;
  entries: OptimisticEntry<S>[];
  listeners: Map<ActiveTransitionScope, () => void>;
}

interface OptimisticHookNode<S = unknown> extends Hook<S> {
  kind: typeof OptimisticHook;
  queue: OptimisticQueue<S>;
  retiredScopes: Set<ActiveTransitionScope> | null;
}

interface TransitionState {
  instance: RunInstance;
  pendingCount: number;
  start: StartTransition | null;
}

const NoActionStateError = Symbol();

interface ActionStateInstance<S, Args extends unknown[]> extends RunInstance {
  action: ActionStateAction<S, Args>;
  runner: ActionStateRunner<Args> | null;
  value: S;
}

interface ActionState<S, Args extends unknown[]> {
  error: unknown;
  instance: ActionStateInstance<S, Args>;
  pending: number;
  action: ActionStateAction<S, Args>;
  value: S;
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
}

interface DehydratedSuspenseState<Instance, TextInstance> {
  kind: "dehydrated";
  boundary: DehydratedSuspenseBoundary<Instance, TextInstance>;
  // Canonical server-tree position captured when the marker is first claimed.
  // Hydration restores this base even if updates insert or move siblings before
  // the boundary resumes.
  idPath: string;
  wasPending: boolean;
}

type SuspenseState<Container, Instance, TextInstance> =
  | SuspenseFallbackState<Container, Instance, TextInstance>
  | DehydratedSuspenseState<Instance, TextInstance>;

interface HiddenState<Container, Instance, TextInstance> {
  currentFirstChild: Fiber<Container, Instance, TextInstance> | null;
}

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
}

interface ActivityState<Instance> {
  hidden: boolean;
  dehydrated: DehydratedActivityState<Instance> | null;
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
  memoizedState: Hook<any> | null;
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
  dataDependenciesDirty: boolean;
  // Lazily allocated only for hoisted hosts and Assets fibers. Keep cold
  // lifecycle state after the topology and work fields.
  assetResourceOwner: AssetResourceOwner | null;
  // The fiber tag discriminates this union.
  // Activity state is shared by both generations so stale return chains see
  // the committed visibility state.
  boundaryState: BoundaryState<Container, Instance, TextInstance> | null;
  // Queue reads from a discarded primary, released only if fallback commits.
  retryQueueReads: RetryQueueRead[] | undefined;
  // Suspense/ErrorBoundary only: attempt ownership when this boundary began,
  // so capture releases all observations and work from its discarded subtree.
  renderCheckpoint?: RenderCheckpoint;
  hiddenState: HiddenState<Container, Instance, TextInstance> | null;
}

interface ViewTransitionState extends ViewTransitionPlannerState {
  autoName: string | null;
}

interface FiberRoot<Container, Instance, TextInstance>
  extends LaneRoot, ViewTransitionPlannerRoot<Container> {
  container: Container;
  current: Fiber<Container, Instance, TextInstance>;
  element: FigNode;
  identifierPrefix: string;
  nextClientId: number;
  devtools: boolean;
  callback: ScheduledTask | null;
  callbackPriority: Lane;
  wip: Fiber<Container, Instance, TextInstance> | null;
  finishedWork: Fiber<Container, Instance, TextInstance> | null;
  renderLanes: Lanes;
  pendingCapture: CommitCandidate | null;
  // finishedWork is rendered but its commit waits for a coordinator-owned
  // operation to finish. Unlike pendingCapture (the sub-frame
  // commit window, which freezes the root), a parked root keeps rendering:
  // newer work supersedes the parked tree so the latest state commits when
  // the animation ends.
  parkedCoordinatedCommit: boolean;
  // Independently ready lanes included in a speculative extension of a parked
  // render. A newly added transition suspending must not strand these lanes.
  coalescedReadyLanes: Lanes;
  dataStore: FigDataStore;
  contextValues: Map<FigContext<unknown>, unknown>;
  contextStack: ContextStackEntry<Container, Instance, TextInstance>[];
  externalStores: Set<
    ExternalStoreInstance<unknown, Fiber<Container, Instance, TextInstance>>
  >;
  pendingReactiveEffects: Effect[];
  reactiveCallback: ScheduledTask | null;
  suspendedThenables: WeakMap<object, Lanes>;
  // Root suspension and preserved transitions outlive discarded attempts.
  // The root or boundary retains pending reads until completion or deletion.
  suspendedDataReads: Map<
    Fiber<Container, Instance, TextInstance>,
    { lanes: Lanes; reads: FigDataReads }
  >;
  attachedSuspenseRetries: WeakMap<
    object,
    WeakSet<Fiber<Container, Instance, TextInstance>>
  >;
  onRecoverableError: (error: unknown, info: RecoverableErrorInfo) => void;
  onUncaughtError: ((error: unknown, info: ErrorInfo) => void) | null;
  recoverableErrors: RecoverableErrorRecord[];
  uncaughtErrorInfo: ErrorInfo | null;
  commitEffectPhases: number;
  needsCommitDeletions: boolean;
  // All recording, rollback, and disposal go through the active attempt.
  attempt: RenderAttempt<
    Fiber<Container, Instance, TextInstance>,
    PendingSuspenseRetry<Container, Instance, TextInstance>
  >;
  // Boundaries that caught during the commit phase (effects, reactive
  // flushes). Kept outside the commit index: these must survive render restarts
  // until a later commit reports them.
  committedCaughtErrors: Fiber<Container, Instance, TextInstance>[];
  isHydrating: boolean;
  isHydrationRoot: boolean;
  hydrationParent: Fiber<Container, Instance, TextInstance> | null;
  hydratingSuspenseBoundary: Fiber<Container, Instance, TextInstance> | null;
  hydratingActivityBoundary: Fiber<Container, Instance, TextInstance> | null;
  dehydratedSuspenseCount: number;
  // Live dehydrated boundaries keyed by their start marker node, rebuilt in
  // the same post-commit walk that maintains dehydratedSuspenseCount, so
  // event-target lookups resolve to a fiber without searching the tree.
  dehydratedBoundaries: Map<
    HostNode<Instance, TextInstance>,
    Fiber<Container, Instance, TextInstance>
  >;
  needsRootHydrationCompletion: boolean;
  nextHydratableInstance: HostNode<Instance, TextInstance> | null;
  clearContainerBeforeCommit: boolean;
  hydrationInitialElement: FigNode | typeof NoHydrationInitialElement;
}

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

const PreservedSuspense = Symbol("fig.preserved-suspense");
const NoHydrationInitialElement = Symbol("fig.no-hydration-initial-element");

class HydrationMismatchError extends Error {}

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
  // Iterable view of live roots, only populated when a refresh handler is set,
  // so a hot-reload pass can walk every mounted tree (dev-only; empty in prod).
  const mountedRoots = new Set<R>();
  const pendingRoots = new Set<R>();
  const batchedRoots = new Set<R>();
  const abandonedHydrationBoundaries = new WeakSet<object>();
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
  const nestedPostCommitSyncFlushLimit = 50;
  let currentCommitEffectPhase: EffectPhase | null = null;
  // `hasHiddenBoundaries` gates the parent-walk in `hiddenSubtreeLane`: while it
  // is false no update can need the offscreen downgrade, so the walk is skipped.
  // It is set eagerly true whenever a hidden boundary is begun (covering the
  // in-flight render before its commit) and recomputed from `hiddenStates` at
  // the end of every commit, so it resets to false once the last hidden boundary
  // is revealed or unmounted. `hiddenStates` tracks the live committed
  // `ActivityState`s that are currently hidden; keying on the state object (which
  // both fiber generations share) makes membership generation-agnostic.
  let hasHiddenBoundaries = false;
  const hiddenStates = new Set<ActivityState<Instance>>();
  let activityHostConfig: ActivityVisibilityHostConfig | null = null;
  let activityHydrationHostConfig: ActivityHydrationHostConfig | null = null;
  let hoistedAssetHostConfig: HostHoistedAssetConfig<
    Container,
    Instance,
    TextInstance
  > | null = null;
  let renderingFiber: F | null = null;
  let currentHook: Hook | null = null;
  let workInProgressHook: Hook | null = null;
  let localIdCounter = 0;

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
    if (includesSomeLane(AllTransitionLanes | DeferredLane, lane)) {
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
      const root = rootOf(fiber);
      return root.dataStore.readData(
        resource,
        args,
        root.attempt.dataReads(fiber),
      );
    },
    readPromise<T>(promise: PromiseLike<T>): T {
      return readThenable(promise);
    },
  };

  function createRoot(
    container: Container,
    options: FigRootOptions = {},
  ): FigRoot {
    return rootHandle(rootForContainer(container, { kind: "client", options }));
  }

  function hydrateRoot(
    container: Container,
    children: FigNode,
    options: FigRootOptions = {},
  ): FigRoot {
    const root = rootForContainer(container, { kind: "hydration", options });
    root.hydrationInitialElement = children;
    updateRoot(root, children);
    return rootHandle(root);
  }

  function rootForContainer(
    container: Container,
    request: {
      kind: "client" | "hydration";
      options: FigRootOptions;
    },
  ): R {
    if (roots.has(container as object)) {
      throw duplicateRootError(request.kind);
    }

    if (request.kind === "hydration") requireHydrationHostConfig();

    const root = createFiberRoot(container, request.options);
    roots.set(container as object, root);
    if (__DEV__) {
      if (hasRefreshHandler()) mountedRoots.add(root);
    }

    if (request.kind === "hydration") {
      root.isHydrating = true;
      root.isHydrationRoot = true;
      root.needsRootHydrationCompletion = true;
    }

    return root;
  }

  function createFiberRoot(container: Container, options: FigRootOptions): R {
    const current = fiber(RootTag, null, null, { children: null }, null);
    current.memoizedState = createQueuedHook<FigNode>(StateHook, null);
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
      element: null,
      identifierPrefix: options.identifierPrefix ?? "",
      nextClientId: 0,
      devtools: options.devtools ?? true,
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
      parkedCoordinatedCommit: false,
      coalescedReadyLanes: NoLanes,
      dataStore,
      contextValues: new Map(),
      contextStack: [],
      externalStores: new Set(),
      pendingReactiveEffects: [],
      reactiveCallback: null,
      suspendedThenables: new WeakMap(),
      suspendedDataReads: new Map(),
      attachedSuspenseRetries: new WeakMap(),
      onRecoverableError:
        options.onRecoverableError ?? defaultOnRecoverableError,
      onUncaughtError: options.onUncaughtError ?? null,
      recoverableErrors: [],
      uncaughtErrorInfo: null,
      commitEffectPhases: 0,
      needsCommitDeletions: false,
      attempt: new RenderAttempt((reads) => dataStore.releaseDataReads(reads)),
      committedCaughtErrors: [],
      isHydrating: false,
      isHydrationRoot: false,
      hydrationParent: null,
      hydratingSuspenseBoundary: null,
      hydratingActivityBoundary: null,
      dehydratedSuspenseCount: 0,
      dehydratedBoundaries: new Map(),
      needsRootHydrationCompletion: false,
      nextHydratableInstance: null,
      clearContainerBeforeCommit: false,
      hydrationInitialElement: NoHydrationInitialElement,
    };
    if (options.dataStore === undefined && options.initialData !== undefined)
      dataStore.hydrate(options.initialData);
    current.stateNode = root;
    return root;
  }

  function duplicateRootError(kind: "client" | "hydration"): Error {
    const method = kind === "hydration" ? "hydrateRoot" : "createRoot";
    return new Error(
      `Cannot call ${method} on a container that already has a Fig root. Use the existing root.render(...) to update it instead.`,
    );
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
        if (roots.get(root.container as object) === root) {
          roots.delete(root.container as object);
        }
        mountedRoots.delete(root);
      },
    };
  }

  function hydrateTarget(
    container: Container,
    target: unknown,
    priority: EventPriority = "default",
  ): HydrationTargetResult {
    const lane = hydrationLaneForPriority(priority);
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
    if (root.dehydratedSuspenseCount === 0) return "none";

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
    return root.needsRootHydrationCompletion && root.current.child === null;
  }

  function dehydratedBoundaryForTarget(root: R, target: unknown): F | null {
    if (host.getEnclosingSuspenseBoundaryStart === undefined) {
      // Fallback for hosts without target-instance lookup: search the fiber
      // tree for a dehydrated boundary whose host range contains the target.
      return findDehydratedSuspenseBoundaryForTarget(
        root.current.child,
        target,
      );
    }

    // A start marker with no live dehydrated fiber belongs to a boundary
    // nested inside an outer dehydrated one (its content has no fibers yet),
    // so resume the marker walk outward from that marker.
    let start = host.getEnclosingSuspenseBoundaryStart(target);
    while (start !== null) {
      const fiber = root.dehydratedBoundaries.get(start) ?? null;
      if (fiberSuspenseState(fiber)?.kind === "dehydrated") return fiber;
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

  function flushSyncWork(mode: "sync" | "forced"): void {
    if (commitDepth > 0) {
      needsPostCommitSyncFlush = true;
      return;
    }

    // Save/restore rather than force false: a nested flushSync (e.g. unmount()
    // from a commit-phase effect) must not clear the flag while an outer flush is
    // still running, or the outer flush's uncaught errors get misrouted.
    const previousFlushingSyncWork = flushingSyncWork;
    flushingSyncWork = true;
    try {
      for (const root of pendingRoots) {
        if (root.pendingCapture && mode !== "forced") continue;
        if (root.pendingLanes !== NoLanes) {
          root.callback?.cancel();
          root.callback = null;
          root.callbackPriority = NoLane;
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
        if (nestedPostCommitSyncFlushes > nestedPostCommitSyncFlushLimit) {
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
      forceClientRender(root);
    }

    const lane = requestUpdateLane();
    root.element = children;
    const state = root.current.memoizedState as QueuedHook<FigNode>;
    // Root renders follow the same priority/rebase rules as component state.
    // A high-priority child update must not publish pending transition props.
    scheduleHookUpdate(root.current, state.queue, () => children, lane);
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
    for (const [boundary, held] of root.suspendedDataReads) {
      held.lanes &= remainingLanes;
      if (held.lanes === NoLanes) {
        root.suspendedDataReads.delete(boundary);
        root.dataStore.releaseDataReads(held.reads);
      }
    }
    transitionOptionsHooks.complete?.(root, remainingLanes);
  }

  function markCommitEffectPhase(root: R, phase: EffectPhase): void {
    root.commitEffectPhases |= 1 << phase;
  }

  function scheduleOrBatchRoot(root: R): void {
    if (batchDepth > 0) batchedRoots.add(root);
    else scheduleRoot(root);
  }

  function scheduleRoot(root: R): void {
    // Scheduled sync work waits for capture readiness. Only a caller that
    // explicitly requires completion before returning may interrupt capture.
    if (root.pendingCapture) return;

    markStarvedLanesAsExpired(root, now());

    const nextLanes = getNextLanes(root, root.renderLanes);
    if (nextLanes === NoLanes) {
      if (root.pendingLanes === NoLanes) pendingRoots.delete(root);
      return;
    }

    const priorityLane = getHighestPriorityLane(nextLanes);
    if (root.callback !== null && root.callbackPriority === priorityLane)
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
        root.suspendedLanes &= ~root.coalescedReadyLanes;
        resetRootWork(root);
        scheduleRoot(root);
        return;
      }

      if (error instanceof HydrationMismatchError) {
        recoverFromHydrationMismatch(root);
        return;
      }

      if (isThenable(error)) {
        const suspendedLanes = root.renderLanes;
        const readyLanes = root.coalescedReadyLanes;
        holdSuspendedDataReads(
          root,
          root.current,
          suspendedLanes,
          root.attempt.readKeys(),
        );
        resetRootWork(root);
        markRootSuspended(root, suspendedLanes & ~readyLanes);
        attachPing(root, error, suspendedLanes);
        scheduleRoot(root);
        return;
      }

      const info = root.uncaughtErrorInfo ?? errorInfoFor(root.current, error);
      resetRootWork(root);
      clearRootAfterUncaughtError(root);
      reportUncaughtError(root, error, info);

      // flushSync callers observe the error directly. Outside flushSync the
      // error must not escape into the scheduler tick (that would stall other
      // queued tasks), so without an onUncaughtError handler it is rethrown
      // from a detached task to surface as a global error.
      if (flushingSyncWork) throw error;
      if (root.onUncaughtError === null) {
        setTimeout(() => {
          throw error;
        });
      }
    }
  }

  function recoverFromHydrationMismatch(root: R): void {
    if (root.hydratingSuspenseBoundary !== null) {
      recoverFromSuspenseHydrationMismatch(
        root,
        root.hydratingSuspenseBoundary,
      );
      return;
    }

    markHydrationRecovery(root, "root");
    resetRootWork(root);
    forceClientRender(root);
    performRoot(root, "sync");
  }

  function recoverFromSuspenseHydrationMismatch(root: R, boundary: F): void {
    const current = boundary.alternate ?? boundary;
    const state = fiberSuspenseState(current);

    resetRootWork(root);

    if (state?.kind !== "dehydrated") {
      markHydrationRecovery(root, "root");
      forceClientRender(root);
      performRoot(root, "sync");
      return;
    }

    if (
      host.shouldRecoverSuspenseMismatchAtRoot?.(
        root.container,
        state.boundary,
      ) === true
    ) {
      markHydrationRecovery(root, "root");
      state.boundary.forceClientRender = true;
      forceClientRender(root);
      performRoot(root, "sync");
      return;
    }

    markHydrationRecovery(root, "suspense");
    state.boundary.forceClientRender = true;
    deactivateHydration(root);
    scheduleFiber(current, SelectiveHydrationLane);
    performRoot(root, "sync");
  }

  function markHydrationRecovery(
    root: R,
    recovery: RecoverableErrorInfo["recovery"],
  ): void {
    for (const record of root.recoverableErrors) {
      if (record.info.source === "hydration") record.info.recovery = recovery;
    }
  }

  function shouldClientRenderEarlyHydrationUpdate(
    root: R,
    children: FigNode,
  ): boolean {
    return (
      root.isHydrating &&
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

  function performRootWork(root: R, mode: WorkMode): void {
    const interruptedCapture = root.pendingCapture !== null;
    if (root.pendingCapture) {
      if (mode !== "forced") return;
      // Keep commit-phase updates queued until restoration releases ownership.
      commitDepth += 1;
      try {
        root.pendingCapture.interruptCapture();
      } finally {
        commitDepth -= 1;
      }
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

    flushPendingReactiveEffects(root);

    let nextLanes: Lanes;
    if (root.parkedCoordinatedCommit) {
      root.parkedCoordinatedCommit = false;
      const readyLanes = root.renderLanes;
      // The parked lanes have already rendered. Look beyond them for new work
      // instead of repeatedly selecting the same ready tree until commit.
      const candidate = getNextLanes(root, NoLanes, readyLanes);
      if (candidate === NoLanes && root.finishedWork !== null) {
        if (retryInconsistentStores(root)) return;
        if (commitRoot(root, root.finishedWork, !interruptedCapture)) return;
        finishRootWork(root);
        flushPostCommitSyncWork();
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
      nextLanes = getNextLanes(root, root.renderLanes);
    }
    if (nextLanes === NoLanes && root.wip === null) {
      root.callback = null;
      root.callbackPriority = NoLane;
      return;
    }

    if (
      root.wip !== null &&
      nextLanes !== NoLanes &&
      nextLanes !== root.renderLanes
    ) {
      resetRootWork(root);
    }

    if (root.wip === null) {
      root.renderLanes = nextLanes;
      resetContextStack(root);
      root.finishedWork = createWorkInProgress(root.current, {
        children: null,
      });
      root.attempt.record(root.finishedWork);
      root.wip = root.finishedWork;
      prepareToHydrateRoot(root);
    }

    while (
      root.wip !== null &&
      (mode !== "concurrent" ||
        isSyncLane(getHighestPriorityLane(root.renderLanes)) ||
        !shouldYieldToHost())
    ) {
      root.wip = performUnit(root.wip);
    }

    if (root.wip !== null) {
      root.callback = null;
      root.callbackPriority = NoLane;
      scheduleRoot(root);
      return;
    }

    if (
      (mode === "concurrent" || resumedConcurrentWork) &&
      !isSyncLane(getHighestPriorityLane(root.renderLanes)) &&
      retryInconsistentStores(root)
    )
      return;

    if (
      root.finishedWork !== null &&
      commitRoot(root, root.finishedWork, !interruptedCapture)
    ) {
      return;
    }
    finishRootWork(root);
    flushPostCommitSyncWork();
  }

  function finishRootWork(root: R): void {
    resetRootWork(root);

    if (root.pendingLanes !== NoLanes) scheduleRoot(root);
    else pendingRoots.delete(root);
  }

  function resetRootWork(root: R): void {
    const wasHydratingCompletedBoundary =
      root.hydrationInitialElement === NoHydrationInitialElement &&
      (root.hydratingSuspenseBoundary !== null ||
        root.hydratingActivityBoundary !== null);
    root.wip = null;
    root.finishedWork = null;
    root.renderLanes = NoLanes;
    root.coalescedReadyLanes = NoLanes;
    root.callback = null;
    root.callbackPriority = NoLane;
    root.attempt.dispose();
    root.attempt = new RenderAttempt((reads) =>
      root.dataStore.releaseDataReads(reads),
    );
    resetHydrationPointers(root);
    resetContextStack(root);
    if (wasHydratingCompletedBoundary) root.isHydrating = false;
    root.uncaughtErrorInfo = null;
  }

  function resetHydrationPointers(root: R): void {
    root.hydrationParent = null;
    root.hydratingSuspenseBoundary = null;
    root.hydratingActivityBoundary = null;
    root.nextHydratableInstance = null;
  }

  function deactivateHydration(root: R): void {
    root.isHydrating = false;
    resetHydrationPointers(root);
  }

  function performUnit(node: F): F | null {
    try {
      begin(node);
    } catch (error) {
      return handleThrownValue(node, error);
    }

    if ((node.flags & AdoptedFlag) === 0 && node.child !== null) {
      return node.child;
    }

    return completeUnit(node);
  }

  function handleThrownValue(node: F, error: unknown): F | null {
    const root = rootOf(node);
    if (root.hydratingActivityBoundary !== null) {
      abandonActivityHydration(root, error instanceof HydrationMismatchError);
    }

    const suspended = isThenable(error);
    const mismatch = error instanceof HydrationMismatchError;
    // The return chain is also the handler stack. Restore each provider as
    // we leave its scope, stopping before the boundary that handles the throw.
    // A boundary cannot catch its own render, or catch again in its fallback.
    for (let frame: F | null = node; frame !== null; frame = frame.return) {
      if (frame !== node && frame.boundaryState === null) {
        if (suspended && frame.tag === SuspenseTag) {
          return captureSuspenseBoundary(frame, error);
        }
        if (!suspended && !mismatch && frame.tag === ErrorBoundaryTag) {
          return captureErrorBoundary(frame, error, node);
        }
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

  function completeUnit(node: F): F | null {
    let next: F | null = node;
    while (next !== null) {
      complete(next);
      if (next.sibling !== null) return next.sibling;
      next = next.return;
    }
    return null;
  }

  function begin(node: F): void {
    const root = rootOf(node);
    // Before bailouts and descendants: stable props may still need host work,
    // updates must commit parent-first, and host predicate errors must unwind.
    if (node.alternate !== null) {
      const flags = hostUpdateFlags(node.alternate, node.props);
      if (flags !== NoFlags) root.attempt.record(node, flags);
    }

    // Recorded before any path that can render descendants (including the
    // clone-and-descend bailout), so a capture always has a fresh watermark.
    if (node.tag === SuspenseTag || node.tag === ErrorBoundaryTag) {
      node.renderCheckpoint = root.attempt.checkpoint();
    }

    if (canBailout(node, root)) {
      let hasChildWork = includesSomeLane(node.childLanes, root.renderLanes);
      if (!hasChildWork) {
        hasChildWork = lazilyPropagateParentContextChanges(node, root);
      }

      if (!hasChildWork) {
        // The whole subtree is clean: adopt the committed children without
        // cloning and skip them entirely.
        node.flags |= AdoptedFlag;
        node.child = node.alternate?.child ?? null;
        return;
      }

      // Descendants have work but this fiber does not: clone children and
      // descend without re-rendering, preserving child props identity.
      // Suspense always runs begin so hidden-primary retries are handled.
      if (node.tag !== SuspenseTag) {
        if (node.tag === ContextProviderTag) pushContextProvider(node, root);
        cloneChildFibers(node);
        return;
      }
    }

    if (node.tag === ContextProviderTag) pushContextProvider(node, root);

    const hasOwnWork = includesSomeLane(node.lanes, root.renderLanes);
    node.lanes &= ~root.renderLanes;

    if (node.tag === RootTag) {
      const state = { ...(node.memoizedState as QueuedHook<FigNode>) };
      processHookQueue(node, state);
      node.memoizedState = state;
      node.props.children = state.memoizedState;
    }

    if (node.tag === FunctionTag) {
      renderFunction(node, root);
      return;
    }

    if (node.tag === ThenableTag) {
      reconcileCurrentChildren(
        node,
        readThenable(node.props.thenable as PromiseLike<AwaitedFigNode>),
        root,
      );
      return;
    }

    if (node.tag === TextTag) {
      if (
        __DEV__ &&
        (node.alternate === null ||
          node.alternate.props.nodeValue !== node.props.nodeValue)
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

    if (node.tag === HostTag) {
      const type = String(node.type);
      const children = hostChildren(node.props);
      const hoisted = resolveHoistedFiber(node, root);
      let singleton: Instance | null = null;
      if (!hoisted) {
        if (isSingletonFiber(node)) {
          singleton = node.stateNode as Instance;
        } else if (node.stateNode === null) {
          singleton =
            host.resolveSingletonInstance?.(type, hostParent(node)) ?? null;
        }
      }

      if (__DEV__) {
        let ancestors: string[] | null = null;

        if (
          !hoisted &&
          node.alternate === null &&
          host.validateInstanceNesting
        ) {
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
        if (singleton === null) {
          node.stateNode ??= host.createInstance(
            type,
            node.props,
            hostParent(node),
          );
        } else {
          node.stateNode = singleton;
          node.flags |= SingletonStaticFlag;
        }
      }

      reconcileCurrentChildren(
        node,
        children === null || shouldUseHostTextContent(node, root)
          ? null
          : children,
        root,
      );
      return;
    }

    if (node.tag === SuspenseTag) {
      beginSuspense(node, hasOwnWork);
      return;
    }

    if (node.tag === ErrorBoundaryTag) {
      beginErrorBoundary(node);
      return;
    }

    if (node.tag === ActivityTag && node.type === null) {
      beginHiddenBoundary(root, node);
      return;
    }

    if (node.tag === ActivityTag) {
      beginActivity(root, node);
      return;
    }

    if (node.tag === ViewTransitionTag) {
      beginViewTransition(node);
      return;
    }

    if (node.tag === PortalTag) {
      beginPortal(node);
      return;
    }

    reconcileCurrentChildren(node, node.props.children, root);
  }

  function beginViewTransition(node: F): void {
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
    reconcileCurrentChildren(node, node.props.children);
  }

  function beginActivity(root: R, node: F): void {
    const hidden = activityHidden(node.props);
    if (hidden) hasHiddenBoundaries = true;

    const state = ensureFiberActivityState(node);

    if (
      state.dehydrated === null &&
      tryDehydrateActivityBoundary(root, node, state)
    ) {
      // Server-hidden content stays dehydrated; if the client wants it
      // visible, a follow-up render hydrates through.
      if (!hidden) scheduleFiber(node, DefaultLane);
      return;
    }

    if (state.dehydrated !== null) {
      if (hidden) return;
      hydrateDehydratedActivityBoundary(root, node);
      return;
    }

    beginHiddenBoundary(root, node);
  }

  function beginHiddenBoundary(root: R, node: F): void {
    const hidden = activityHidden(node.props);
    if (hidden) hasHiddenBoundaries = true;
    const hiddenState = node.hiddenState;
    const previousHidden =
      node.alternate === null
        ? false
        : activityHidden(node.alternate.memoizedProps ?? {});

    ensureFiberActivityState(node);

    if (hidden !== previousHidden) {
      node.flags |= VisibilityFlag;
    }
    if (!hidden && hiddenState?.currentFirstChild != null) {
      node.flags |= VisibilityFlag;
    }

    // A reveal with pending offscreen work expands the render lanes so the
    // revealed subtree commits already up to date. Offscreen work skipped by
    // earlier bailouts is re-marked pending after commit.
    if (!hidden && previousHidden) {
      // Deferred effects can live below otherwise unchanged wrapper components.
      // Mark the committed hidden subtree so reveal traversal does not adopt
      // those wrappers and skip the newly armed effects underneath them.
      markSubtreeLanes(node.alternate?.child ?? null, root.renderLanes);
      if (
        includesSomeLane(node.childLanes, OffscreenLane) &&
        !includesSomeLane(root.renderLanes, OffscreenLane)
      ) {
        root.renderLanes = mergeLanes(root.renderLanes, OffscreenLane);
      }
    }

    reconcile(
      node,
      node.props.children,
      hiddenState?.currentFirstChild ?? node.alternate?.child ?? null,
      hiddenState?.currentFirstChild != null && node.alternate === null,
    );
    node.hiddenState = null;
  }

  function prepareToHydrateRoot(root: R): void {
    if (!root.isHydrating) return;

    const hydrationHost = requireHydrationHostConfig();
    root.hydrationParent = root.finishedWork;
    root.nextHydratableInstance = hydrationHost.getFirstHydratableChild(
      root.container,
    );
  }

  function tryHydrateInstance(node: F, root: R): boolean {
    if (!shouldHydrateFiber(root, node)) return false;

    const hydrationHost = requireHydrationHostConfig();
    const hydratable = root.nextHydratableInstance;
    const type = String(node.type);

    if (
      hydratable === null ||
      !hydrationHost.canHydrateInstance(hydratable, type, node.props)
    ) {
      throwHydrationMismatch(root, node, `<${type}>`);
    }

    node.stateNode = hydratable as Instance;
    root.attempt.record(node, UpdateFlag | HydrationFlag);
    root.hydrationParent = node;
    root.nextHydratableInstance = hydrationHost.getFirstHydratableChild(
      hydratable as Instance,
      node.props,
    );

    return true;
  }

  function tryHydrateText(node: F, root: R): boolean {
    if (!shouldHydrateFiber(root, node)) return false;

    const hydrationHost = requireHydrationHostConfig();
    const hydratable = root.nextHydratableInstance;
    const text = String(node.props.nodeValue);
    const suppressHydrationWarning =
      (node.return?.tag === HostTag &&
        node.return.props.suppressHydrationWarning === true) ||
      canHydratePendingSuspenseTextMismatch(root);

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
    root.attempt.record(node, UpdateFlag);
    root.nextHydratableInstance =
      hydrationHost.getNextHydratableSibling(hydratable);

    return true;
  }

  function shouldHydrateFiber(root: R, node: F): boolean {
    return (
      root.isHydrating &&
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

  function completeHydration(node: F): void {
    const root = rootOf(node);

    if (
      node.tag === SuspenseTag &&
      (node.flags & HydrationFlag) !== 0 &&
      root.hydratingSuspenseBoundary === node
    ) {
      completeDehydratedSuspenseHydration(root, node);
      return;
    }

    if (
      node.tag === ActivityTag &&
      (node.flags & HydrationFlag) !== 0 &&
      root.hydratingActivityBoundary === node
    ) {
      if (root.nextHydratableInstance !== null) {
        throwHydrationMismatch(root, node, undefined, " in Activity");
      }
      leaveActivityHydration(root, node);
      return;
    }

    if (!root.isHydrating || root.hydrationParent !== node) return;

    if (
      root.nextHydratableInstance !== null &&
      !(
        node.tag === HostTag &&
        host.canRetainHydrationTail?.(node.stateNode as Instance) === true
      )
    ) {
      throwHydrationMismatch(root, node);
    }

    const hydrationHost = requireHydrationHostConfig();
    root.hydrationParent = nextHydrationParent(node.return);
    root.nextHydratableInstance =
      node.tag === HostTag
        ? hydrationHost.getNextHydratableSibling(node.stateNode as Instance)
        : null;
  }

  function completeDehydratedSuspenseHydration(root: R, node: F): void {
    const boundary = dehydratedSuspenseBoundary(node.alternate);

    if (boundary === null) return;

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

    leaveSuspenseHydration(root, node, boundary);
  }

  function nextHydrationParent(node: F | null): F | null {
    for (let parent = node; parent !== null; parent = parent.return) {
      if (
        parent.tag === RootTag ||
        parent.tag === HostTag ||
        (parent.tag === SuspenseTag &&
          (parent.flags & HydrationFlag) !== 0 &&
          dehydratedSuspenseBoundary(parent.alternate) !== null) ||
        (parent.tag === ActivityTag &&
          (parent.flags & HydrationFlag) !== 0 &&
          fiberActivityState(parent)?.dehydrated != null)
      ) {
        return parent;
      }
    }

    return null;
  }

  function firstWithinSuspenseBoundary(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): HostNode<Instance, TextInstance> | null {
    const first = requireHydrationHostConfig().getNextHydratableSibling(
      boundary.start,
    );
    return first === boundary.end ? null : first;
  }

  function nextAfterSuspenseBoundary(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): HostNode<Instance, TextInstance> | null {
    return requireHydrationHostConfig().getNextHydratableSibling(boundary.end);
  }

  function requireHydrationHostConfig(): HostHydrationConfig<
    Container,
    Instance,
    TextInstance
  > {
    if (
      host.getFirstHydratableChild === undefined ||
      host.getNextHydratableSibling === undefined ||
      host.canHydrateInstance === undefined ||
      host.canHydrateTextInstance === undefined ||
      host.clearContainer === undefined
    ) {
      throw new Error("Hydration is not supported by this renderer.");
    }

    return host as HostHydrationConfig<Container, Instance, TextInstance>;
  }

  function requireSingletonHostConfig(): HostSingletonConfig<
    Container,
    Instance,
    TextInstance
  > {
    if (
      host.resolveSingletonInstance === undefined ||
      host.acquireSingletonInstance === undefined ||
      host.releaseSingletonInstance === undefined
    ) {
      throw new Error(
        "Host singleton support requires resolve, acquire, and release hooks.",
      );
    }

    return host as HostSingletonConfig<Container, Instance, TextInstance>;
  }

  // The message and the recoverable-error fields derive from two facts: what
  // was expected (`<div>`/"text"; undefined means an unexpected extra node)
  // and whether the hydration cursor was empty — the expected-node throw
  // sites all test root.nextHydratableInstance directly.
  function throwHydrationMismatch(
    root: R,
    node: F,
    expected?: string,
    where = "",
    boundaryId?: string,
  ): never {
    const nothing = root.nextHydratableInstance === null;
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
    throw new HydrationMismatchError(error.message);
  }

  function canBailout(node: F, root: R): boolean {
    return (
      node.alternate !== null &&
      (node.flags & PlacementFlag) === 0 &&
      node.props === node.alternate.memoizedProps &&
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

  function shouldUseHostTextContent(node: F, root = rootOf(node)): boolean {
    return (
      host.setTextContent !== undefined &&
      // A host created out-of-band during hydration (hoisted instance)
      // renders fresh: its text must replace any server content wholesale
      // rather than match against it.
      (!root.isHydrating || hydrationBypassedHost(node)) &&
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

  function resolveHoistedFiber(node: F, root: R): boolean {
    if (isHoistedFiber(node)) return true;
    if (
      node.tag !== HostTag ||
      node.stateNode !== null ||
      host.resolveHoistedInstance === undefined
    ) {
      return false;
    }

    const hydrating = shouldHydrateFiber(root, node);
    const instance = host.resolveHoistedInstance(
      String(node.type),
      node.props,
      hostParent(node),
    );
    if (instance === null) return false;

    requireHoistedAssetHostConfig();
    node.stateNode = instance;
    node.flags |= HoistedStaticFlag;
    // The resource lives out-of-band, so leave the hydration cursor for the
    // next ordinary sibling and route acquisition through placement commit.
    if (hydrating) node.flags |= PlacementFlag;
    return true;
  }

  function isHoistedFiber(node: F): boolean {
    return node.tag === HostTag && (node.flags & HoistedStaticFlag) !== 0;
  }

  function requireHoistedAssetHostConfig(): HostHoistedAssetConfig<
    Container,
    Instance,
    TextInstance
  > {
    if (hoistedAssetHostConfig !== null) return hoistedAssetHostConfig;

    if (
      host.resolveHoistedInstance === undefined ||
      host.commitHoistedInstance === undefined ||
      host.removeHoistedInstance === undefined ||
      host.updateHoistedInstance === undefined
    ) {
      throw new Error("Hoisted assets are not supported by this renderer.");
    }

    hoistedAssetHostConfig = host as HostHoistedAssetConfig<
      Container,
      Instance,
      TextInstance
    >;
    return hoistedAssetHostConfig;
  }

  function renderFunction(node: F, root: R): void {
    // Hot reload: run the latest version of this component's family. In
    // production the whole block strips out.
    if (__DEV__) {
      if (hasRefreshHandler()) {
        node.type = resolveLatestType(node.type) as F["type"];
      }
    }
    prepareHookRender(node, root);

    const previousDispatcher = setCurrentDispatcher(dispatcher);
    const previousDataStore = setCurrentDataStore(root.dataStore);
    try {
      if (__DEV__) {
        // Strict shadow pass: invoke the component once and discard every
        // trace so impure renders surface in development. Skipping
        // reconciliation keeps the pass free of child and deletion effects.
        const nextClientIdBefore = root.nextClientId;
        const shadowResult = (node.type as Component)(node.props);
        // Discarded promise children can still reject. Observe them without
        // comparing identities: mount-time useMemo intentionally recomputes
        // between the passes, while the committed result owns rendering.
        observeDiscardedPromiseChildren(shadowResult);
        if (currentHook !== null) throw hookOrderError("fewer");
        // Client ids are attempt-scoped during the strict shadow pass: the
        // real invocation must observe the same allocation sequence.
        root.nextClientId = nextClientIdBefore;
        prepareHookRender(node, root);
        node.effects = null;
      }
      reconcileCurrentChildren(
        node,
        (node.type as Component)(node.props),
        root,
      );
      if (currentHook !== null) throw hookOrderError("fewer");
    } finally {
      setCurrentDataStore(previousDataStore);
      setCurrentDispatcher(previousDispatcher);
      renderingFiber = null;
      currentHook = null;
      workInProgressHook = null;
      localIdCounter = 0;
    }
  }

  function prepareHookRender(node: F, root: R): void {
    renderingFiber = node;
    currentHook = node.alternate?.memoizedState ?? null;
    workInProgressHook = null;
    localIdCounter = 0;
    node.memoizedState = null;
    node.contextDependencies = null;
    root.attempt.resetReads(node);
    node.dataDependenciesDirty = true;
    root.attempt.record(node);
  }

  function beginSuspense(node: F, hasOwnWork: boolean): void {
    const root = rootOf(node);
    const previousSuspenseState = fiberSuspenseState(node.alternate);

    node.boundaryState = null;

    if (previousSuspenseState?.kind === "dehydrated" && !hasOwnWork) {
      node.boundaryState = previousSuspenseState;
      return;
    }
    // A boundary that took over suspended reads drops them when it renders
    // again; it holds whatever its new attempt suspends on, if anything.
    node.dataDependenciesDirty = true;
    root.attempt.record(node);

    if (previousSuspenseState?.kind === "dehydrated") {
      hydrateDehydratedSuspenseBoundary(node, previousSuspenseState);
      return;
    }

    if (tryDehydrateSuspenseBoundary(node)) return;

    if (previousSuspenseState === null) {
      beginSuspensePrimary(node, suspensePrimaryFiber(node.alternate));
      return;
    }

    const currentPrimary = suspensePrimaryFiber(node.alternate);
    // Re-render the retained primary before reveal. A committed hidden primary
    // has parked hook updates to apply; an uncommitted primary has discarded
    // read observations and subscription work to rebuild. Both retain their
    // hook retry state, but neither can safely adopt completed child output.
    markSubtreeLanes(
      currentPrimary === null
        ? previousSuspenseState.primaryChild
        : currentPrimary.child,
      root.renderLanes,
    );
    beginSuspensePrimary(
      node,
      currentPrimary,
      previousSuspenseState.primaryChild,
    );
    appendDeletions(node, suspenseFallbackFiber(node.alternate));
  }

  function markSubtreeLanes(node: F | null, lanes: Lanes): void {
    for (let child = node; child !== null; child = child.sibling) {
      child.lanes = mergeLanes(child.lanes, lanes);
      child.childLanes = mergeLanes(child.childLanes, lanes);
      markSubtreeLanes(child.child, lanes);
    }
  }

  function beginSuspensePrimary(
    boundary: F,
    currentPrimary: F | null,
    capturedPrimary: F | null = null,
  ): void {
    if (capturedPrimary !== null) hasHiddenBoundaries = true;
    const primary = suspensePrimaryWorkInProgress(
      boundary,
      currentPrimary,
      "visible",
      capturedPrimary,
    );
    boundary.child = primary;
  }

  function suspensePrimaryWorkInProgress(
    boundary: F,
    currentPrimary: F | null,
    mode: "visible" | "hidden",
    capturedPrimary: F | null = null,
  ): F {
    const props: Props = { mode, children: boundary.props.children };

    const primary =
      currentPrimary === null
        ? fiber(ActivityTag, null, null, props, null)
        : createWorkInProgress(currentPrimary, props);

    primary.hiddenState = {
      currentFirstChild: capturedPrimary,
    };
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
    const fallback =
      currentFallback?.tag === FragmentTag
        ? createWorkInProgress(currentFallback, props)
        : fiber(FragmentTag, null, null, props, null);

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

  function tryDehydrateSuspenseBoundary(node: F): boolean {
    const root = rootOf(node);
    if (!shouldHydrateFiber(root, node)) return false;
    if (host.getSuspenseBoundary === undefined) return false;

    const hydratable = root.nextHydratableInstance;
    if (hydratable === null) return false;

    const boundary = host.getSuspenseBoundary(hydratable);
    if (boundary === null) return false;

    node.boundaryState = {
      boundary,
      idPath: hydrationIdPath(root, node),
      kind: "dehydrated",
      wasPending: boundary.status === "pending",
    };
    host.registerSuspenseBoundaryRetry?.(boundary, () =>
      scheduleFiber(node, DefaultLane),
    );
    root.nextHydratableInstance = nextAfterSuspenseBoundary(boundary);
    return true;
  }

  function hydrateDehydratedSuspenseBoundary(
    node: F,
    state: DehydratedSuspenseState<Instance, TextInstance>,
  ): void {
    const boundary = state.boundary;
    abandonedHydrationBoundaries.delete(node);
    if (node.alternate !== null) {
      abandonedHydrationBoundaries.delete(node.alternate);
    }

    if (!boundary.forceClientRender) {
      if (boundary.status === "completed") {
        enterSuspenseHydration(node, boundary);
        node.boundaryState = null;
        node.flags |= HydrationFlag;
        beginSuspensePrimary(node, suspensePrimaryFiber(node.alternate));
        return;
      }

      if (boundary.status === "pending") {
        node.boundaryState = state;
        return;
      }
    }

    if (boundary.status === "client-rendered") {
      queueClientRenderedSuspenseError(rootOf(node), node, boundary);
    }

    node.boundaryState = null;
    node.flags |= HydrationFlag;
    beginSuspensePrimary(node, suspensePrimaryFiber(node.alternate));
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

  function canHydratePendingSuspenseTextMismatch(root: R): boolean {
    const boundary = root.hydratingSuspenseBoundary;
    const state = fiberSuspenseState(boundary?.alternate);
    return state?.kind === "dehydrated" && state.wasPending;
  }

  function requireActivityHydrationHostConfig(): ActivityHydrationHostConfig {
    if (activityHydrationHostConfig !== null)
      return activityHydrationHostConfig;

    if (
      host.getActivityBoundary === undefined ||
      host.getFirstActivityHydratable === undefined ||
      host.commitHydratedActivityBoundary === undefined
    ) {
      throw new Error(
        "Activity hydration requires getActivityBoundary, getFirstActivityHydratable, and commitHydratedActivityBoundary.",
      );
    }

    activityHydrationHostConfig = host as ActivityHydrationHostConfig;
    return activityHydrationHostConfig;
  }

  function tryDehydrateActivityBoundary(
    root: R,
    node: F,
    state: ActivityState<Instance>,
  ): boolean {
    if (!shouldHydrateFiber(root, node)) return false;
    if (host.getActivityBoundary === undefined) return false;

    const hydratable = root.nextHydratableInstance;
    if (hydratable === null) return false;

    const boundary = host.getActivityBoundary(hydratable);
    if (boundary === null) return false;

    // A detected boundary commits the host to the full lifecycle; partial
    // configs fail loudly here instead of silently never revealing content.
    requireActivityHydrationHostConfig();

    hasHiddenBoundaries = true;
    state.dehydrated = {
      boundary,
      idPath: hydrationIdPath(root, node),
    };
    root.nextHydratableInstance =
      requireHydrationHostConfig().getNextHydratableSibling(boundary);
    return true;
  }

  function hydrateDehydratedActivityBoundary(root: R, node: F): void {
    enterActivityHydration(root, node);
    node.flags |= HydrationFlag | VisibilityFlag;
    reconcile(node, node.props.children, null, false);
  }

  function enterActivityHydration(root: R, node: F): void {
    const boundary = dehydratedActivityBoundary(node);
    if (boundary === null) {
      throw new Error("Expected a dehydrated Activity boundary.");
    }

    root.isHydrating = true;
    root.hydrationParent = node;
    root.hydratingActivityBoundary = node;
    root.nextHydratableInstance =
      requireActivityHydrationHostConfig().getFirstActivityHydratable(boundary);
  }

  function leaveActivityHydration(root: R, node: F): void {
    root.hydrationParent = nextHydrationParent(node.return);
    root.nextHydratableInstance = null;
    root.hydratingActivityBoundary = null;
    root.isHydrating = false;
  }

  // Any throw while hydrating a dehydrated Activity abandons the attempt. For
  // mismatches, clear the dehydrated template before root recovery so the
  // forced client render cannot recurse into the same failed hydration.
  function abandonActivityHydration(root: R, forceClientRender = false): void {
    if (forceClientRender) {
      const state = fiberActivityState(root.hydratingActivityBoundary);
      if (state !== null) state.dehydrated = null;
    }
    deactivateHydration(root);
  }

  function enterSuspenseHydration(
    node: F,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): void {
    const root = rootOf(node);
    root.isHydrating = true;
    root.hydrationParent = node;
    root.hydratingSuspenseBoundary = node;
    root.nextHydratableInstance = firstWithinSuspenseBoundary(boundary);
  }

  function leaveSuspenseHydration(
    root: R,
    node: F,
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): void {
    root.hydrationParent = nextHydrationParent(node.return);
    root.nextHydratableInstance = nextAfterSuspenseBoundary(boundary);
    root.hydratingSuspenseBoundary = null;
    root.isHydrating = false;
  }

  function beginErrorBoundary(node: F): void {
    const previousErrorState = fiberErrorBoundaryState(node.alternate);

    node.boundaryState = previousErrorState;

    reconcileCurrentChildren(
      node,
      previousErrorState === null
        ? node.props.children
        : errorBoundaryFallback(node, previousErrorState),
    );
  }

  function errorBoundaryFallback(node: F, state: ErrorBoundaryState): FigNode {
    const fallback = node.props.fallback as ErrorBoundaryProps["fallback"];
    return typeof fallback === "function" && !isThenable(fallback)
      ? fallback(state.error, state.info)
      : (fallback as FigNode);
  }

  function beginPortal(node: F): void {
    reconcileCurrentChildren(node, node.props.children as FigNode);
  }

  function updateStateHook<S>(
    initialState: S | (() => S),
  ): [S, StateSetter<S>] {
    const hook = updateQueuedHook(StateHook, initialState);
    const queue = hook.queue;
    const fiber = requireRenderingFiber();

    // The queue object persists across renders, so the dispatch created on
    // mount is always present afterwards.
    queue.dispatch ??= (action: StateUpdate<S>) => {
      if (renderingFiber !== null) {
        throw new Error(
          "State updates are not allowed while rendering a component.",
        );
      }

      scheduleHookUpdate(fiber, queue, action, requestUpdateLane());
    };

    return [hook.memoizedState, queue.dispatch];
  }

  function updateOptimisticHook<S>(passthrough: S): [S, StateSetter<S>] {
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(OptimisticHook) as OptimisticHookNode<S> | null;
    const queue: OptimisticQueue<S> =
      oldHook === null
        ? { dispatch: null, entries: [], listeners: new Map() }
        : oldHook.queue;

    queue.dispatch ??= (action: StateUpdate<S>) => {
      if (renderingFiber !== null) {
        throw new Error(
          "State updates are not allowed while rendering a component.",
        );
      }
      if (__DEV__ && currentCommitEffectPhase === BeforeLayoutEffect) {
        throw new Error(
          "State updates are not allowed from useBeforeLayout effects.",
        );
      }

      const scope = currentTransitionScope();
      if (scope === null) {
        if (__DEV__) {
          throw new Error(
            "Optimistic state updates must occur inside a transition or action.",
          );
        }
        return;
      }
      if (scope.signal.aborted) return;

      queue.entries.push({ action, scope });
      if (!queue.listeners.has(scope)) {
        const onAbort = () => {
          queue.listeners.delete(scope);
          const cleanupLane = scope.cancelled ? DefaultLane : scope.lane;
          scheduleFiber(fiber, hiddenSubtreeLane(fiber, cleanupLane));
        };
        queue.listeners.set(scope, onAbort);
        scope.signal.addEventListener("abort", onAbort, { once: true });
      }
      scheduleFiber(fiber, hiddenSubtreeLane(fiber, SyncLane));
    };

    let state = passthrough;
    let retiredScopes: Set<ActiveTransitionScope> | null = null;
    if (queue.entries.length > 0) {
      const root = rootOf(fiber);
      const { renderLanes } = root;
      const activeLanes = root.pendingLanes | root.suspendedLanes;
      for (const entry of queue.entries) {
        const { scope } = entry;
        if (
          scope.cancelled ||
          (scope.signal.aborted &&
            (includesSomeLane(renderLanes, scope.lane) ||
              !includesSomeLane(activeLanes, scope.lane)))
        ) {
          (retiredScopes ??= new Set()).add(scope);
          continue;
        }
        if (scope.signal.aborted) {
          fiber.lanes |= scope.lane;
        }
        state =
          typeof entry.action === "function"
            ? (entry.action as (previous: S) => S)(state)
            : entry.action;
      }
    }

    const hook: OptimisticHookNode<S> = {
      kind: OptimisticHook,
      memoizedState: state,
      next: null,
      queue,
      retiredScopes,
    };
    appendHook(hook);
    return [state, queue.dispatch];
  }

  function updateActionStateHook<S, Args extends unknown[]>(
    action: ActionStateAction<S, Args>,
    initialState: S,
  ): [S, ActionStateRunner<Args>, boolean] {
    const hook: QueuedHook<ActionState<S, Args>> = updateQueuedHook(
      ActionStateHook,
      () => createActionState(action, initialState),
    );
    const queue = hook.queue;
    const fiber = requireRenderingFiber();
    const instance = hook.memoizedState.instance;
    const nextState = { ...hook.memoizedState, action };
    hook.memoizedState = nextState;
    if (hook.baseQueue === null) {
      hook.baseState = nextState;
    } else {
      hook.baseState = { ...hook.baseState, action };
    }

    if (instance.runner === null) {
      const updatePending = (delta: 1 | -1, lane: Lane) => {
        scheduleHookUpdate(
          fiber,
          queue,
          (state) => ({
            ...state,
            pending: Math.max(0, state.pending + delta),
          }),
          lane,
        );
      };
      const finish = (lane: Lane, error: unknown, ...value: [] | [S]) => {
        scheduleHookUpdate(
          fiber,
          queue,
          (state) => ({
            ...state,
            error,
            pending: Math.max(0, state.pending - 1),
            value: value.length === 0 ? state.value : value[0],
          }),
          lane,
        );
      };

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
          fiber,
          (signal) => instance.action(instance.value, ...args, signal),
          updatePending,
          (lane, value, failed) => {
            if (failed) finish(lane, value);
            else finish(lane, NoActionStateError, value as S);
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
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(IdHook) as Hook<string> | null;
    const id =
      oldHook === null
        ? createFiberId(rootOf(fiber), fiber, localIdCounter)
        : oldHook.memoizedState;
    localIdCounter += 1;

    appendHook(createHook(IdHook, id));
    return id;
  }

  function updateMemoHook<T>(calculate: () => T, deps: DependencyList): T {
    requireRenderingFiber();
    const previous = (updateHook(MemoHook) as Hook<MemoState<T>> | null)
      ?.memoizedState;
    const state =
      previous !== undefined && areHookInputsEqual(deps, previous.deps)
        ? previous
        : { deps, value: calculate() };

    appendHook(createHook(MemoHook, state));
    return state.value;
  }

  function updateDeferredValueHook<T>(
    value: T,
    initialValue: T | undefined,
    hasInitialValue: boolean,
  ): T {
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(DeferredValueHook) as Hook<T> | null;
    // Server rendering uses the current value, so hydration must match it.
    // Only a client mount should briefly render the optional initial value.
    let next =
      oldHook === null
        ? rootOf(fiber).isHydrating
          ? value
          : initialDeferredValue(value, initialValue, hasInitialValue)
        : oldHook.memoizedState;

    if (!Object.is(next, value)) {
      if (isTransitionOrDeferredRender(rootOf(fiber))) {
        next = value;
      } else {
        scheduleFiber(fiber, DeferredLane);
      }
    }

    appendHook(createHook(DeferredValueHook, next));
    return next;
  }

  function initialDeferredValue<T>(
    value: T,
    initialValue: T | undefined,
    hasInitialValue: boolean,
  ): T {
    return hasInitialValue ? (initialValue as T) : value;
  }

  function isTransitionOrDeferredRender(root: R): boolean {
    return (
      includesOnlyTransitions(root.renderLanes) ||
      includesSomeLane(root.renderLanes, DeferredLane)
    );
  }

  function updateTransitionHook(): [boolean, StartTransition] {
    const initialState: TransitionState = {
      instance: { controller: null, live: false, scope: null },
      pendingCount: 0,
      start: null,
    };
    const hook: QueuedHook<TransitionState> = updateQueuedHook(
      TransitionHook,
      initialState,
    );
    const queue = hook.queue;

    let start = hook.memoizedState.start;
    if (start === null) {
      const fiber = requireRenderingFiber();
      const updatePending = (delta: 1 | -1, lane: Lane) => {
        scheduleHookUpdate(
          fiber,
          queue,
          (state) => ({
            ...state,
            pendingCount: Math.max(0, state.pendingCount + delta),
          }),
          lane,
        );
      };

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
          fiber,
          (signal, update) =>
            callback(signal, (run) => {
              // Teardown retires all owners before individual cleanups abort
              // their signals. Saved updates must respect that earlier cutoff.
              if (instance.live) update(run);
            }),
          updatePending,
          (lane, value, failed, asynchronous) => {
            updatePending(-1, lane);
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

    return [hook.memoizedState.pendingCount > 0, start];
  }

  // A transition and an action are the same cancellable effect up to how
  // their result is folded into state. This owns the shared protocol: one
  // scope, one owning controller, and settlements from only the latest run.
  function runLatest<T>(
    instance: RunInstance,
    fiber: F,
    run: TransitionCallback<T | PromiseLike<T>>,
    updatePending: (delta: 1 | -1, lane: Lane) => void,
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
    const scope: ActiveTransitionScope = {
      lane,
      signal: controller.signal,
      cancelled: false,
    };
    const store = rootOfOrNull(fiber)?.dataStore;
    const live = instance.live && store !== undefined;
    if (live) {
      const previous = instance.controller;
      const previousScope = instance.scope;
      // Publish ownership and its pending slot before abort listeners can
      // start a newer run. A reentrant start must supersede this invocation.
      instance.controller = controller;
      instance.scope = scope;
      if (previousScope !== null) previousScope.cancelled = true;
      if (previous !== null) updatePending(-1, DefaultLane);
      updatePending(1, SyncLane);
      previous?.abort();
    } else {
      scope.cancelled = true;
      controller.abort();
    }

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
    let result: T | PromiseLike<T>;
    try {
      const invoke = () =>
        runWithTransitionLane(lane, run, options, controller, scope);
      result = store === undefined ? invoke() : store.run(invoke);
    } catch (error) {
      settle(error, true, false);
      return;
    }

    if (!isThenable(result)) {
      settle(result, false, false);
      return;
    }

    result.then(
      (value) => settle(value, false, true),
      (error: unknown) => settle(error, true, true),
    );
  }

  function requireRenderingFiber(): F {
    if (renderingFiber === null) {
      throw new Error("Hooks can only be called while rendering a component.");
    }

    return renderingFiber;
  }

  function updateQueuedHook<S>(
    kind: QueuedHookKind,
    initialState: S | (() => S),
  ): QueuedHook<S> {
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(kind) as QueuedHook<S> | null;
    const hook: QueuedHook<S> =
      oldHook === null
        ? createQueuedHook(kind, resolveInitialState(initialState))
        : { ...oldHook, next: null };

    appendHook(hook);

    processHookQueue(fiber, hook);

    return hook;
  }

  function updateExternalStoreHook<T>(
    subscribe: ExternalStoreSubscribe,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T {
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(ExternalStoreHook) as Hook<
      ExternalStoreState<T, F>
    > | null;
    const root = rootOf(fiber);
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
    const state: ExternalStoreState<T, F> = {
      getSnapshot,
      instance,
      subscribe,
      value,
    };

    root.attempt.record(fiber, ExternalStoreFlag);
    // Server reads intentionally differ from client snapshots until hydration
    // commits. Only client reads create precommit validation obligations.
    if (!root.isHydrating) root.attempt.observeStore(fiber, getSnapshot, value);
    appendHook(createHook(ExternalStoreHook, state));
    return value;
  }

  function updateStableEventHook<Args extends unknown[], Result>(
    handler: (...args: Args) => Result,
  ): (...args: StableEventCallerArgs<Args>) => Result {
    requireRenderingFiber();
    const oldHook = updateHook(
      StableEventHook,
    ) as Hook<StableEventState> | null;
    const instance =
      oldHook?.memoizedState.instance ?? createStableEventInstance();

    appendHook(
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
        previous?.abort();
        if (!instance.live) controller.abort();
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
    if (!root.isHydrating) return getSnapshot();

    if (getServerSnapshot === undefined) {
      throw new Error(
        "useSyncExternalStore requires getServerSnapshot during hydration.",
      );
    }

    return getServerSnapshot();
  }

  function processHookQueue<S>(owner: F, hook: QueuedHook<S>): void {
    const queue = hook.queue;
    let updates = hook.baseQueue;
    if (queue.pending !== null) {
      const pending = queue.pending.slice(hook.readThrough - queue.offset);
      hook.readThrough = queue.offset + queue.pending.length;
      updates = updates === null ? pending : updates.concat(pending);
    }
    if (updates === null || updates.length === 0) return;
    const { renderLanes } = rootOf(owner);

    let state = hook.baseState;
    let newBaseState = state;
    let replay: HookUpdate<S>[] | null = null;
    for (const update of updates) {
      if (
        update.lane !== NoLane &&
        !includesSomeLane(renderLanes, update.lane)
      ) {
        owner.lanes |= update.lane;
        if (replay === null) {
          newBaseState = state;
          replay = [];
        }
        replay.push(update);
      } else {
        state =
          typeof update.action === "function"
            ? (update.action as (previousState: S) => S)(state)
            : update.action;
        if (replay !== null)
          replay.push({ action: update.action, lane: NoLane });
      }
    }
    hook.memoizedState = state;
    hook.baseState = replay === null ? state : newBaseState;
    hook.baseQueue = replay;
  }

  function scheduleHookUpdate<S>(
    fiber: F,
    queue: HookQueue<S>,
    action: StateUpdate<S>,
    lane: Lane,
  ): void {
    if (__DEV__ && currentCommitEffectPhase === BeforeLayoutEffect) {
      throw new Error(
        "State updates are not allowed from useBeforeLayout effects.",
      );
    }

    lane = hiddenSubtreeLane(fiber, lane);
    (queue.pending ??= []).push({ action, lane });
    if (includesSomeLane(AllTransitionLanes, lane)) {
      const root = rootOfOrNull(fiber);
      if (root !== null) {
        // Only transitions sharing this state queue must render together. Keep
        // dependencies across suspended/parked renders, until they commit.
        queue.transitionLanes =
          (queue.transitionLanes & root.pendingLanes) | lane;
        markRootEntangled(root, queue.transitionLanes);
      }
    }
    scheduleFiber(fiber, lane);
  }

  // Updates inside hidden boundaries are downgraded to the
  // offscreen lane at schedule time, so normal renders never descend for
  // hidden work and idle renders prerender it. A boundary mid-transition
  // (generations disagree) is treated as visible so updates are never
  // wrongly deferred.
  function hiddenSubtreeLane(node: F, lane: Lane): Lane {
    if (!hasHiddenBoundaries || lane === OffscreenLane) return lane;

    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (
        parent.tag === ActivityTag &&
        fiberActivityState(parent)?.hidden === true
      ) {
        return OffscreenLane;
      }
    }

    return lane;
  }

  function createFiberId(root: R, fiber: F, localId: number): string {
    if (!root.isHydrating || insideHydrationExemptHost(fiber)) {
      const id = root.nextClientId;
      root.nextClientId += 1;
      // Server paths contain only lowercase base-32 segments. The uppercase
      // client discriminator therefore cannot collide with hydrated ids.
      return `${root.identifierPrefix}fig-C-${id.toString(32)}`;
    }

    return `${root.identifierPrefix}fig-${hydrationIdPath(root, fiber)}-${localId.toString(32)}`;
  }

  function hydrationIdPath(root: R, fiber: F): string {
    const suspense = root.hydratingSuspenseBoundary;
    if (suspense !== null) {
      const state = fiberSuspenseState(suspense.alternate);
      if (state?.kind === "dehydrated") {
        return appendIdPath(state.idPath, fiberPath(fiber, suspense));
      }
    }

    const activity = root.hydratingActivityBoundary;
    if (activity !== null) {
      const base = fiberActivityState(activity)?.dehydrated?.idPath ?? null;
      if (base !== null) {
        return appendIdPath(base, fiberPath(fiber, activity));
      }
    }

    return fiberPath(fiber, null);
  }

  function appendIdPath(base: string, relative: string): string {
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

  function appendHook(hook: Hook): void {
    if (renderingFiber === null) return;

    if (workInProgressHook === null) {
      renderingFiber.memoizedState = hook;
    } else {
      workInProgressHook.next = hook;
    }

    workInProgressHook = hook;
  }

  function updateEffectHook(
    phase: EffectPhase,
    create: EffectCallback,
    deps?: DependencyList,
  ): void {
    const fiber = requireRenderingFiber();
    const oldHook = updateHook(phase) as Hook<Effect> | null;
    const nextDeps = deps ?? null;
    const previousEffect = oldHook?.memoizedState ?? null;
    const hasChanged =
      previousEffect === null ||
      previousEffect.controller === null ||
      previousEffect.controller.signal.aborted ||
      !areHookInputsEqual(nextDeps, previousEffect.deps);
    const effect: Effect = {
      phase,
      create,
      controller: previousEffect?.controller ?? null,
      deps: nextDeps,
      owner: fiber as Fiber<unknown, unknown, unknown>,
      strictRan: __DEV__ && previousEffect?.strictRan === true,
    };
    const hook = createHook(phase, effect);

    appendHook(hook);

    if (hasChanged) {
      fiber.effects ??= [];
      fiber.effects.push(effect);
      const root = rootOf(fiber);
      root.attempt.record(fiber, EffectFlag);
      markCommitEffectPhase(root, phase);
    }
  }

  function readContextValue<T>(context: FigContext<T>): T {
    if (renderingFiber === null) {
      throw new Error(
        "readContext can only be called while rendering a component.",
      );
    }

    const root = rootOf(renderingFiber);
    const contextKey = context as FigContext<unknown>;
    const value = currentContextValue(root, contextKey);

    addContextDependency(renderingFiber, contextKey, value);
    return value as T;
  }

  function pushContextProvider(node: F, root = rootOf(node)): void {
    const context = node.type as FigContext<unknown>;
    const values = root.contextValues;
    const hadPrevious = values.has(context);
    const previous = values.get(context);
    values.set(context, node.props.value);
    root.contextStack.push({ context, hadPrevious, previous, provider: node });
  }

  function popContextProvider(node: F, root = rootOf(node)): void {
    const entry = root.contextStack.pop();
    if (entry === undefined || entry.provider !== node) {
      resetContextStack(root);
      return;
    }
    restoreContextEntry(root, entry);
  }

  function restoreContextEntry(
    root: R,
    entry: ContextStackEntry<Container, Instance, TextInstance>,
  ): void {
    if (entry.hadPrevious) {
      root.contextValues.set(entry.context, entry.previous);
    } else {
      root.contextValues.delete(entry.context);
    }
  }

  function resetContextStack(root: R): void {
    root.contextValues = new Map();
    root.contextStack = [];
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

  function appendContext(
    list: FigContext<unknown>[] | null,
    context: FigContext<unknown>,
  ): FigContext<unknown>[] {
    if (list === null) return [context];
    if (!list.includes(context)) list.push(context);
    return list;
  }

  function contextListIncludes(
    list: FigContext<unknown>[] | null,
    context: FigContext<unknown>,
  ): boolean {
    return list?.includes(context) === true;
  }

  function updateHook(kind: HookKind): Hook | null {
    const hook = currentHook;

    if (hook === null) {
      if (didRenderBefore(renderingFiber)) throw hookOrderError("more");
      return null;
    }

    if (hook.kind !== kind) {
      throw new Error(
        `Hook order changed: expected ${hookKindName(hook.kind)}, ` +
          `received ${hookKindName(kind)}.`,
      );
    }

    currentHook = hook.next;
    return hook;
  }

  function didRenderBefore(node: F | null): boolean {
    const previous = node?.alternate ?? null;
    return previous !== null && previous.memoizedProps !== null;
  }

  function hookOrderError(direction: "fewer" | "more"): Error {
    return new Error(
      `Rendered ${direction} hooks than during the previous render.`,
    );
  }

  function complete(node: F): void {
    completeHydration(node);

    let child = node.child;
    let childLanes = NoLanes;
    let subtreeFlags = NoFlags;
    let contextMask = 0;
    for (const dependency of node.contextDependencies ?? []) {
      contextMask |= contextBit(dependency.context);
    }

    while (child !== null) {
      childLanes = mergeLanes(childLanes, child.lanes);
      childLanes = mergeLanes(childLanes, child.childLanes);
      subtreeFlags |= childSubtreeFlags(child);
      contextMask |= child.contextMask;
      child = child.sibling;
    }

    if (isNewHostInstance(node)) {
      host.finalizeInitialInstance?.(node.stateNode as Instance, node.props);
      if (!setInitialHostTextContent(node)) {
        appendAllHostChildren(node.stateNode as Instance, node.child);
      }
      if (host.appendInitialChild !== undefined) node.flags |= AssembledFlag;
    }

    if (node.tag === ViewTransitionTag) node.flags |= ViewTransitionStaticFlag;

    if (
      node.tag === AssetsTag &&
      host.commitAssetResources !== undefined &&
      (node.committedProps === null ||
        node.committedProps.assets !== node.props.assets)
    ) {
      rootOf(node).attempt.record(node, AssetFlag);
    }

    node.childLanes = childLanes;
    node.subtreeFlags = subtreeFlags;
    node.contextMask = contextMask;
    node.memoizedProps = node.props;
    if (node.tag === ContextProviderTag && (node.flags & AdoptedFlag) === 0) {
      popContextProvider(node);
    }
  }

  function isNewHostInstance(node: F): boolean {
    // Retried ordinary mounts have fresh instances even with an alternate.
    // Hydrated, singleton, and hoisted instances can already be live; their
    // host-owned commit paths handle initialization instead of render assembly.
    return (
      node.tag === HostTag &&
      node.committedProps === null &&
      (node.flags &
        (HydrationFlag | SingletonStaticFlag | HoistedStaticFlag)) ===
        0
    );
  }

  function setInitialHostTextContent(node: F): boolean {
    const text = hostTextContent(node.props.children);
    if (text === null || host.setTextContent === undefined) return false;

    host.setTextContent(node.stateNode as Instance, text);
    return true;
  }

  function appendAllHostChildren(parent: Instance, child: F | null): void {
    if (host.appendInitialChild === undefined) return;

    for (let node = child; node !== null; node = node.sibling) {
      if (node.tag === PortalTag) continue;
      // Hoisted instances live out-of-band; commit acquires them instead.
      if (isHoistedFiber(node)) continue;

      if (node.tag === HostTag || node.tag === TextTag) {
        host.appendInitialChild(parent, hostNode(node));
      } else {
        appendAllHostChildren(parent, node.child);
      }
    }
  }

  function reconcileCurrentChildren(
    parent: F,
    children: FigNode,
    root = rootOf(parent),
  ): void {
    reconcile(parent, children, parent.alternate?.child ?? null, false, root);
  }

  function reconcile(
    parent: F,
    children: FigNode,
    currentFirstChild: F | null,
    forcePlacement: boolean,
    root = rootOf(parent),
  ): void {
    // Reconcile never re-enters itself, so one scratch array serves every
    // call. Empty means each child's slot is its index.
    const slots = childSlots;
    if (slots.length !== 0) slots.length = 0;
    const nextChildren = collectChildren(children, slots);
    const seenKeys = __DEV__ ? new Set<string>() : null;

    parent.child = null;
    parent.deletions = null;

    let previous: F | null = null;
    let old: F | null = currentFirstChild;
    let index = 0;
    let lastPlacedIndex = 0;
    const isHydratingNewTree =
      parent.tag !== PortalTag &&
      root.isHydrating &&
      currentFirstChild === null;

    for (; old !== null && index < nextChildren.length; index += 1) {
      const child = nextChildren[index];
      if (
        !sameChildKey(old, child, slotAt(slots, index)) ||
        !sameType(old, child)
      ) {
        break;
      }
      validateChildKey(child, seenKeys);

      const next = createWorkInProgress(old, propsFor(child));
      next.index = index;
      next.slot = slotAt(slots, index);
      next.return = parent;

      if (forcePlacement) {
        next.flags |= PlacementFlag;
      } else {
        lastPlacedIndex = old.index;
      }

      previous = appendChild(parent, previous, next);
      old = old.sibling;
    }

    if (index === nextChildren.length) {
      appendDeletions(parent, old);
      return;
    }

    if (old === null) {
      for (; index < nextChildren.length; index += 1) {
        validateChildKey(nextChildren[index], seenKeys);
        const next = fiberFrom(nextChildren[index]);
        if (next === null) continue;

        next.index = index;
        next.slot = slotAt(slots, index);
        next.return = parent;
        if (!isHydratingNewTree) next.flags |= PlacementFlag;
        previous = appendChild(parent, previous, next);
      }
      return;
    }

    // Explicit keys and implicit slots are separate namespaces: key "1" and
    // slot 1 never match each other.
    const keyed = new Map<string, F>();
    const unkeyed = new Map<ChildSlot, F>();
    for (; old !== null; old = old.sibling) {
      if (old.key === null) unkeyed.set(old.slot, old);
      else keyed.set(String(old.key), old);
    }

    for (; index < nextChildren.length; index += 1) {
      const child = nextChildren[index];
      validateChildKey(child, seenKeys);
      const key = childExplicitKey(child);
      const slot = slotAt(slots, index);
      const matched = key === null ? unkeyed.get(slot) : keyed.get(key);
      const canReuse = matched !== undefined && sameType(matched, child);
      const next = canReuse
        ? createWorkInProgress(matched, propsFor(child))
        : fiberFrom(child);

      if (next === null) continue;

      next.index = index;
      next.slot = slot;
      next.return = parent;

      if (canReuse) {
        if (key === null) unkeyed.delete(slot);
        else keyed.delete(key);
        if (forcePlacement || matched.index < lastPlacedIndex) {
          next.flags |= PlacementFlag;
        } else {
          lastPlacedIndex = matched.index;
        }
      } else {
        if (!isHydratingNewTree) next.flags |= PlacementFlag;
      }

      previous = appendChild(parent, previous, next);
    }

    // Preserve the existing keyed-before-unkeyed cleanup order.
    for (const child of keyed.values()) appendDeletion(parent, child);
    for (const child of unkeyed.values()) appendDeletion(parent, child);
  }

  function appendDeletions(parent: F, firstChild: F | null): void {
    for (let child = firstChild; child !== null; child = child.sibling) {
      appendDeletion(parent, child);
    }
  }

  function appendDeletion(parent: F, child: F): void {
    const root = rootOf(parent);
    parent.deletions ??= [];
    parent.deletions.push(child);
    root.needsCommitDeletions = true;
    root.attempt.record(parent, DeletionFlag);
  }

  function hostUpdateFlags(current: F, nextProps: Props): Flag {
    if (current.tag === TextTag) {
      return current.committedProps?.nodeValue !== nextProps.nodeValue
        ? UpdateFlag
        : NoFlags;
    }

    if (current.tag !== HostTag) return NoFlags;

    const previousProps = current.committedProps ?? {};
    let flags = NoFlags;

    if (hostPropsChanged(previousProps, nextProps)) {
      flags |= UpdateFlag;
    }
    if (
      host.shouldCommitUpdate?.(String(current.type), previousProps, nextProps)
    ) {
      flags |= UpdateFlag;
    }
    if (hostTextContentChanged(current, previousProps, nextProps)) {
      flags |= TextContentFlag;
    }

    return flags;
  }

  function hostTextContentChanged(
    current: F,
    previous: Props,
    next: Props,
  ): boolean {
    if (host.setTextContent === undefined) return false;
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
      if (!Object.hasOwn(previous, key)) continue;
      if (!committedHostProp(key)) continue;
      previousCount += 1;
      if (!(key in next) || previous[key] !== next[key]) return true;
    }

    let nextCount = 0;

    for (const key in next) {
      if (!Object.hasOwn(next, key)) continue;
      if (committedHostProp(key)) nextCount += 1;
    }

    return previousCount !== nextCount;
  }

  function committedHostProp(name: string): boolean {
    return name !== "children";
  }

  function commitRoot(root: R, finishedWork: F, coordinate = true): boolean {
    if (
      coordinate &&
      !root.pendingCapture &&
      commitCoordinator?.suspend?.(root, () => scheduleRoot(root)) === true
    ) {
      parkCoordinatedCommit(root);
      return true;
    }

    commitDepth += 1;
    try {
      const attempt = root.attempt;
      const mutate = () => {
        const recoveringHydration = root.clearContainerBeforeCommit;
        if (recoveringHydration) {
          requireHydrationHostConfig().clearContainer(root.container);
        }
        if (root.needsCommitDeletions) {
          commitDeletions(root);
          root.needsCommitDeletions = false;
        }
        if (__DEV__) assertDeletionCommitParity(finishedWork);
        if (!recoveringHydration) {
          commitAssetResourceUpdates(root);
          if (__DEV__) assertAssetResourceCommitParity(finishedWork.child);
        }
        commitDataDependencies(root);
        if (__DEV__) assertDataDependencyCommitParity(finishedWork.child);
        commitHostUpdates(root);
        if (__DEV__) assertHostUpdateCommitParity(finishedWork.child);
        commitMutationEffects(finishedWork.child);
        if (hasHiddenBoundaries)
          commitHiddenBoundaryVisibility(finishedWork.child);
        if (__DEV__) assertPlacedHostCommitParity(finishedWork.child, false);
        // Root hydration recovery clears the old document before placement.
        // Wait until the replacement <head> exists before acquiring assets.
        if (recoveringHydration) {
          commitAssetResourceUpdates(root);
          if (__DEV__) assertAssetResourceCommitParity(finishedWork.child);
        }
        root.clearContainerBeforeCommit = false;
      };
      let activateHost: void | HostCommitActivation<Instance>;
      const commitHostChanges = () => {
        // A coordinator may defer this transaction. Publish hook instances and
        // run before-layout effects only when its host mutation actually begins.
        commitLiveHookInstances(root);
        if (hasHiddenBoundaries) prepareHiddenBoundaryHooks(finishedWork.child);
        if (__DEV__) assertLiveHookInstanceParity(finishedWork.child);
        if (root.needsCommitDeletions) {
          // Retire every deleted owner before any effect, unsubscribe, or data
          // cleanup can call a hook in another deletion. Bound each walk so kept
          // siblings remain live.
          for (const owner of root.attempt.commitIndex) {
            if (owner.deletions === null) continue;
            for (const deleted of owner.deletions) {
              walkFiberSubtree(deleted, deactivateFiberHooks);
            }
          }
        }
        commitEffects(root, finishedWork.child, BeforeLayoutEffect);
        if (host.commitMutation)
          activateHost = host.commitMutation(root.container, mutate);
        else mutate();
      };
      const completeCommit = () => {
        // Recompute from committed reality: the eager render-time set is sticky, so
        // once the last hidden boundary reveals or unmounts this clears the flag and
        // the per-update parent-walk is skipped again.
        hasHiddenBoundaries = hiddenStates.size > 0;
        root.current = finishedWork;
        deactivateHydration(root);
        root.hydrationInitialElement = NoHydrationInitialElement;
        // Remaining work is read from the committed tree, not just from
        // pendingLanes minus renderLanes: an update dispatched after its fiber
        // rendered but before this line (setState in a commit-phase effect, or a
        // same-lane update while a time-sliced render of that lane was yielded)
        // lands on a lane inside renderLanes, and stripping it here would park it
        // in its hook queue forever. markLanes/markChildLanes recorded such
        // updates on the finishedWork fibers (begin cleared the lanes that
        // actually rendered), so merging finishedWork.lanes | childLanes revives
        // exactly the work still owed without resurrecting completed lanes.
        markRootCompleted(
          root,
          (root.pendingLanes & ~root.renderLanes) |
            finishedWork.lanes |
            finishedWork.childLanes,
        );
        if (includesSomeLane(finishedWork.childLanes, OffscreenLane)) {
          markRootPending(root, OffscreenLane);
          // A suspension after reveal lane expansion may have marked offscreen
          // work suspended alongside the visible lanes; let idle retries proceed.
          root.suspendedLanes &= ~OffscreenLane;
        }
        try {
          activateHost?.((instance, callback, assetOwner) => {
            try {
              callback();
            } catch (error) {
              // Deferred host callbacks no longer run on the mutation stack.
              // Shared instances need their declaring asset owner, not whichever
              // fiber last matched the DOM node. Resolve only on failure.
              let source = finishedWork;
              walkFiberSubtree(finishedWork, (node) => {
                if (
                  assetOwner === undefined
                    ? isHost(node) && node.stateNode === instance
                    : node.assetResourceOwner === assetOwner
                )
                  source = node;
              });
              root.uncaughtErrorInfo = errorInfoFor(source, error);
              throw error;
            }
          });
          commitExternalStores(root);
          if (__DEV__) assertExternalStoreCommitParity(finishedWork.child);
          attachCommittedSuspenseRetries(root, attempt.retries);
          scheduleDehydratedSuspenseRetries(root);
          commitEffects(root, finishedWork.child, BeforePaintEffect);
          flushCaughtBoundaryErrors(root);
          if (__DEV__) assertCaughtBoundaryErrorParity(finishedWork.child);
        } finally {
          // Once the tree is current its flags must be cleared even when a
          // commit step throws, or a later render would adopt stale flags.
          collectReactiveEffects(root, finishedWork.child);
          clearTransientFlags(finishedWork);
          scheduleReactiveEffects(root);
        }
        if (__DEV__ && root.devtools) {
          emitDevtoolsCommit(host, root);
        }
        flushRecoverableErrors(root);
        // Host mutations just landed: make the work loop yield at its next check
        // so the host paints before further scheduled work (React does the same
        // from commitRoot).
        requestPaint();
      };
      const candidate = attempt.finish(
        () => !markInconsistentStores(root, attempt),
        () => {
          commitHostChanges();
          completeCommit();
        },
      );
      const finishDeferredCommit = () => {
        // A late release belongs only to this candidate, never a newer attempt.
        if (root.pendingCapture !== candidate) return;
        root.pendingCapture = null;
        if (candidate.outcome === "stale") {
          resetRootWork(root);
          scheduleRoot(root);
        } else finishRootWork(root);
        // Another root may have consumed the global post-commit flush request
        // while this capture was still owned. Flush its queued sync work now.
        if (isSyncLane(getHighestPriorityLane(root.pendingLanes))) {
          needsPostCommitSyncFlush = true;
        }
        flushPostCommitSyncWork();
      };
      if (coordinate && commitCoordinator !== null) {
        const context: ReconcilerCommitContext<Container> = {
          container: root.container,
          finishedWork,
          priority: commitPriority(root.renderLanes),
          root,
          captureFinished() {
            candidate.releaseCapture();
            finishDeferredCommit();
          },
          runMutation(afterMutation) {
            const isDeferredCommit = candidate.deferred;
            if (isDeferredCommit) commitDepth += 1;
            try {
              return candidate.runMutation(afterMutation);
            } catch (error) {
              if (
                !isDeferredCommit ||
                root.pendingCapture !== candidate ||
                root.attempt !== attempt ||
                candidate.outcome !== "failed"
              )
                throw error;
              const info =
                root.uncaughtErrorInfo ?? errorInfoFor(root.current, error);
              resetRootWork(root);
              clearRootAfterUncaughtError(root);
              reportUncaughtError(root, error, info);
              if (root.onUncaughtError === null) {
                setTimeout(() => {
                  throw error;
                });
              }
              return { kind: "failed" };
            } finally {
              if (isDeferredCommit) commitDepth -= 1;
            }
          },
        };
        const result = commitCoordinator.commit(context);
        if (typeof result === "object") {
          candidate.defer(result.interrupt);
          root.pendingCapture = candidate;
          root.callback = null;
          root.callbackPriority = NoLane;
          if (candidate.captureReleased) finishDeferredCommit();
          return true;
        }
        switch (result) {
          case false:
            if (candidate.outcome !== "pending") {
              throw new Error(
                "A commit coordinator returned false after running the mutation transaction.",
              );
            }
            break;
          case "committed":
            if (candidate.outcome === "pending") {
              throw new Error(
                'A commit coordinator returned "committed" without running the mutation transaction.',
              );
            }
            return false;
        }
      }
      candidate.runMutation(() => undefined);
      return false;
    } finally {
      commitDepth -= 1;
    }
  }

  function parkCoordinatedCommit(root: R): void {
    root.parkedCoordinatedCommit = true;
    root.coalescedReadyLanes = NoLanes;
    // The scheduler callback that carried this attempt is spent; clear it so
    // the coordinator's resume callback (or a newer update) is not deduped.
    root.callback = null;
    root.callbackPriority = NoLane;
    if (getNextLanes(root, NoLanes, root.renderLanes) !== NoLanes) {
      scheduleRoot(root);
    }
  }

  function scheduleDehydratedSuspenseRetries(root: R): void {
    if (
      !root.isHydrationRoot &&
      root.dehydratedSuspenseCount === 0 &&
      !root.needsRootHydrationCompletion
    ) {
      root.dehydratedBoundaries = new Map();
      return;
    }

    const boundaries: F[] = [];
    root.dehydratedBoundaries = new Map();
    const dehydratedSuspenseCount = collectDehydratedSuspense(
      root.current.child,
      boundaries,
      root.dehydratedBoundaries,
    );
    updateDehydratedSuspenseCount(root, dehydratedSuspenseCount);
    if (boundaries.length === 0) return;

    queueMicrotask(() => {
      for (const boundary of boundaries) {
        const state = fiberSuspenseState(boundary);
        if (state?.kind !== "dehydrated") continue;

        const lane = dehydratedSuspenseRetryLane(state.boundary);
        if (lane !== NoLane) scheduleFiber(boundary, lane);
      }
    });
  }

  function collectDehydratedSuspense(
    node: F | null,
    boundaries: F[],
    byStartMarker: Map<HostNode<Instance, TextInstance>, F>,
  ): number {
    let count = 0;
    walkFiberForest(node, (cursor) => {
      const state = fiberSuspenseState(cursor);
      if (state?.kind === "dehydrated") {
        count += 1;
        byStartMarker.set(state.boundary.start, cursor);
        // A dehydrated boundary has no live children to descend into, but its
        // siblings may be retriable too (e.g. several boundaries inside one
        // revealed Activity), so keep walking the sibling chain.
        if (
          !abandonedHydrationBoundaries.has(cursor) &&
          dehydratedSuspenseRetryLane(state.boundary) !== NoLane
        ) {
          boundaries.push(cursor);
        }
        return false;
      }
      return true;
    });
    return count;
  }

  function updateDehydratedSuspenseCount(root: R, count: number): void {
    const previous = root.dehydratedSuspenseCount;
    root.dehydratedSuspenseCount = count;
    if ((previous > 0 || root.needsRootHydrationCompletion) && count === 0) {
      root.needsRootHydrationCompletion = false;
      host.completeRootHydration?.(root.container);
    }
  }

  function dehydratedSuspenseRetryLane(
    boundary: DehydratedSuspenseBoundary<Instance, TextInstance>,
  ): Lane {
    if (boundary.forceClientRender) return DefaultLane;
    if (boundary.status === "completed") return DefaultHydrationLane;
    if (
      boundary.status === "browser-rendered" ||
      boundary.status === "client-rendered"
    ) {
      return DefaultLane;
    }
    return NoLane;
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
        flushCaughtBoundaryError(root, boundary);
      }
    }

    for (const boundary of root.attempt.commitIndex) {
      flushCaughtBoundaryError(root, boundary);
    }
  }

  function assertCaughtBoundaryErrorParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      const state = fiberErrorBoundaryState(cursor);
      if (state !== null && !state.didReport) {
        throw new Error(
          "Fig internal parity error: a caught boundary error was missing " +
            "from the commit index.",
        );
      }
    });
  }

  function flushCaughtBoundaryError(root: R, node: F): void {
    const state = fiberErrorBoundaryState(node);
    if (state === null || state.didReport) return;

    state.didReport = true;
    if (node.alternate !== null) node.alternate.boundaryState = state;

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
    root.reactiveCallback?.cancel();
    root.reactiveCallback = null;
    root.pendingReactiveEffects = [];
    root.element = null;

    if (root.current.child !== null) {
      walkFiberForest(root.current.child, deactivateFiberHooks);
      deleteFiberDataTree(root.current.child);
      abortFiberEffects(root.current);
    }

    if (host.clearContainer !== undefined) {
      removePortalDescendants(root.current.child);
      releaseOutOfBandDescendants(root.current.child);
      host.clearContainer(root.container);
    } else if (root.current.child !== null) {
      let child: F | null = root.current.child;
      while (child !== null) {
        const next: F | null = child.sibling;
        remove(child, root.container);
        child = next;
      }
    }

    const current = fiber(RootTag, null, null, { children: null }, root);
    current.memoizedState = createQueuedHook<FigNode>(StateHook, null);
    current.memoizedProps = current.props;
    current.committedProps = current.props;
    root.current = current;
    resetRootWork(root);
    root.clearContainerBeforeCommit = false;
    root.hydrationInitialElement = NoHydrationInitialElement;
    root.commitEffectPhases = 0;
    root.needsCommitDeletions = false;
    root.committedCaughtErrors.length = 0;
    markRootCompleted(root, NoLanes);
    pendingRoots.delete(root);
  }

  function commitMutationEffects(node: F | null, hidden = false): void {
    let cursor = node;

    while (cursor !== null) {
      const subtreeMutation = (cursor.subtreeFlags & MutationMask) !== 0;

      if ((cursor.flags & MutationMask) === 0 && !subtreeMutation) {
        cursor = cursor.sibling;
        continue;
      }

      if ((cursor.flags & PlacementFlag) !== 0) {
        cursor = commitPlacementRun(cursor, hidden);
        continue;
      }

      if (cursor.tag === PortalTag) {
        commitPortal(cursor);
      }

      if (cursor.tag === ActivityTag && (cursor.flags & HydrationFlag) !== 0) {
        commitHydratedActivityBoundary(cursor);
      }

      // Hydration commits are position-sensitive (Activity templates unpack
      // above, Suspense boundaries commit below), so they stay in the walk
      // rather than the host-update queue pass.
      if (
        (cursor.flags & HydrationFlag) !== 0 &&
        (cursor.flags & HostUpdateMask) !== 0 &&
        isHost(cursor)
      ) {
        const hostFiber = cursor;
        commitHostMutation(hostFiber, () => commitUpdate(hostFiber));
        if (hidden) hideHostFiber(hostFiber);
      }

      if ((cursor.flags & AdoptedFlag) === 0 && subtreeMutation) {
        commitMutationEffects(cursor.child, hidden || isHiddenBoundary(cursor));
      }

      if (cursor.tag === SuspenseTag && (cursor.flags & HydrationFlag) !== 0) {
        commitHydratedSuspenseBoundary(cursor);
      }

      cursor = cursor.sibling;
    }
  }

  function commitPlacementRun(firstPlaced: F, hidden: boolean): F | null {
    const lastPlaced = placementRunTail(firstPlaced);
    const afterPlaced = lastPlaced.sibling;
    const before = hostSibling(lastPlaced);

    for (let placed: F | null = firstPlaced; placed !== afterPlaced;) {
      if (placed === null) break;

      const current: F = placed;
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
      if (hasHiddenBoundaries && hostOwnsChildren) {
        hideNestedBoundaryContent(current.child);
      }
      commitHostMutation(current, () => commitPlacement(current, before));
      if (placedHidden) hidePlacedNode(current);
      if (!hostOwnsChildren) {
        commitMutationEffects(current.child, placedHidden);
      } else {
        commitPortalsInPreassembledSubtree(current.child, placedHidden);
      }
      placed = next;
    }

    return afterPlaced;
  }

  // setNodeVisibility keeps a hidden boundary's own subtree untouched, but a
  // FRESH hidden boundary's content was never hidden; hide its children.
  function hidePlacedNode(node: F): void {
    if (isHiddenBoundary(node)) setSubtreeVisibility(node.child, true);
    else setNodeVisibility(node, true);
  }

  function hideNestedBoundaryContent(node: F | null): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if (isHiddenBoundary(cursor)) setSubtreeVisibility(cursor.child, true);
      hideNestedBoundaryContent(cursor.child);
    }
  }

  function commitPortalsInPreassembledSubtree(
    node: F | null,
    hidden: boolean,
  ): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      const cursorHidden = hidden || isHiddenBoundary(cursor);
      if (cursor.tag === PortalTag) {
        if (cursorHidden) setSubtreeVisibility(cursor.child, true);
        if (hasHiddenBoundaries) hideNestedBoundaryContent(cursor.child);
        commitHostMutation(cursor, () => commitPlacement(cursor));
        if (cursorHidden) setNodeVisibility(cursor, true);
        commitMutationEffects(cursor.child, cursorHidden);
      } else {
        commitPortalsInPreassembledSubtree(cursor.child, cursorHidden);
      }
    }
  }

  function commitHostMutation(source: F, mutation: () => void): void {
    try {
      mutation();
    } catch (error) {
      rootOf(source).uncaughtErrorInfo = errorInfoFor(source, error);
      throw error;
    }
  }

  function isPreassembledHostSubtree(node: F): boolean {
    return (node.flags & AssembledFlag) !== 0;
  }

  function isSingletonFiber(node: F): boolean {
    return (
      node.tag === HostTag && (node.flags & SingletonStaticFlag) !== NoFlags
    );
  }

  function placementRunTail(node: F): F {
    let tail = node;
    while (
      tail.sibling !== null &&
      (tail.sibling.flags & PlacementFlag) !== 0
    ) {
      tail = tail.sibling;
    }
    return tail;
  }

  function commitPlacement(
    node: F,
    before: HostNode<Instance, TextInstance> | null = hostSibling(node),
  ): void {
    if (isHost(node)) {
      if (isSingletonFiber(node)) {
        if (node.committedProps === null) {
          requireSingletonHostConfig().acquireSingletonInstance(
            node.stateNode as Instance,
            node.props,
          );
        }
        markHostCommitted(node);
        return;
      }
      if (node.tag === HostTag && isHoistedFiber(node)) {
        // First commit only: a move keeps the out-of-band instance in place.
        if (node.committedProps === null) acquireHoistedInstance(node);
        markHostCommitted(node);
        markHostSubtreeCommitted(node.child);
        return;
      }
      if (shouldCommitPlacementUpdate(node)) commitUpdate(node);
      host.insertBefore(hostParent(node), hostNode(node), before);
      markHostCommitted(node);
      if (isPreassembledHostSubtree(node)) markHostSubtreeCommitted(node.child);
    } else {
      if (node.tag === PortalTag) {
        commitPortal(node);
        before = null;
      }
      if (node.alternate !== null) {
        for (let child = node.child; child !== null; child = child.sibling) {
          insertHostSubtree(child, before);
        }
      }
    }
  }

  function commitPortal(node: F): void {
    host.preparePortalContainer?.(
      portalTarget(node),
      rootOf(node).container,
      hostParent(node),
    );
    markHostCommitted(node);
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
    node: F,
    before: HostNode<Instance, TextInstance> | null,
  ): void {
    if (isHost(node)) {
      if ((node.flags & PlacementFlag) === 0) commitPlacement(node, before);
      return;
    }
    if (node.tag === PortalTag) return;
    for (let child = node.child; child !== null; child = child.sibling) {
      insertHostSubtree(child, before);
    }
  }

  function commitUpdate(node: F): void {
    if (node.tag === TextTag) {
      host.commitTextUpdate(
        node.stateNode as TextInstance,
        String(node.props.nodeValue),
      );
    } else if (node.tag === HostTag && isHoistedFiber(node)) {
      commitHoistedUpdate(node);
    } else if (
      (node.flags & HydrationFlag) !== 0 &&
      host.commitHydratedInstance !== undefined
    ) {
      host.commitHydratedInstance(node.stateNode as Instance, node.props);
    } else {
      const previousProps = previousCommittedProps(node);

      if ((node.flags & UpdateFlag) !== 0) {
        host.commitUpdate(
          node.stateNode as Instance,
          previousProps,
          node.props,
        );
      }

      if ((node.flags & TextContentFlag) !== 0) {
        commitHostTextContent(node, previousProps);
      }
    }

    markHostCommitted(node);
  }

  function commitHoistedUpdate(node: F): void {
    const hoistedHost = requireHoistedAssetHostConfig();
    const previousProps = previousCommittedProps(node);
    const instance = node.stateNode as Instance;
    const next =
      hoistedHost.updateHoistedInstance(
        instance,
        previousProps,
        node.props,
        assetResourceOwner(node),
      ) ?? instance;

    if (next !== instance) adoptSwappedHoistedInstance(node, next);
  }

  // The host returns a fully updated shared instance. Adopt it on both
  // alternates so subsequent updates and release target the live node.
  function adoptSwappedHoistedInstance(node: F, next: Instance): void {
    node.stateNode = next;
    if (node.alternate !== null) node.alternate.stateNode = next;
  }

  function commitHydratedSuspenseBoundary(node: F): void {
    const boundary = dehydratedSuspenseBoundary(node.alternate);

    if (boundary === null) return;
    host.commitHydratedSuspenseBoundary?.(boundary);
  }

  function commitHydratedActivityBoundary(node: F): void {
    const state = fiberActivityState(node);
    if (state?.dehydrated == null) return;

    requireActivityHydrationHostConfig().commitHydratedActivityBoundary(
      state.dehydrated.boundary,
    );
    state.dehydrated = null;
  }

  function commitHostTextContent(node: F, previousProps: Props): void {
    if (host.setTextContent === undefined || node.tag !== HostTag) return;

    const nextText = hostTextContent(node.props.children);
    if (nextText !== null) {
      host.setTextContent(node.stateNode as Instance, nextText);
    } else if (hostTextContent(previousProps.children) !== null) {
      host.setTextContent(node.stateNode as Instance, "");
    }
  }

  function previousCommittedProps(node: F): Props {
    return (
      node.committedProps ??
      node.alternate?.committedProps ??
      node.alternate?.memoizedProps ??
      {}
    );
  }

  function markHostCommitted(node: F): void {
    node.committedProps = node.props;
    if (node.alternate !== null) node.alternate.committedProps = node.props;
  }

  function markHostSubtreeCommitted(node: F | null): void {
    walkFiberForest(node, (child) => {
      // Hoisted descendants were left out of complete-time assembly; acquire
      // them on the subtree's first commit (moves find committedProps set).
      if (child.committedProps === null && isHoistedFiber(child)) {
        acquireHoistedInstance(child);
      }
      if (isHost(child)) markHostCommitted(child);
    });
  }

  function acquireHoistedInstance(node: F): void {
    const hoistedHost = requireHoistedAssetHostConfig();
    const instance = node.stateNode as Instance;
    const resolved =
      hoistedHost.commitHoistedInstance(
        instance,
        node.props,
        assetResourceOwner(node),
      ) ?? instance;
    if (resolved === instance) return;

    // The identity resolved to a shared live instance (e.g. inserted while
    // this render was suspended); drop the stale duplicate.
    adoptSwappedHoistedInstance(node, resolved);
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
      if ((cursor.flags & HostUpdateMask) === 0 || !isHost(cursor)) continue;
      if ((cursor.flags & (HydrationFlag | PlacementFlag)) !== 0) continue;
      // First commits belong to placement/assembly — except text, whose
      // first "update" is how hydration applies a differing value.
      if (cursor.committedProps === null && cursor.tag !== TextTag) continue;
      commitHostMutation(cursor, () => commitUpdate(cursor));
      // Prerendered mutations inside hidden trees must stay hidden.
      if (hasHiddenBoundaries && isInsideHiddenBoundary(cursor)) {
        hideHostFiber(cursor);
      }
      // Own-fiber update bits never reach subtreeFlags, so the flag-clearing
      // walk cannot be relied on to reach them; the pass owns their cleanup.
      cursor.flags &= ~HostUpdateMask;
    }
  }

  function assertHostUpdateCommitParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      if (
        (cursor.flags & HostUpdateMask) !== 0 &&
        (cursor.flags & (HydrationFlag | PlacementFlag)) === 0 &&
        (cursor.committedProps !== null || cursor.tag === TextTag) &&
        isHost(cursor)
      ) {
        throw new Error(
          "Fig internal parity error: a host fiber with pending updates " +
            "was missing from the commit index.",
        );
      }

      return (cursor.flags & AdoptedFlag) === 0;
    });
  }

  function commitDeletions(root: R): void {
    for (const cursor of root.attempt.commitIndex) {
      if (cursor.deletions === null) continue;
      const parent = isHostParent(cursor)
        ? hostParentFor(cursor)
        : hostParent(cursor);
      for (const child of cursor.deletions) {
        // One walk, bounded to the deleted subtree: a deletion entry's old
        // sibling pointers still reference kept fibers whose hook state is
        // shared with the live generation, so a forest walk here would tear
        // down hooks that are still mounted.
        walkFiberSubtree(child, (deleted) => {
          deleteFiberDataOwner(deleted, root);
          abortFiberHooks(deleted, false);
        });
        // Deletion is the one event that invalidates a committed fiber
        // identity; record it at the source by severing the subtree root's
        // upward links (both generations die together). Every return chain
        // out of the deleted subtree passes through one of the root's two
        // generations, so anything that later schedules through a deleted
        // fiber — a late suspense retry, a setState from a stale closure —
        // fails root lookup and no-ops instead of marking phantom lanes.
        // Severing waits until here because the teardown above still
        // resolves roots through these chains.
        child.return = null;
        if (child.alternate !== null) child.alternate.return = null;
        remove(child, parent);
      }
      cursor.deletions = null;
    }
  }

  function assertDeletionCommitParity(node: F): void {
    walkFiberSubtree(node, (cursor) => {
      if (cursor.deletions !== null) {
        throw new Error(
          "Fig internal parity error: a fiber with pending deletions was " +
            "missing from the commit index.",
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
      if (!cursor.dataDependenciesDirty) continue;
      const consistent = root.dataStore.commitDataDependencies(
        cursor,
        cursor.alternate,
        root.attempt.reads.get(cursor)?.data,
      );
      cursor.dataDependenciesDirty = false;
      if (cursor.alternate !== null)
        cursor.alternate.dataDependenciesDirty = false;
      if (!consistent) {
        const lane =
          hasHiddenBoundaries && isInsideHiddenBoundary(cursor)
            ? OffscreenLane
            : SyncLane;
        scheduleFiber(cursor, lane);
        if (isSyncLane(lane)) needsPostCommitSyncFlush = true;
      }
    }
  }

  function commitAssetResourceUpdates(root: R): void {
    if (host.commitAssetResources === undefined) return;

    for (const cursor of root.attempt.commitIndex) {
      if ((cursor.flags & AssetFlag) === 0) continue;
      commitHostMutation(cursor, () =>
        host.commitAssetResources?.(
          (cursor.committedProps?.assets as FigAssetResourceList | undefined) ??
            null,
          cursor.props.assets as FigAssetResourceList,
          assetResourceOwner(cursor),
        ),
      );
      cursor.committedProps = cursor.props;
      if (cursor.alternate !== null) {
        cursor.alternate.committedProps = cursor.props;
      }
      cursor.flags &= ~AssetFlag;
    }
  }

  function assertAssetResourceCommitParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      if ((cursor.flags & AssetFlag) !== 0) {
        throw new Error(
          "Fig internal parity error: an Assets fiber with pending resource " +
            "work was missing from the commit index.",
        );
      }
      return (cursor.flags & AdoptedFlag) === 0;
    });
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
        throw new Error(
          "Fig internal parity error: a placed host fiber has no committed " +
            "props after the mutation phase (a subtree insertion skipped " +
            "commit marking).",
        );
      }
      if (childPlaced || (child.subtreeFlags & PlacementFlag) !== 0) {
        assertPlacedHostCommitParity(child.child, childPlaced);
      }
    }
  }

  function assertDataDependencyCommitParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      if (cursor.dataDependenciesDirty) {
        throw new Error(
          "Fig internal parity error: a fiber with dirty data dependencies " +
            "was missing from the commit index.",
        );
      }

      return (cursor.flags & AdoptedFlag) === 0;
    });
  }

  function deleteFiberDataTree(node: F): void {
    const root = rootOf(node);
    walkFiberForest(node, (cursor) => {
      deleteFiberDataOwner(cursor, root);
    });
  }

  function deleteFiberDataOwner(node: F, root: R): void {
    const store = root.dataStore;
    for (const boundary of [node, node.alternate]) {
      if (boundary === null) continue;
      const held = root.suspendedDataReads.get(boundary);
      if (held === undefined) continue;
      root.suspendedDataReads.delete(boundary);
      store.releaseDataReads(held.reads);
    }
    store.releaseDataOwner(node);
    if (node.alternate !== null) store.releaseDataOwner(node.alternate);
    // A hidden boundary removed from the tree stops counting toward
    // `hasHiddenBoundaries`; both generations share the one state object.
    const state = fiberActivityState(node);
    if (state !== null) hiddenStates.delete(state);
  }

  function dehydratedActivityBoundary(node: F): Instance | null {
    return node.tag === ActivityTag
      ? (fiberActivityState(node)?.dehydrated?.boundary ?? null)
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
      removePortalChildren(node);
      host.removePortalContainer?.(portalTarget(node));
      return;
    }

    if (node.tag === AssetsTag) releaseAssetResources(node);

    if (node.tag === HostTag && isHoistedFiber(node)) {
      requireHoistedAssetHostConfig().removeHoistedInstance(
        node.stateNode as Instance,
        assetResourceOwner(node),
      );
      return;
    }

    if (isSingletonFiber(node)) {
      const instance = node.stateNode as Instance;
      for (let child = node.child; child !== null; child = child.sibling) {
        remove(child, instance);
      }
      requireSingletonHostConfig().releaseSingletonInstance(
        instance,
        node.committedProps ?? node.props,
      );
      return;
    }

    if (isHost(node)) {
      removePortalDescendants(node.child);
      releaseOutOfBandDescendants(node.child);
      host.removeChild(parent, hostNode(node));
      return;
    }

    for (let child = node.child; child !== null; child = child.sibling) {
      remove(child, parent);
    }
  }

  // Hoisted instances and declarative assets are not DOM descendants of the
  // removed host, so the top-node removal above never reaches them; release
  // them explicitly.
  function releaseOutOfBandDescendants(node: F | null): void {
    if (
      host.resolveHoistedInstance === undefined &&
      host.commitAssetResources === undefined
    ) {
      return;
    }

    for (let child = node; child !== null; child = child.sibling) {
      if (child.tag === PortalTag) continue;

      if (child.tag === AssetsTag) releaseAssetResources(child);

      if (child.tag === HostTag && isHoistedFiber(child)) {
        if (child.committedProps !== null && child.stateNode !== null) {
          requireHoistedAssetHostConfig().removeHoistedInstance(
            child.stateNode as Instance,
            assetResourceOwner(child),
          );
        }
        continue;
      }

      releaseOutOfBandDescendants(child.child);
    }
  }

  function releaseAssetResources(node: F): void {
    if (
      node.tag !== AssetsTag ||
      node.committedProps === null ||
      host.commitAssetResources === undefined
    ) {
      return;
    }
    host.commitAssetResources(
      node.committedProps.assets as FigAssetResourceList,
      null,
      assetResourceOwner(node),
    );
    node.committedProps = null;
    if (node.alternate !== null) node.alternate.committedProps = null;
  }

  function removePortalChildren(node: F): void {
    const parent = portalTarget(node);
    for (let child = node.child; child !== null; child = child.sibling) {
      remove(child, parent);
    }
  }

  function removePortalDescendants(node: F | null): void {
    for (let child = node; child !== null; child = child.sibling) {
      if (child.tag === PortalTag) {
        remove(child, portalTarget(child));
      } else {
        removePortalDescendants(child.child);
      }
    }
  }

  function hostParent(node: F): Parent<Container, Instance> {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      if (isHostParent(parent)) return hostParentFor(parent);
    }

    throw new Error("Could not find a host parent for fiber.");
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

  function hostSibling(node: F): HostNode<Instance, TextInstance> | null {
    // Root hydration recovery removes every existing host sibling before
    // placement. Keep the flag live through mutations so none of those
    // detached nodes can become an insertion anchor.
    if (rootOf(node).clearContainerBeforeCommit) return null;

    const dehydratedBoundary = dehydratedSuspenseParent(node);
    if (dehydratedBoundary !== null) return dehydratedBoundary.start;

    let cursor: F = node;

    search: while (true) {
      while (cursor.sibling === null) {
        if (cursor.return === null || isHostParent(cursor.return)) {
          return null;
        }
        cursor = cursor.return;
      }

      cursor = cursor.sibling;

      while (!isHost(cursor)) {
        const dehydratedActivity = dehydratedActivityBoundary(cursor);
        if (dehydratedActivity !== null) return dehydratedActivity;

        if (
          cursor.tag === PortalTag ||
          (cursor.flags & PlacementFlag) !== 0 ||
          cursor.child === null
        ) {
          continue search;
        }
        cursor = cursor.child;
      }

      if ((cursor.flags & PlacementFlag) === 0 && !isHoistedFiber(cursor)) {
        return hostNode(cursor);
      }
    }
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

  function dehydratedSuspenseBoundary(
    node: F | null | undefined,
  ): DehydratedSuspenseBoundary<Instance, TextInstance> | null {
    const state = fiberSuspenseState(node);
    return state?.kind === "dehydrated" ? state.boundary : null;
  }

  function fiberSuspenseState(
    node: F | null | undefined,
  ): SuspenseState<Container, Instance, TextInstance> | null {
    return node?.tag === SuspenseTag
      ? (node.boundaryState as SuspenseState<
          Container,
          Instance,
          TextInstance
        > | null)
      : null;
  }

  function fiberErrorBoundaryState(
    node: F | null | undefined,
  ): ErrorBoundaryState | null {
    return node?.tag === ErrorBoundaryTag
      ? (node.boundaryState as ErrorBoundaryState | null)
      : null;
  }

  function fiberActivityState(
    node: F | null | undefined,
  ): ActivityState<Instance> | null {
    return node?.tag === ActivityTag
      ? (node.boundaryState as ActivityState<Instance> | null)
      : null;
  }

  function ensureFiberActivityState(node: F): ActivityState<Instance> {
    const current = fiberActivityState(node);
    if (current !== null) return current;

    const state: ActivityState<Instance> = { hidden: false, dehydrated: null };
    node.boundaryState = state;
    return state;
  }

  function scheduleFiber(node: F, lane: Lane): void {
    markLanes(node, lane);
    const root = scheduleParentPath(node.return, lane);
    const alternateRoot = scheduleParentPath(
      node.alternate?.return ?? null,
      lane,
    );
    const scheduledRoot =
      node.tag === RootTag ? (node.stateNode as R) : (root ?? alternateRoot);
    if (scheduledRoot === null) return;

    markRootPending(scheduledRoot, lane);
    scheduleOrBatchRoot(scheduledRoot);
  }

  function scheduleParentPath(parent: F | null, lane: Lane): R | null {
    for (; parent !== null; parent = parent.return) {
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
    root.suspendedThenables.set(thenable, mergeLanes(previousLanes, lanes));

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
      if (
        parent.tag === ErrorBoundaryTag &&
        fiberErrorBoundaryState(parent) === null
      ) {
        return parent;
      }
    }

    return null;
  }

  function captureSuspenseBoundary(boundary: F, thenable: Thenable): F | null {
    const root = rootOf(boundary);
    const lanes = root.renderLanes;
    // Two pings per suspension. The root ping is identity-free: if this
    // render never commits (preserved suspension, restart, interruption),
    // the resolved thenable revives the suspended lanes at the root, and it
    // no-ops once the lanes committed (markRootPinged masks by
    // suspendedLanes). The boundary retry is recorded here but attached only
    // at commit, to the fiber identity the commit blessed.
    attachPing(root, thenable, lanes);
    const retryReads: RetryQueueRead[] = [];
    for (const owner of root.attempt.commitIndex.slice(
      boundary.renderCheckpoint?.work,
    )) {
      if (owner.retryQueueReads !== undefined)
        retryReads.push(...owner.retryQueueReads);
      let previous = owner.alternate?.memoizedState ?? null;
      // Preserved clones did not attempt their queues. Nested fallbacks carry
      // their actual reads above; do not release an unvisited sibling's lanes.
      if (owner.memoizedState === previous) continue;
      for (let hook = owner.memoizedState; hook !== null; hook = hook.next) {
        if (isQueuedHook(hook)) {
          const committed =
            previous !== null && isQueuedHook(previous) ? previous : null;
          if (
            hook.readThrough > hook.queue.offset ||
            committed?.baseQueue != null
          ) {
            retryReads.push({ candidate: hook, committed, lanes });
          }
        }
        previous = previous?.next ?? null;
      }
    }
    const nestedRetries = root.attempt.retries.slice(
      boundary.renderCheckpoint?.retries,
    );
    const suspendedReads =
      boundary.renderCheckpoint === undefined
        ? []
        : root.attempt.readKeys(boundary.renderCheckpoint);
    rollbackBoundaryCommitWork(root, boundary);
    // The boundary takes over the discarded content's reads: committed with
    // its fallback, it subscribes to those keys, so values the content already
    // read stay cached and a source that only a watch can deliver stays open
    // exactly as long as the fallback waits for its retry.
    // The rollback also dropped the boundary's own index entry (recorded in
    // beginSuspense, after its checkpoint), so record it again either way.
    const reads = root.attempt.dataReads(boundary);
    for (const key of suspendedReads) root.dataStore.holdDataRead(reads, key);
    boundary.dataDependenciesDirty = true;
    root.attempt.record(boundary);
    // A suspended fallback abandons its inner boundary, but resolving that
    // boundary's primary must still wake the surviving outer boundary. Keep
    // its promises without attaching retries to discarded fiber identities.
    for (const { thenable, lanes } of nestedRetries) {
      root.attempt.recordRetry({ boundary, thenable, lanes });
    }
    root.attempt.recordRetry({ boundary, thenable, lanes });
    // The boundary's own deletions (e.g. the committed fallback recorded by
    // the reveal path) belong to the boundary, not its discarded subtree;
    // requeue them. Paths that discard them null boundary.deletions, which
    // leaves this entry inert.
    if (boundary.deletions !== null) root.attempt.record(boundary);

    const dehydrated = fiberSuspenseState(boundary.alternate);
    if (
      root.hydratingSuspenseBoundary === boundary &&
      dehydrated?.kind === "dehydrated"
    ) {
      // Hydrating this boundary suspended. Abandon the attempt and stay
      // dehydrated so the server-rendered content survives; the retry
      // recorded above re-attempts hydration once the thenable settles, so
      // commit-time dehydrated retry scheduling must skip the boundary until
      // then.
      leaveSuspenseHydration(root, boundary, dehydrated.boundary);
      boundary.boundaryState = dehydrated;
      boundary.flags &= ~HydrationFlag;
      boundary.child = null;
      abandonedHydrationBoundaries.add(boundary);
      if (boundary.alternate !== null) {
        abandonedHydrationBoundaries.add(boundary.alternate);
      }
      return completeUnit(boundary);
    }

    if (shouldPreserveSuspenseBoundary(root, boundary)) {
      // The attempt is about to be discarded, but the transition still waits
      // for this data. Transfer ownership before resetRootWork releases it.
      holdSuspendedDataReads(
        root,
        boundary.alternate ?? boundary,
        lanes,
        suspendedReads,
      );
      markRootSuspended(root, lanes);
      throw PreservedSuspense;
    }

    const currentPrimary = suspensePrimaryFiber(boundary.alternate);
    if (currentPrimary !== null) {
      boundary.boundaryState = { kind: "fallback", primaryChild: null };
      boundary.deletions = null;
      boundary.retryQueueReads = retryReads;
      root.attempt.record(boundary);
      hasHiddenBoundaries = true;
      const primary = suspensePrimaryWorkInProgress(
        boundary,
        currentPrimary,
        "hidden",
      );
      // Render may be abandoned: share the committed forest without changing
      // its parent links until this primary actually commits.
      primary.child = currentPrimary.child;
      primary.hiddenState = { currentFirstChild: currentPrimary.child };
      // Retained hidden descendants advertise no live commit work.
      primary.subtreeFlags = NoFlags;
      root.attempt.record(primary);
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
    const fallback = suspenseFallbackWorkInProgress(boundary, null, 0);
    boundary.child = fallback;
    return fallback;
  }

  function captureErrorBoundary(
    boundary: F,
    error: unknown,
    source: F,
  ): F | null {
    const root = rootOf(boundary);
    rollbackBoundaryCommitWork(root, boundary);
    root.attempt.record(boundary);
    const state = createErrorBoundaryState(error, source);
    boundary.boundaryState = state;
    reconcileCurrentChildren(boundary, errorBoundaryFallback(boundary, state));
    return boundary.child ?? completeUnit(boundary);
  }

  function rollbackBoundaryCommitWork(root: R, boundary: F): void {
    const checkpoint = boundary.renderCheckpoint;
    if (checkpoint === undefined) return;
    for (const owner of root.attempt.commitIndex.slice(checkpoint.work)) {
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
    root.attempt.rollback(checkpoint);
  }

  function captureCommittedErrorBoundary(
    boundary: F,
    error: unknown,
    source: F,
  ): void {
    rootOf(boundary).committedCaughtErrors.push(boundary);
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

  function holdSuspendedDataReads(
    root: R,
    owner: F,
    lanes: Lanes,
    keys: string[],
  ): void {
    if (keys.length === 0) return;
    let held =
      root.suspendedDataReads.get(owner) ??
      (owner.alternate === null
        ? undefined
        : root.suspendedDataReads.get(owner.alternate));
    if (held === undefined) {
      held = { lanes, reads: new Map() };
      root.suspendedDataReads.set(owner, held);
    } else {
      held.lanes |= lanes;
    }
    for (const key of keys) root.dataStore.holdDataRead(held.reads, key);
  }

  function shouldPreserveSuspenseBoundary(root: R, boundary: F): boolean {
    return (
      boundary.alternate !== null &&
      fiberSuspenseState(boundary.alternate) === null &&
      isTransitionOrDeferredRender(root)
    );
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
    for (const { boundary, thenable, lanes } of retries) {
      // A boundary that re-suspends on a still-pending thenable in a later
      // commit would otherwise stack duplicate listeners; one per conceptual
      // boundary (either generation) is enough.
      let attached = root.attachedSuspenseRetries.get(thenable);
      if (attached === undefined) {
        attached = new WeakSet();
        root.attachedSuspenseRetries.set(thenable, attached);
      }
      if (
        attached.has(boundary) ||
        (boundary.alternate !== null && attached.has(boundary.alternate))
      ) {
        continue;
      }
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

    const contexts = changedParentContexts(node);
    node.flags |= ContextPropagationFlag;
    if (contexts === null) return false;

    const current = node.alternate;
    if (current === null) return false;

    for (const context of contexts) {
      if ((current.contextMask & contextBit(context)) === 0) {
        continue;
      }

      for (let child = current.child; child !== null; child = child.sibling) {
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
      if (contextListIncludes(seen, context)) continue;
      seen = appendContext(seen, context);
      if (changedContextProvider(parent)) {
        changed = appendContext(changed, context);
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
    node.lanes = mergeLanes(node.lanes, lane);
    if (node.alternate !== null) {
      node.alternate.lanes = mergeLanes(node.alternate.lanes, lane);
    }
  }

  function markChildLanes(node: F, lane: Lane): void {
    node.childLanes = mergeLanes(node.childLanes, lane);
    if (node.alternate !== null) {
      node.alternate.childLanes = mergeLanes(node.alternate.childLanes, lane);
    }
  }

  function markSubtreeFlag(node: F, flag: Flag): void {
    for (let parent = node.return; parent !== null; parent = parent.return) {
      parent.subtreeFlags |= flag;
    }
  }

  function createWorkInProgress(current: F, props: Props): F {
    const next =
      current.alternate ??
      fiber(current.tag, current.type, current.key, props, current.stateNode);

    const mountingHost =
      (isHost(current) || current.tag === PortalTag) &&
      current.committedProps === null &&
      (current.flags & HydrationFlag) === 0;

    next.props = props;
    next.memoizedProps = current.memoizedProps;
    next.committedProps = current.committedProps;
    next.assetResourceOwner = current.assetResourceOwner;
    next.memoizedState = current.memoizedState;
    // Hook retry state survives an initial suspension; ordinary host output
    // does not. Reusing a never-committed instance retains stale children and
    // props, and confuses speculative deletion with removal from live DOM.
    // Hydrated and renderer-owned identities have separate acquisition paths.
    next.stateNode =
      mountingHost &&
      (current.flags & (HoistedStaticFlag | SingletonStaticFlag)) === 0
        ? null
        : current.stateNode;
    next.return = current.return;
    next.child = null;
    next.sibling = null;
    next.index = current.index;
    next.slot = current.slot;
    // Exactly the host identity bits survive the clone, in both directions:
    // - HoistedStaticFlag MUST carry. It is set once, when the instance is
    //   resolved, and never re-derived; a clone without it would misroute
    //   commit work — most dangerously deletion, where host.removeChild at
    //   the fiber position targets an instance that lives in <head>
    //   (NotFoundError in a real DOM).
    // - SingletonStaticFlag MUST carry so placement and deletion continue to
    //   acquire/release the persistent host instance instead of inserting or
    //   removing it.
    // - ViewTransitionStaticFlag MUST NOT carry. complete() re-derives it
    //   for every fiber a render visits, so carrying it only matters for
    //   clones that never complete: a stale bit would advertise transition
    //   work without a render having established it for this commit.
    next.flags = current.flags & (HoistedStaticFlag | SingletonStaticFlag);
    if (mountingHost) {
      // A retained fiber is still a mount until it acquired host ownership.
      next.flags |= PlacementFlag;
    }
    next.subtreeFlags = NoFlags;
    next.deletions = null;
    next.lanes = current.lanes;
    next.childLanes = current.childLanes;
    next.effects = null;
    next.contextDependencies = current.contextDependencies;
    next.contextMask = current.contextMask;
    next.dataDependenciesDirty = false;
    next.boundaryState = current.boundaryState;
    next.hiddenState = null;
    next.retryQueueReads = undefined;
    next.alternate = current;
    current.alternate = next;

    return next;
  }

  function cloneChildFibers(parent: F): void {
    let current = parent.alternate?.child ?? null;
    let previous: F | null = null;
    parent.child = null;
    parent.deletions = null;

    while (current !== null) {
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

  function fiberFrom(child: NormalizedChild): F | null {
    if (typeof child === "string") {
      return fiber(TextTag, null, null, { nodeValue: child }, null);
    }

    if (isPortal(child)) {
      return fiber(PortalTag, null, child.key, portalProps(child), null);
    }

    if (isValidElement(child)) {
      return fiber(tagFor(child), child.type, child.key, child.props, null);
    }

    if (isThenable(child)) {
      return fiber(ThenableTag, null, null, { thenable: child }, null);
    }

    return null;
  }

  function portalTarget(node: F): Parent<Container, Instance> {
    return node.props.target as Parent<Container, Instance>;
  }

  function fiber(
    tag: Tag,
    type: FiberType,
    key: string | number | null,
    props: Props,
    stateNode: F["stateNode"],
  ): F {
    return {
      tag,
      type,
      key,
      props,
      memoizedProps: null,
      committedProps: null,
      memoizedState: null,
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
      dataDependenciesDirty: false,
      assetResourceOwner: null,
      boundaryState: null,
      hiddenState: null,
      // Keep fresh and reused fibers on the same object layout. Adding this
      // during cloning makes repeated Suspense and error recovery much slower.
      retryQueueReads: undefined,
    };
  }

  function assetResourceOwner(node: F): AssetResourceOwner {
    // Lifecycle walks can retain either fiber generation. Normalize the
    // identity on every access so acquisition and release cannot disagree.
    const owner =
      node.assetResourceOwner ??
      node.alternate?.assetResourceOwner ??
      ({} as AssetResourceOwner);
    node.assetResourceOwner = owner;
    if (node.alternate !== null) node.alternate.assetResourceOwner = owner;
    return owner;
  }

  function rootOf(node: F): R {
    const root = rootOfOrNull(node);
    if (root === null) throw new Error("Could not find a root for fiber.");
    return root;
  }

  // Deletion teardown severs return pointers, so fibers held past unmount
  // (transition starters, stale closures) legitimately have no root. Paths
  // reachable from user code after unmount take this form; render- and
  // commit-time paths keep the throwing rootOf invariant.
  function rootOfOrNull(node: F): R | null {
    for (let parent: F | null = node; parent !== null; parent = parent.return) {
      if (parent.tag === RootTag) return parent.stateNode as R;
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
      if (!hasRefreshHandler() || mountedRoots.size === 0) return;

      runWithStaleRefreshFamilies(update.staleFamilies, () => {
        flushSync(() => {
          for (const root of mountedRoots) {
            scheduleFamilyRefresh(root.current.child, update);
          }
        });
      });
    }
  }

  function scheduleFamilyRefresh(node: F | null, update: RefreshUpdate): void {
    if (__DEV__) {
      if (node === null) return;

      if (node.tag === FunctionTag && hasRefreshHandler()) {
        const family = refreshFamilyFor(node.type);
        if (family !== undefined) {
          if (update.staleFamilies.has(family)) {
            remountForRefresh(node);
          } else if (update.updatedFamilies.has(family)) {
            // Mark the instance dirty so render bailouts don't skip it.
            scheduleFiber(node, SyncLane);
          }
        }
      }

      scheduleFamilyRefresh(node.child, update);
      scheduleFamilyRefresh(node.sibling, update);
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
        scheduleFiber(parent, SyncLane);
      }
    }
  }

  function findDehydratedSuspenseBoundaryForTarget(
    node: F | null,
    target: unknown,
  ): F | null {
    if (node === null || host.isTargetWithinSuspenseBoundary === undefined) {
      return null;
    }

    const state = fiberSuspenseState(node);
    if (
      state?.kind === "dehydrated" &&
      host.isTargetWithinSuspenseBoundary(target, state.boundary)
    ) {
      return node;
    }

    return (
      findDehydratedSuspenseBoundaryForTarget(node.child, target) ??
      findDehydratedSuspenseBoundaryForTarget(node.sibling, target)
    );
  }

  function isHiddenBoundary(node: F): boolean {
    return node.tag === ActivityTag && activityHidden(node.props);
  }

  function requireActivityHostConfig(): ActivityVisibilityHostConfig {
    if (activityHostConfig !== null) return activityHostConfig;

    if (
      host.hideInstance === undefined ||
      host.unhideInstance === undefined ||
      host.hideTextInstance === undefined ||
      host.unhideTextInstance === undefined
    ) {
      throw new Error("Activity is not supported by this renderer.");
    }

    activityHostConfig = host as ActivityVisibilityHostConfig;
    return activityHostConfig;
  }

  function commitHiddenBoundaryVisibility(
    node: F | null,
    hidden = false,
  ): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if ((cursor.flags & AdoptedFlag) !== 0) continue;
      const subtreeVisibility = (cursor.subtreeFlags & VisibilityFlag) !== 0;

      if ((cursor.flags & VisibilityFlag) === 0 && !subtreeVisibility) {
        continue;
      }

      const boundary = cursor.tag === ActivityTag;
      const boundaryHidden = boundary && activityHidden(cursor.props);

      if (boundary && (cursor.flags & VisibilityFlag) !== 0) {
        const effectiveHidden = hidden || boundaryHidden;
        const state = fiberActivityState(cursor);
        if (state !== null) {
          state.hidden = effectiveHidden;
          if (effectiveHidden) hiddenStates.add(state);
          else hiddenStates.delete(state);
        }
        setSubtreeVisibility(cursor.child, effectiveHidden);
        if (effectiveHidden && cursor.child !== null)
          abortFiberEffects(cursor.child, true);
        if (
          !effectiveHidden &&
          includesSomeLane(cursor.childLanes, OffscreenLane)
        ) {
          // Pending hidden work upgrades to prompt processing on reveal.
          const root = rootOf(cursor);
          markRootPending(root, DefaultLane);
          markRootEntangled(root, DefaultLane | OffscreenLane);
          scheduleOrBatchRoot(root);
        }
      }

      if (subtreeVisibility) {
        commitHiddenBoundaryVisibility(cursor.child, hidden || boundaryHidden);
      }
    }
  }

  function setSubtreeVisibility(node: F | null, hidden: boolean): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      setNodeVisibility(cursor, hidden);
    }
  }

  function setNodeVisibility(cursor: F, hidden: boolean): void {
    // Subtrees hidden by their own boundary keep their visibility.
    if (isHiddenBoundary(cursor)) return;

    if (cursor.tag === HostTag) {
      const activityHost = requireActivityHostConfig();
      if (hidden) activityHost.hideInstance(cursor.stateNode as Instance);
      else {
        activityHost.unhideInstance(cursor.stateNode as Instance, cursor.props);
      }
    } else if (cursor.tag === TextTag) {
      const activityHost = requireActivityHostConfig();
      if (hidden) {
        activityHost.hideTextInstance(cursor.stateNode as TextInstance);
      } else {
        activityHost.unhideTextInstance(
          cursor.stateNode as TextInstance,
          String(cursor.props.nodeValue),
        );
      }
    }

    setSubtreeVisibility(cursor.child, hidden);
  }

  function hideHostFiber(node: F): void {
    const activityHost = requireActivityHostConfig();
    if (node.tag === HostTag) {
      activityHost.hideInstance(node.stateNode as Instance);
    } else {
      activityHost.hideTextInstance(node.stateNode as TextInstance);
    }
  }

  function prepareHiddenBoundaryHooks(node: F | null): void {
    for (let cursor = node; cursor !== null; cursor = cursor.sibling) {
      if ((cursor.flags & AdoptedFlag) !== 0) continue;
      const subtreeVisibility = (cursor.subtreeFlags & VisibilityFlag) !== 0;

      if ((cursor.flags & VisibilityFlag) === 0 && !subtreeVisibility) {
        continue;
      }

      if (
        cursor.tag === ActivityTag &&
        (cursor.flags & VisibilityFlag) !== 0 &&
        cursor.child !== null
      ) {
        if (activityHidden(cursor.props)) {
          // Bailouts can leave descendants outside the commit index. Retire
          // the whole forest before cleanup in this or any sibling boundary.
          walkFiberForest(cursor.child, (owner) => {
            // Internal Suspense primaries park work until retry. Ordinary
            // Activity boundaries must retain their offscreen work.
            if (cursor.type === null) {
              owner.lanes = NoLanes;
              owner.childLanes = NoLanes;
            }
            deactivateFiberHooks(owner);
          });
          continue;
        }
        armDeferredEffects(cursor.child);
      }

      if (subtreeVisibility) prepareHiddenBoundaryHooks(cursor.child);
    }
  }

  // Re-arms effects that were deferred or aborted while hidden so the
  // regular commit phases run them in order during the reveal commit.
  function armDeferredEffects(node: F): void {
    // Revealing an inner boundary does not make it visible when an outer
    // boundary remains hidden. Likewise, do not revive a hidden descendant
    // while reconnecting the visible portion of a revealed subtree.
    if (isInsideHiddenBoundary(node)) return;
    walkFiberForest(node, (owner) => {
      if (isHiddenBoundary(owner)) return false;
      for (let hook = owner.memoizedState; hook !== null; hook = hook.next) {
        if (hook.kind === StableEventHook) {
          const state = hook.memoizedState as StableEventState;
          const instance = state.instance;
          instance.handler = state.next;
          instance.live = true;
          continue;
        }

        if (hook.kind === TransitionHook || hook.kind === ActionStateHook) {
          (
            hook.memoizedState as
              | TransitionState
              | ActionState<unknown, unknown[]>
          ).instance.live = true;
          continue;
        }

        if (!isEffectHook(hook.kind)) continue;

        const effect = hook.memoizedState as Effect;
        if (effect.controller !== null) continue;

        const effects = (owner.effects ??= []);
        if (!effects.includes(effect)) effects.push(effect);
        const root = rootOf(owner);
        root.attempt.record(owner, EffectFlag);
        markSubtreeFlag(owner, EffectFlag);
        markCommitEffectPhase(root, effect.phase);
        // Re-armed owners that did not re-render are not in the commit index
        // yet; the arming pass runs before every effect pass consumes it.
      }
      return true;
    });
  }

  function commitLiveHookInstances(root: R): void {
    for (const owner of root.attempt.commitIndex) {
      if (
        owner.tag === ActivityTag &&
        owner.hiddenState?.currentFirstChild != null
      ) {
        for (let child = owner.child; child !== null; child = child.sibling)
          child.return = owner;
        owner.hiddenState = null;
      }
      for (const { candidate, committed, lanes } of owner.retryQueueReads ??
        []) {
        releaseQueueLanes(candidate.queue, candidate.readThrough, lanes);
        if (committed?.baseQueue != null) {
          // The hidden clone shares its committed hook. Publish retry lanes
          // only now; an abandoned fallback must leave rebase history intact.
          committed.baseQueue = committed.baseQueue.map((update) =>
            includesSomeLane(update.lane, lanes)
              ? { action: update.action, lane: NoLane }
              : update,
          );
        }
      }
      owner.retryQueueReads = undefined;
      for (let hook = owner.memoizedState; hook !== null; hook = hook.next) {
        commitLiveHookInstance(owner, hook);
      }
    }
  }

  function commitLiveHookInstance(owner: F, hook: Hook): void {
    if (isQueuedHook(hook)) {
      if (hook.queue.pending !== null)
        acknowledgeQueue(hook.queue, hook.readThrough);
      // Entanglement survives speculative reads until their prefix commits.
      if (hook.baseQueue === null && hook.queue.pending === null) {
        hook.queue.transitionLanes = NoLanes;
      }
    }

    if (hook.kind === OptimisticHook) {
      const optimistic = hook as OptimisticHookNode;
      const retired = optimistic.retiredScopes;
      if (retired !== null) {
        optimistic.retiredScopes = null;
        const queue = optimistic.queue;
        queue.entries = queue.entries.filter(
          (entry) => !retired.has(entry.scope),
        );
        for (const scope of retired) {
          const listener = queue.listeners.get(scope);
          if (listener !== undefined) {
            scope.signal.removeEventListener("abort", listener);
            queue.listeners.delete(scope);
          }
        }
      }
    }

    if (isStableEventHook(hook)) {
      const instance = hook.memoizedState.instance;
      instance.handler = hook.memoizedState.next;
      instance.live = !hasHiddenBoundaries || !isInsideHiddenBoundary(owner);
    }

    if (hook.kind === ActionStateHook) {
      const state = hook.memoizedState as ActionState<unknown, unknown[]>;
      state.instance.action = state.action;
      state.instance.value = state.value;
    }
    if (hook.kind === TransitionHook || hook.kind === ActionStateHook) {
      (
        hook.memoizedState as TransitionState | ActionState<unknown, unknown[]>
      ).instance.live = !hasHiddenBoundaries || !isInsideHiddenBoundary(owner);
    }
  }

  // Bailed-out (cloned) fibers share their hook state objects with the last
  // rendered generation, so their instances already hold the published
  // values unless Suspense moves them under a hidden primary. Those preserved
  // owners are indexed while cloning so visibility is published too. This walk
  // proves that assumption on every dev commit.
  function assertLiveHookInstanceParity(node: F | null): void {
    visitRenderedFiberHooks(node, (owner, hook) => {
      if (isStableEventHook(hook)) {
        const instance = hook.memoizedState.instance;
        if (
          instance.handler !== hook.memoizedState.next ||
          instance.live !==
            (!hasHiddenBoundaries || !isInsideHiddenBoundary(owner))
        ) {
          throw new Error(
            "Fig internal parity error: a stable-event hook was not " +
              "published by the commit index.",
          );
        }
      }

      if (hook.kind === ActionStateHook) {
        const state = hook.memoizedState as ActionState<unknown, unknown[]>;
        if (
          state.instance.action !== state.action ||
          state.instance.value !== state.value
        ) {
          throw new Error(
            "Fig internal parity error: an action-state hook was not " +
              "published by the commit index.",
          );
        }
      }
    });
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

  function markInconsistentStores(root: R, attempt = root.attempt): boolean {
    let inconsistent = false;
    const lane = getHighestPriorityLane(root.renderLanes);
    for (const [owner, reads] of attempt.reads) {
      if (hasHiddenBoundaries && isInsideHiddenBoundary(owner)) continue;
      let changed =
        reads.data !== undefined &&
        !root.dataStore.areDataDependenciesConsistent(reads.data);
      if (!changed && reads.stores !== undefined) {
        for (const read of reads.stores) {
          try {
            changed = !Object.is(read.getSnapshot(), read.value);
          } catch {
            // Retry in render, where the nearest ErrorBoundary can handle it.
            changed = true;
          }
          if (changed) break;
        }
      }
      if (!changed) continue;
      inconsistent = true;
      // Preserve the render's lanes, but invalidate even props-equal readers
      // on both trees so the retry cannot adopt a stale committed snapshot.
      markLanes(owner, lane);
      scheduleParentPath(owner.return, lane);
      scheduleParentPath(owner.alternate?.return ?? null, lane);
    }
    return inconsistent;
  }

  function commitExternalStores(root: R): void {
    for (const cursor of root.attempt.commitIndex) {
      if ((cursor.flags & ExternalStoreFlag) === 0) continue;
      // Subscriptions under hidden boundaries are deferred until reveal.
      if (hasHiddenBoundaries && isInsideHiddenBoundary(cursor)) continue;
      for (let hook = cursor.memoizedState; hook !== null; hook = hook.next) {
        if (isExternalStoreHook(hook))
          commitExternalStore(root, cursor, hook.memoizedState);
      }
    }
  }

  function assertExternalStoreCommitParity(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      if ((cursor.flags & AdoptedFlag) !== 0) return false;

      if ((cursor.flags & ExternalStoreFlag) !== 0) {
        for (let hook = cursor.memoizedState; hook !== null; hook = hook.next) {
          if (!isExternalStoreHook(hook)) continue;
          const state = hook.memoizedState;
          const instance = state.instance;
          if (
            instance.committedSubscribe !== state.subscribe ||
            instance.getSnapshot !== state.getSnapshot ||
            instance.owner !== cursor ||
            !Object.is(instance.value, state.value)
          ) {
            throw new Error(
              "Fig internal parity error: an external-store hook was not " +
                "committed by the commit index.",
            );
          }
        }
      }

      return (
        !isHiddenBoundary(cursor) &&
        (cursor.subtreeFlags & ExternalStoreFlag) !== 0
      );
    });
  }

  function commitExternalStore(
    root: R,
    owner: F,
    state: ExternalStoreState<unknown, F>,
  ): void {
    const instance = state.instance;

    if (instance.committedSubscribe !== state.subscribe) {
      unsubscribeExternalStore(state);
      instance.committedSubscribe = state.subscribe;
    }

    instance.getSnapshot = state.getSnapshot;
    instance.owner = owner;
    instance.value = state.value;
    root.externalStores.add(instance);
    instance.unsubscribe ??= state.subscribe(() => {
      scheduleExternalStoreIfChanged(
        instance.owner,
        instance,
        requestExternalStoreUpdateLane(),
      );
    });
    scheduleExternalStoreIfChanged(instance.owner, instance, SyncLane);
  }

  function scheduleExternalStoreIfChanged(
    owner: F | null,
    instance: ExternalStoreInstance<unknown, F>,
    lane: Lane,
  ): void {
    if (owner === null) return;

    try {
      if (Object.is(instance.getSnapshot(), instance.value)) return;
    } catch {
      // A snapshot failure belongs to the consuming render's error boundary,
      // not to the store's notification callback or an unrelated commit.
    }
    scheduleFiber(owner, lane);
  }

  function requestExternalStoreUpdateLane(): Lane {
    const lane = requestUpdateLane();
    return lane === DefaultLane ? SyncLane : lane;
  }

  function commitEffects(root: R, node: F | null, phase: EffectPhase): void {
    const mask = 1 << phase;
    if ((root.commitEffectPhases & mask) === 0) return;

    let executed = 0;
    const runEffects = () => {
      for (const owner of root.attempt.commitIndex) {
        const effects = owner.effects;
        if (effects === null) continue;
        // Effects under hidden boundaries stay deferred until reveal.
        if (hasHiddenBoundaries && isInsideHiddenBoundary(owner)) continue;
        for (const effect of effects) {
          if (effect.phase !== phase) continue;
          if (__DEV__) executed += 1;
          runCommitEffect(effect, phase);
        }
      }
    };

    if (phase === BeforePaintEffect) {
      runWithPriority(SyncLane, runEffects);
    } else {
      runEffects();
    }
    root.commitEffectPhases &= ~mask;

    if (__DEV__) {
      let expected = 0;
      visitEffects(node, (effect) => {
        if (effect.phase === phase) expected += 1;
      });
      if (executed !== expected) {
        throw new Error(
          "Fig internal parity error: the commit index executed " +
            `${executed} ${hookKindNames[phase]} effect(s) where the tree ` +
            `walk found ${expected}.`,
        );
      }
    }
  }

  function runCommitEffect(effect: Effect, phase: EffectPhase): void {
    const previousPhase = currentCommitEffectPhase;
    currentCommitEffectPhase = phase;
    try {
      runEffect(effect);
    } finally {
      currentCommitEffectPhase = previousPhase;
    }
  }

  function collectReactiveEffects(root: R, node: F | null): void {
    walkFiberForest(node, (cursor) => {
      for (const effect of cursor.effects ?? []) {
        if (effect.phase === ReactiveEffect)
          root.pendingReactiveEffects.push(effect);
      }

      cursor.effects = null;
      const adopted = (cursor.flags & AdoptedFlag) !== 0;
      const subtreeFlags = cursor.subtreeFlags;
      // The last flag consumer in the commit clears them (static facts
      // excepted), so committed trees stay flag-clean and adopted subtrees
      // never expose stale commit state.
      clearTransientFlags(cursor);
      if (adopted) return false;
      if (isHiddenBoundary(cursor)) {
        if (subtreeFlags !== NoFlags) clearHiddenSubtreeFlags(cursor.child);
        return false;
      }
      return (subtreeFlags & ~StaticFlagsMask) !== NoFlags;
    });
  }

  // Hidden subtrees keep their deferred fiber.effects for reveal, but their
  // flags must still be cleared to keep committed trees flag-clean. Reveal
  // arming depends on those effect arrays surviving every commit while
  // hidden; no walk may null them below a hidden boundary.
  function clearHiddenSubtreeFlags(node: F | null): void {
    walkFiberForest(node, (cursor) => {
      const adopted = (cursor.flags & AdoptedFlag) !== 0;
      const subtreeFlags = cursor.subtreeFlags;
      clearTransientFlags(cursor);
      return !adopted && (subtreeFlags & ~StaticFlagsMask) !== NoFlags;
    });
  }

  function scheduleReactiveEffects(root: R): void {
    if (
      root.pendingReactiveEffects.length === 0 ||
      root.reactiveCallback !== null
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
      const info = root.uncaughtErrorInfo ?? errorInfoFor(root.current, error);
      clearRootAfterUncaughtError(root);
      reportUncaughtError(root, error, info);

      if (root.onUncaughtError === null) {
        setTimeout(() => {
          throw error;
        });
      }
    }
  }

  function flushPendingReactiveEffects(root: R): void {
    root.reactiveCallback?.cancel();
    flushReactiveEffects(root);
  }

  function flushReactiveEffects(root: R): void {
    root.reactiveCallback = null;

    const effects = root.pendingReactiveEffects;
    root.pendingReactiveEffects = [];

    for (const effect of effects) runEffect(effect);
  }

  function visitEffects(
    node: F | null,
    visitor: (effect: Effect) => void,
  ): void {
    walkFiberForest(node, (cursor) => {
      for (const effect of cursor.effects ?? []) visitor(effect);

      return (
        (cursor.flags & AdoptedFlag) === 0 &&
        !isHiddenBoundary(cursor) &&
        (cursor.subtreeFlags & EffectFlag) !== 0
      );
    });
  }

  function visitRenderedFiberHooks(
    node: F | null,
    visitor: (owner: F, hook: Hook) => void,
  ): void {
    walkFiberForest(node, (cursor) => {
      for (let hook = cursor.memoizedState; hook !== null; hook = hook.next) {
        visitor(cursor, hook);
      }

      return (cursor.flags & AdoptedFlag) === 0;
    });
  }

  function isExternalStoreHook(
    hook: Hook,
  ): hook is Hook<ExternalStoreState<unknown, F>> {
    return hook.kind === ExternalStoreHook;
  }

  function runEffect(effect: Effect): void {
    let runStrict = false;
    if (__DEV__) {
      // Marked before create so renders nested inside the effect carry it
      // forward and never re-enter the strict cycle.
      runStrict = !effect.strictRan;
      effect.strictRan = true;
    }
    abortEffect(effect);
    let controller = new AbortController();
    effect.controller = controller;
    // Effects run with the ambient data store set, like render and event
    // dispatch, so readDataStore can capture the owning store inside them.
    const dataStore = rootOf(effect.owner as F).dataStore;
    try {
      dataStore.run(() => effect.create(controller.signal));
      if (__DEV__ && runStrict) {
        // Strict re-run: abort and re-invoke first-time effects so work that
        // ignores its AbortSignal surfaces in development.
        abortEffect(effect);
        controller = new AbortController();
        effect.controller = controller;
        dataStore.run(() => effect.create(controller.signal));
      }
    } catch (error) {
      abortEffect(effect);
      handleEffectError(effect, error);
    }
  }

  function handleEffectError(effect: Effect, error: unknown): void {
    const owner = effect.owner as F;

    const boundary = findErrorBoundary(owner);
    if (boundary !== null) {
      captureCommittedErrorBoundary(boundary, error, owner);
      scheduleFiber(boundary, DefaultLane);
      return;
    }

    rootOf(owner).uncaughtErrorInfo = errorInfoFor(owner, error);
    throw error;
  }

  // retirePending: hide keeps the tree alive, so retired transition/action
  // runs must also release their pending slots (the decrement schedules at
  // the run's lane and downgrades to the offscreen lane like any hidden
  // update); deletions and root unmount skip the scheduling — the fiber is
  // going away, so only the abort matters.
  // Walks the node AND its siblings (a hiding boundary tears down all of
  // its content children). Deletion teardown must NOT use this: deletion
  // entries' sibling pointers reference kept fibers — it walks each deleted
  // subtree itself and calls abortFiberHooks per fiber.
  function abortFiberEffects(node: F, retirePending = false): void {
    walkFiberForest(node, (cursor) => {
      abortFiberHooks(cursor, retirePending);
    });
  }

  // This pass invokes no user code. Controllers stay attached until cleanup
  // so their signals and pending slots are retired exactly once as before.
  function deactivateFiberHooks(owner: F): void {
    for (let hook = owner.memoizedState; hook !== null; hook = hook.next) {
      if (isStableEventHook(hook)) hook.memoizedState.instance.live = false;
      if (hook.kind === TransitionHook || hook.kind === ActionStateHook) {
        (
          hook.memoizedState as
            | TransitionState
            | ActionState<unknown, unknown[]>
        ).instance.live = false;
      }
    }
  }

  function abortFiberHooks(owner: F, retirePending: boolean): void {
    for (let hook = owner.memoizedState; hook !== null; hook = hook.next) {
      if (isEffectHook(hook.kind)) abortEffect(hook.memoizedState as Effect);
      if (isExternalStoreHook(hook))
        unsubscribeExternalStore(hook.memoizedState);
      if (isStableEventHook(hook)) {
        const instance = hook.memoizedState.instance;
        const controller = instance.controller;
        instance.controller = null;
        // Retire before invoking synchronous abort listeners: a listener may
        // re-enter this event during unmount or hide.
        instance.live = false;
        controller?.abort();
      }
      if (hook.kind === OptimisticHook && !retirePending) {
        const queue = (hook as OptimisticHookNode).queue;
        queue.entries.length = 0;
        for (const [scope, listener] of queue.listeners) {
          scope.signal.removeEventListener("abort", listener);
        }
        queue.listeners.clear();
      }
      if (!isQueuedHook(hook)) continue;
      if (hook.kind === TransitionHook) {
        const state = hook.memoizedState as TransitionState;
        state.instance.live = false;
        if (retireRun(state.instance) && retirePending) {
          scheduleHookUpdate(
            owner,
            hook.queue as HookQueue<TransitionState>,
            (previous) => ({
              ...previous,
              pendingCount: Math.max(0, previous.pendingCount - 1),
            }),
            DefaultLane,
          );
        }
      }
      if (hook.kind === ActionStateHook) {
        const state = hook.memoizedState as ActionState<unknown, unknown[]>;
        state.instance.live = false;
        if (retireRun(state.instance) && retirePending) {
          scheduleHookUpdate(
            owner,
            hook.queue as HookQueue<ActionState<unknown, unknown[]>>,
            (previous) => ({
              ...previous,
              pending: Math.max(0, previous.pending - 1),
            }),
            DefaultLane,
          );
        }
      }
    }
  }

  function abortEffect(effect: Effect): void {
    effect.controller?.abort();
    effect.controller = null;
  }

  function unsubscribeExternalStore(
    state: ExternalStoreState<unknown, F>,
  ): void {
    if (state.instance.owner !== null) {
      rootOf(state.instance.owner).externalStores.delete(state.instance);
    }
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
  return { kind, memoizedState: state, next: null };
}

function isQueuedHook(hook: Hook): hook is QueuedHook {
  return (
    hook.kind === StateHook ||
    hook.kind === TransitionHook ||
    hook.kind === ActionStateHook
  );
}

function createQueuedHook<S>(kind: QueuedHookKind, state: S): QueuedHook<S> {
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
      transitionLanes: NoLanes,
    },
    next: null,
  };
}

// Aborts and retires the instance's live run (if any): clearing ownership
// makes any later settlement inert. Returns whether a run was
// retired, so callers release its pending slot exactly once.
function retireRun(instance: RunInstance): boolean {
  const controller = instance.controller;
  const scope = instance.scope;
  if (controller === null) return false;
  instance.controller = null;
  instance.scope = null;
  if (scope !== null) scope.cancelled = true;
  controller.abort();
  return true;
}

function createActionState<S, Args extends unknown[]>(
  action: ActionStateAction<S, Args>,
  value: S,
): ActionState<S, Args> {
  return {
    action,
    error: NoActionStateError,
    instance: {
      action,
      controller: null,
      live: false,
      runner: null,
      scope: null,
      value,
    },
    pending: 0,
    value,
  };
}

function resolveInitialState<S>(initialState: S | (() => S)): S {
  return typeof initialState === "function"
    ? (initialState as () => S)()
    : initialState;
}

function sameType<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
  child: NormalizedChild,
): boolean {
  if (typeof child === "string") {
    return fiber.tag === TextTag;
  }

  if (isPortal(child)) {
    return fiber.tag === PortalTag && fiber.props.target === child.target;
  }

  if (isValidElement(child)) {
    if (__DEV__) {
      return matchesComponentFamily(fiber.type, child.type);
    }

    return fiber.type === child.type;
  }

  return isThenable(child) && fiber.tag === ThenableTag;
}

function propsFor(child: NormalizedChild): Props {
  if (typeof child === "string") {
    return { nodeValue: child };
  }

  if (isPortal(child)) return portalProps(child);
  if (isValidElement(child)) return child.props;
  if (isThenable(child)) return { thenable: child };

  throw invalidChildError(child);
}

function portalProps(child: FigPortal): Props {
  return { children: child.children, target: child.target };
}

function validateChildKey(
  child: NormalizedChild,
  seenKeys: Set<string> | null,
): void {
  if (seenKeys === null) return;

  const key = childExplicitKey(child);
  if (key === null) return;

  if (seenKeys.has(key)) throw duplicateKeyError(key);
  seenKeys.add(key);
}

const childSlots: ChildSlot[] = [];

function slotAt(slots: ChildSlot[], index: number): ChildSlot {
  return slots.length === 0 ? index : slots[index];
}

function sameChildKey<Container, Instance, TextInstance>(
  fiber: Fiber<Container, Instance, TextInstance>,
  child: NormalizedChild,
  slot: ChildSlot,
): boolean {
  const key = childExplicitKey(child);
  return key === null
    ? fiber.key === null && fiber.slot === slot
    : fiber.key !== null && String(fiber.key) === key;
}

function childExplicitKey(child: NormalizedChild): string | null {
  return (isValidElement(child) || isPortal(child)) && child.key !== null
    ? String(child.key)
    : null;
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
    fiber.tag === ContextProviderTag &&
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
