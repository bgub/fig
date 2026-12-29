# Renderer Authoring

Status: stable

`@bgub/fig-reconciler` lets a host connect Fig's component model to its own nodes. A renderer supplies mutation primitives and opts into larger capabilities such as hydration, Activity, and asset hoisting.

## `HostConfig`

The required core is six methods:

- `createInstance`
- `createTextInstance`
- `insertBefore`
- `removeChild`
- `commitUpdate`
- `commitTextUpdate`

Everything else is an optional capability group. Fig validates a group when the application first uses that feature and reports a clear missing-capability error.

Unlike `react-reconciler`, Fig has no mutation/persistence mode flags, host-context stack, `prepareForCommit`, `getPublicInstance`, or microtask hooks. `createInstance(type, props, parent)` receives its parent directly, which is enough for Fig DOM to choose HTML, SVG, or MathML namespaces.

Portal children use the normal mutation methods against their target. For a direct portal child, `insertBefore` receives a fourth argument, `{ root, logicalParent }`. The logical parent is the nearest enclosing host instance or root, skipping intervening portals. Hosts can use it to route events when several portals share a target. A fifth argument is true only for a new tree that `appendInitialChild` built, when it is inserted for the first time. It is false or absent for anything that moves. `attachNewTree` follows that insertion whenever at least one instance in the tree returned true from `finalizeInitialInstance`. It receives the tree and those instances, parents first, so a host that attaches listeners or refs doesn't search the tree for them. The fifth argument is false for a host without `attachNewTree`. Optional portal hooks are lifecycle notifications for hosts that need to prepare and release containers.

## Commit Mutation Scope

Optional `commitMutation(container, mutate)` surrounds one synchronous host mutation phase. The host must call `mutate()` exactly once, synchronously, and propagate errors. It can capture host state before that call and restore it in `finally`. It may return a `HostCommitActivation<Instance>` callback, which runs synchronously after the committed tree and hydration state are published, before external-store subscriptions and `useBeforePaint`. The callback receives `run(instance, callback, assetOwner?)`; invoke host callbacks through this runner so thrown errors retain their owning component stack and normal uncaught commit-error teardown. For callbacks on shared hoisted instances, retain and pass the declaring `AssetResourceOwner`; DOM identity alone cannot identify the owner. Hosts without the hook execute mutations directly.

The scope includes deletions, host updates, placements, hydration changes, and Activity visibility changes. It runs after `useBeforeLayout` and finishes before `useBeforePaint`. A commit coordinator can delay the transaction, but the hook runs only when the coordinator actually invokes its mutation callback. State stays local to that invocation, including on failure. Fig DOM uses this scope to preserve focus and selection across the entire commit; binding callbacks activate afterward, followed by component policy in `useBeforePaint`. Failed mutations never activate their pending callbacks; activation errors stop remaining callbacks and propagate through commit-error teardown.

## Hoisted Assets

`resolveHoistedInstance(type, props, parent)` classifies and creates hoisted host elements. Returning `null` keeps the ordinary in-tree path. Returning an instance makes that placement permanent for the fiber's lifetime and bypasses the hydration cursor.

Later updates may replace the shared instance through `updateHoistedInstance`, but they cannot turn the fiber back into an ordinary element. Fig DOM reports that invalid update in development and ignores it in production.

Each hoisted host and `Assets` fiber receives an owner token that stays stable across updates and moves. Acquire, update, release, and `commitAssetResources(previous, next, owner)` use it to support metadata claims as well as simple reference counts.

`commitHoistedInstance(instance, props, owner)` owns first acquisition and initialization, including text. The generic `finalizeInitialInstance`, `setTextContent`, and child-assembly hooks do not initialize hoisted instances, because a resolved instance may already be shared and live. Acquisition must use its current `props` to select the asset identity: initial Suspense retries retain the fiber but can change the requested asset before its first commit. It may return a different instance; the reconciler adopts it on both fiber generations. A renderer should preserve an existing shared asset's definition when acquiring another owner.

The hoisted update hook owns the complete update, including text. If it returns a different shared instance, the reconciler adopts that instance on both fiber generations and does not apply a second generic text update.

## Hydration Capabilities

General host hydration requires methods for finding hydratable children and siblings, adopting element and text instances, and clearing the container. `commitHydratedInstance(instance, props, type)` is optional. So is `hasOnlyText(instance)`, which returns whether an instance has nothing but one text node. Fig then hydrates its text with `setTextContent` instead of a text fiber.

Suspense hydration adds a complete group for:

- parsing dehydrated boundaries;
- finding enclosing boundaries;
- installing retries;
- committing hydration;
- finishing and resuming root hydration (`completeRootHydration`, and optional `resumeRootHydration` when revealing a dehydrated Activity exposes new dehydrated Suspense boundaries);
- removing dehydrated boundaries; and
- moving dehydrated boundaries (optional `insertDehydratedSuspenseBoundary`, which moves everything from the boundary's start through its end). Without it, a boundary that has not hydrated keeps its old place when its siblings are reordered.

A host may also say that a mismatch must recover at the root. Fig DOM uses this when a boundary contains the document element.

Activity adds boundary parsing, first-child lookup, hydrated commit, and instance/text hide and unhide hooks. Marker parsing stays in the renderer package that owns the markup.

The exported `HostHydrationConfig`, `HostSuspenseHydrationConfig`, and `HostActivityConfig` types describe the complete groups while keeping each member optional on the base `HostConfig`.

## Root API

`createRenderer(hostConfig)` returns:

```ts
{
  createRoot,
  hydrateRoot,
  hydrateTarget,
  flushSync,
  batchedUpdates,
  installCommitCoordinator,
  scheduleRefresh,
}
```

A `FigRoot` exposes `{ data, render, unmount }`. Fibers and lanes are never exposed structurally through the root API. Event priority uses the public string union, and `hydrateTarget` accepts one of those priorities.

`batchedUpdates` exists for renderer event dispatch and is not an application API. Application batching is automatic.

Creating two roots on one container throws. `unmount` runs synchronously so fiber cleanup completes while the data store is still alive, then releases the container for reuse.

Root options include `onUncaughtError`, `onRecoverableError`, `identifierPrefix`, `initialData`, and the development-only `devtools` option.

A renderer with persistent host singletons supplies the complete `HostSingletonConfig` capability: resolve returns the existing instance, acquire initializes it without insertion, and release clears managed state without removing the instance. Fig DOM uses this for a `Document`'s `html`, `head`, and `body`, which lets hydration recovery clear their contents sparingly while stylesheets remain connected.

## Commit Coordination

`installCommitCoordinator()` permanently installs one renderer-local coordinator, including for roots that already exist. Installing the same coordinator object twice is idempotent; installing a different coordinator throws because commit ownership is exclusive. The coordinator carries the renderer's `Container` and `Instance` types, so TypeScript rejects a host adapter created for a different renderer. A coordinator that owns View Transition commits declares `viewTransitions: true`, allowing renderer-neutral diagnostics to distinguish it from unrelated coordinators. `@bgub/fig-reconciler/commit-coordinator` exports the contract.

Returning `false` from a commit coordinator promises it performed no mutation, so the ordinary commit path may continue. `"committed"` means the transaction and capture restoration completed synchronously. To defer either mutation or restoration, return `{ interrupt() }`. The root retains that candidate until the coordinator calls `captureFinished()` after running the transaction and restoring temporary host state.

Explicitly forced completion, including `flushSync`, `unmount`, and synchronous event-target hydration, interrupts a pending capture. Automatically scheduled work, including synchronous-lane discrete updates, external-store notifications, and before-paint repairs, waits until `captureFinished()`; synchronous render priority alone does not authorize interruption. Automatic post-commit flushing also leaves other roots' captures intact. Its `interrupt()` operation must synchronously stop animation, run the pending transaction through `runMutation()` (which can reject stale snapshots), restore temporary host state, and call `captureFinished()`. If mutation already ran, only release capture; never run mutation twice. The reconciler finishes this operation before rendering urgent work, and that immediate replacement commit bypasses coordination. Commit-phase updates cannot reenter the interruption before restoration completes. Later host callbacks must be inert with respect to released capture state and newer commits. A coordinator that fails to release capture synchronously on interruption violates the contract and throws.

`@bgub/fig-reconciler/view-transitions` exports `createViewTransitionCommitCoordinator(host)`. This optional entry owns transition planning and converts a renderer's apply, restore, measurement, suspension, surface-resolution, and native-commit operations into a coordinator. The suspension and commit adapters receive the commit's transition types and interruption policy. The optional `createSurface(instance, name, snapshots, signal)` adapter receives the same lifetime signal as the boundary callback; DOM surfaces use it to cancel owned animations and reject expired handles. The commit adapter also receives separate readiness and finished callbacks: readiness restores temporary host state and publishes lifecycle events, while finished aborts their signals. A renderer installs the returned coordinator on its existing renderer instance; its ordinary entry must not import this module when View Transitions are optional.

When the View Transition mutation result includes `cancelTransition: true`, the candidate was stale or failed, or it committed but nothing moved, and the host must cancel the whole capture. Restore temporary state, report readiness with `false`, finish, and release the animation lock. Releasing the lock must wake already-parked commits as well as permit new arrivals. Do not wait for the abandoned animation's readiness or completion; retries must be able to commit without an urgent update. Native cancellation is best-effort, and later callbacks must remain inert. This differs from `canceledNames` and `cancelRootSnapshot`, which suppress snapshots while a successful animation may continue.

## Scheduler

The scheduler is internal. It runs work across macrotasks with five priority levels and starvation timeouts. Lane expiration handles aging at the update level; the scheduler's yield budget slices individual tasks. Reading the clock takes about as long as creating an element, so the render loop only does that after each component and each eighth fiber. A requested paint stops it right away.

It prefers `setImmediate`, then a lazily created browser `MessageChannel`, then `setTimeout`. Commit calls `requestPaint()` so the scheduler yields after visible mutations. A task may return a continuation callback to resume later.

Ordinary transition lanes are selected independently, including expired and pinged work. Pending updates sharing a hook state queue entangle their lanes, and selection expands those dependencies transitively. Queue dependencies survive abandoned or parked renders and are cleared when committed work drains the queue; completed edges are removed before lane reuse. Retry lanes retain their grouped selection. The [Hooks concept](./hooks.md#transitions) owns the observable transition contract.

No scheduler package or `unstable_` API is published.

## Development And Testing Subpaths

`@bgub/fig-reconciler/devtools` emits commit snapshots. `@bgub/fig-reconciler/refresh` swaps Fast Refresh component families while preserving state, or remounts when a hook signature changes.

`@bgub/fig-reconciler/test-utils` exports `act`. It shares the same scheduler instance as the renderer, so tests flush work scheduled through either entry.
