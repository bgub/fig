## @bgub/fig-reconciler@2.4.1

### Faster effect updates

- Aborting the signal of an effect, event, transition, action, or `bind` callback no longer records a new stack trace. In Chrome, running 1,000 effects again takes about 40% less time.

### Faster hydration

- Hydration reads each server element fewer times, and handles an element whose children are only text the same way as one that mounts on the client. Hydration takes about 7% less time, and later updates to a hydrated page about 20% less.
- Custom renderers receive the element's `type` as the third argument to `commitHydratedInstance`, and can add `hasOnlyText(instance)` to hydrate text without a text fiber.
- Show the text of a `body` whose only child is text when it mounts on the client.

### Faster first renders

- Open large pages about 15 to 20% faster. New elements without events or binds are no longer visited a second time, and Fig looks at the clock and the document less often while it creates elements.

### Faster mounting, updates, events, and removals

- Keep event-only `mix={on(...)}` descriptors lazy instead of resolving them into a new props object for every element, and store each element's listeners in an exact-sized array.
- Pass host element types from the reconciler to `finalizeInitialInstance` and `commitUpdate` instead of reading `localName` and `namespaceURI` from the DOM, and cache lower-cased tag/attribute names (bounded to 512 entries).
- Apply initial props directly instead of diffing against empty props, look up each prop once during updates, and check for a `key` prop faster in `createElement`.
- Collect newly mounted hosts that need attachment during commit (`finalizeInitialInstance` returning `true` + optional `attachNewTree` hook on `HostConfig`) and walk only element children when attaching or detaching live subtrees.

### Fix protocol edge cases in data store, view transitions, and router blockers

- `@bgub/fig-reconciler`: preserve pre-install `hydrate`, `hydrateMissing`, `awaitTransferForms`, `releaseTransferForms`, `invalidateDataKey`, and `invalidateDataPrefix` ordering in `createRootDataStore` instead of dropping pre-install invalidations.
- `@bgub/fig-dom`: re-check the document view-transition lock inside `commitViewTransition`'s `run()` so multiple commits chained behind the same active transition serialize instead of running concurrently.
- `@bgub/fig`: stop a watch after `watch.fail()` rejects a value-less entry (including push-only watches held by a render read or subscriber) instead of leaving the watch controller live.
- `@bgub/fig`: keep preload retention timers armed across speculative `readData` until commit and evict orphaned pending loads when speculative retainers are released after expiry.
- `@bgub/fig-tanstack-router`: skip navigation blockers that were unregistered while an earlier async blocker was awaiting.

### Less memory for new elements

- Open large pages about 5 to 10% faster, with about 12% less memory to clean up afterwards. Elements with event handlers gain the most.

### Content that appears in many empty components

- Fix an update that got much slower the more neighboring components went from rendering nothing to rendering an element. With 8,000 of them, it takes 7 ms instead of 168.

### Release removed trees

- Code that still holds a state setter of a removed component no longer keeps the whole removed tree, its DOM and its data in memory. Neither does a promise that a removed `Suspense` still waits for.

## @bgub/fig-reconciler@2.4.0

### Suspended updates with a deferred value

- Fix rendering forever when an urgent and a normal update both suspended without a `Suspense` boundary and a component used `useDeferredValue`.

### Empty Suspense boundaries

- Fix the hydration mismatch when a `Suspense` boundary rendered nothing on the server.

### Hidden Activity next to suspended content

- Fix a hidden `Activity` that behaved as if it were visible after its `Suspense` boundary waited on first load. Its components subscribed to external stores, and their stable events received a live signal.
- Fix the development crash that emptied the page the next time such an `Activity` rendered.
- Fix an element that lost its children when it was first shown, if an earlier attempt that suspended had rendered it with `unsafeHTML`.
- Fix urgent updates that arrived late in an `Activity` that became visible while another one around it was still hidden.

### Keep content that replaces hydrated text

- Fix elements that were hydrated with only text and lost their content on a later update, after that text was replaced with elements or removed.

### Suspense fallbacks stay mounted while waiting

- Fix a `Suspense` that rebuilt its fallback whenever its first content suspended again, such as when the first of two slow components was ready or the parent re-rendered. Spinners restarted, and inputs in the fallback lost their text and focus.

### Reordering content that has not hydrated

- Fix a new item landing after a `Suspense` boundary that was still waiting to hydrate, when it was inserted before it.
- Fix a `Suspense` boundary that kept its old place when it was moved while waiting to hydrate.
- Fix server-rendered content of a hidden `Activity` that got lost, repeated or left in its `<template>` when the `Activity` was shown and moved in the same update.
- Custom renderers that hydrate `Suspense` can add `insertDehydratedSuspenseBoundary` to support these moves.

### ViewTransition inside a moved element

- Fix a `ViewTransition` that played its enter animation instead of moving, when an element around it was reordered and the content between them did not change.

### Hidden Activity inside a visible one

- Fix the hydration mismatch when a hidden `Activity` came first inside a visible one, or right after a visible one that rendered nothing. The visible `Activity` took the hidden one's server HTML.

### Nested Suspense in content that was never shown

- Fix a development crash that emptied the page when a nested `Suspense` suspended in the update that first revealed its outer boundary.
- Fix a transition that kept the outer fallback on screen in that case. The content now appears, with the nested boundary's fallback.

### Ids in styled server payloads

- Fix `useId` returning different ids on the server and in the browser when a payload part or a client component declares a stylesheet or another delivery asset.
- Keep content mounted when a payload refresh adds or drops a stylesheet.
- Keep the state of a client component with assets when its payload refreshes and `resolveClientReference` is a plain function that returns the component directly.
- `decodePayloadStream` now always resolves to an element that holds the payload's assets, with the rendered content as its children. Render the result instead of reading its `type` or `props`.
- The same applies to a promise in a prop that resolves to an element. Other promised data keeps its shape. Before, server rendering replaced it with an assets element if an element inside it was styled.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding has changed. Fig DOM now expects `codec=json3` and rejects responses labeled `codec=json2` before decoding.

### Permanent fibers and partial children

- Keep one permanent fiber per mounted node and use temporary fibers only for the nodes a render visits, instead of keeping two fiber trees.
- Leave out children without work when a parent bails out or re-renders the same list.
- Fix view transitions that captured an untouched boundary under the name, class, and surfaces of an older render.

### Portals during hydration

- Fix portals that render while the page hydrates. Their content tried to match the page's server HTML, so Fig threw that HTML away and rendered on the client. A hidden `Activity` in a portal could also take the server HTML of one in the page.
- Fix a blank page or leftover server HTML when a component in a hidden `Activity` threw or suspended as the `Activity` was first revealed, and a boundary inside it caught that.
- Fix leftover server HTML when a component threw or suspended during hydration after its boundary's content had matched part of the page.

### Resumable renders

- When a render is interrupted, suspends, or read a value that changed, keep the components that already finished and only run the others again.
- Fix hot refresh bringing back the old version of a new component whose render or view transition was not finished.

### Hydration that waits

- Fix the server HTML disappearing while the root waited to hydrate, or to recover from a mismatch, and other work arrived: a streamed `Suspense` boundary completed, an `Activity` that the server hid was visible on the client, a component called its state setter early, or `root.render` received another element.
- Fix rendering forever when such an `Activity` hydrated while an update without a `Suspense` boundary was suspended.

### Items slide away from an inserted item

- `ViewTransition` items now slide to their new place when a sibling is inserted next to them, as they already did for removals and reorders. Before, they jumped.
- Fix the whole page fading, and the next transition waiting for it, when a sibling was removed and no `ViewTransition` moved.
- Start transitions in long lists much sooner. Items that move from more than a screen away no longer slide; if they land in view, they fade in there.

### ViewTransition next to suspended content

- Fix a crash that emptied the page when a `ViewTransition` came after a component or promise that suspended in the same `Suspense` boundary.
- A `ViewTransition` that was waiting with the rest of its boundary now enters when the content is revealed. It was treated as an update, or as an exit if the same render removed it.
- A `ViewTransition` in an `Activity` that became hidden before the content was revealed no longer animates, or takes the name of one that leaves.

## @bgub/fig-reconciler@2.3.2

### Bound runaway synchronous work in `act()`

`act()` now rejects with a diagnostic when synchronous work repeatedly refills its queue and prevents it from settling.

### Keep Activity reveals consistent with surrounding content

A synchronous reveal now waits to show hidden updates from a later batch until the surrounding content updates with them.

### Prevent infinite updates from uncached external store snapshots

Fig now throws during development rendering when consecutive `getSnapshot` calls disagree. In all builds, repeated store changes between render and subscription or mutation hit the maximum update depth instead of hanging the tab.

### Bug Fixes

- Buffer hook updates dispatched while a concurrent render is yielded in an interleaved queue until the render finishes or resets, preventing torn commits when a same-lane batch arrives between time slices.

### Restore controlled inputs after ignored edits

Text inputs, textareas, checkboxes, radio groups, and selects now return to their committed values when an event handler leaves state unchanged. Accepted text edits keep the caret in place.

### Retry suspended initial values in useDeferredValue

When a mount suspends without a Suspense boundary, Fig can now show the initial value as soon as its data resolves while the final value is still loading. This also prevents `act()` from looping on the suspended mount.

### Run effect aborts children-first and before setups

Effect phases (`useBeforeLayout`, `useBeforePaint`, and `useReactive`) now execute children-first and run every abort in a phase before any setup begins, matching React so sibling resource handoffs cannot be clobbered. Subtree deletions, root unmounts, and Activity/Suspense hides also abort children before their parents.

### Skip exits for hidden ViewTransition boundaries

When an Activity reveals and replaces a keyed ViewTransition in the same commit, only the new boundary enters. The previously hidden boundary no longer fires an exit callback.

### Hide server content while Suspense hydrates

Hiding an Activity now immediately hides server-rendered Suspense content inside it. Siblings outside the boundary stay visible and keep their DOM nodes.

### Revert suspended optimistic updates when the action settles

Suspense restores the committed value without waiting for the discarded optimistic value's data to load.

### Simplify data store internals and reduce bundle size

- Unify data store entry settlement, failure, retention timers, and parked transfer-form resumption while eliminating boxed state wrappers, eager error `WeakSet`s, and redundant key-encoding allocations.
- Pass lanes directly into `publish()` instead of retaining `entry.lane`, preventing stale transition lanes from leaking into later watch failures.
- Share `withDataStore` and move controller attachment helpers into `data.ts` to keep renderer store stubs decoupled from `data-store.ts`.

### Reduce DOM renderer code

Event listeners, metadata claims, and hydration bookkeeping use less code, which shrinks client bundles.

If outside code removes a Fig-owned `<title>` or `<meta>` from the document head, the next update to one of its claims inserts it again.

Custom renderers no longer need `isTargetWithinSuspenseBoundary`; it has been removed from `HostConfig`. Use `getEnclosingSuspenseBoundaryStart` to support event-driven hydration.

### Smaller reconciler

- Simplify how the reconciler tracks updates that arrive during a yielded render, reducing bundle size.
- Fix a component inside a Suspense boundary briefly showing older state than the rest of the page, when an interrupted render had been about to show that boundary's fallback.
- Check that a custom renderer implements the host methods a feature needs only in development, and name the missing method in the error. Production builds no longer run these checks.

### Speed up View Transition commits

Commits that animate many `ViewTransition` boundaries are several times faster, because every surface is measured before any transition name is written. The planner also uses less code.

An element keeps its own `view-transition-name` and `view-transition-class` when a commit changes them and stops animating that element. Previously the old values were restored.

### Preserve inline CSS and JavaScript during server rendering

Keep operators such as `>` and `&&` intact in HTML script and style text, protect against premature closing tags, and recognize the escaped source during hydration.

### Keep Suspense updates together

- Prevent a Suspense boundary from revealing part of a discarded batch while a sibling is still suspended.

### Track pending hook updates when a Suspense primary hides

Pending hook updates queued while a Suspense primary was visible are now tracked when the boundary switches to its fallback, so they are released once their batch commits on the visible tree instead of causing torn frames or dropped updates on reveal.

### Retry Suspense fallbacks when pending pre-fallback batches resolve

When a Suspense boundary falls back while its primary still holds pending updates from another batch (such as an Idle or Transition batch queued while visible or inside a hidden Activity), those lanes are now retained on the Suspense boundary so it retries and reveals atomically once that batch resolves.

### Fix out-of-sync state after a Suspense boundary falls back

- Components inside a Suspense boundary no longer reveal one update behind the rest of the page. This happened when the boundary suspended before rendering them and another update of the same priority arrived during that render.

## @bgub/fig-reconciler@2.3.1

### Fix lifecycle and cancellation edge cases found by formal verification

- Release pending payload asset gates when `decodePayloadStream` aborts after stream EOF, and detach the abort listener once all pending gates settle.
- Retire `watchController` when a value-less data resource's `watch` callback throws synchronously so push-only resources restart cleanly after invalidation without looping when a value is visible, and clear stale `parkedLoad` callbacks whenever an entry's pending load is replaced or settled.
- Continue draining remaining queued tasks in the reconciler scheduler if a task callback throws.
- Preserve outer navigation attempt state across reentrant `runNavigationAttempt` calls in the TanStack Router navigation broker.

### Harden Fast Refresh lifecycle, boundary validation, and cross-file custom hooks

- **Reconciler (`@bgub/fig-reconciler`):** Track all dev roots via `WeakRef` so lazy/code-split roots created before `virtual:fig-refresh` loads still refresh without retaining un-unmounted test roots; replace transient global `staleFamilies` tracking with persistent per-family epochs to avoid post-commit double-remount loops and delayed Suspense/Activity hook mismatches; recover tripped `ErrorBoundary` instances and crashed roots on the next refresh; invalidate `useMemo`, `useCallback`, and effect hooks once on in-place refreshes; and keep suspended `Suspense` fallbacks intact when hidden primaries refresh.
- **Refresh runtime (`@bgub/fig-refresh`):** Export `isRefreshBoundary` for validating updated module namespaces and add optional runtime `getCustomHooks` signature resolution on `setSignature` so components calling imported library or cross-file custom hooks preserve state across compatible edits.
- **Vite plugin (`@bgub/fig-vite`):** Require exported components before self-accepting (preventing zero-export entry points from re-running `createRoot`), validate updated exports in `import.meta.hot.accept` and call `import.meta.hot.invalidate` on incompatible export changes, emit signatures for custom-hook modules and `getCustomHooks` for module-scoped external hooks, scope signature binding keys to stateful hooks, preserve query strings in family IDs, normalize `/@fs/` imports across platforms, support anonymous default-exported components and ES decorators, and pre-filter non-component/non-hook modules before invoking Babel.

## @bgub/fig-reconciler@2.3.0

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Fix shared portal targets and headless widget updates

- Nested portals can share a target such as `document.body`. Events follow each child's logical ancestors once in each phase.
- Menubar triggers can read the bar and menu from separate context providers without causing a render loop.
- Controlled Number Field edits snap and clamp before blur validation even when input and blur occur in the same task.

### Reduce reconciler bundle size and commit overhead

Reuse render bookkeeping across commits, skip coordination work on ordinary
renders, and prune deletion walks for host subtrees without portals or asset
resources.

### Optimize reconciler and element creation runtime performance

- Replace linked-list hook storage in `@bgub/fig-reconciler` with copy-on-write hook arrays, track dirty hooks and Suspense retries in a single queue journal on `RenderAttempt`, and gate live-hook commit/teardown walks with `LiveHookStaticFlag`.
- Add zero-allocation empty and single-child reconciliation paths, avoid redundant `reconcileCurrentChildren` calls on text-content host leaves, reuse unchanged `TextTag` props, and prune `lazilyPropagateParentContextChanges` when `contextMask === 0`.
- Thread `root` through commit mutation walks, gate portal scans with `PortalStaticFlag`, fold transient flag clearing into preassembled host subtree commitment, move `dataDependenciesDirty` into `DataDependencyFlag`, and skip unused data-dependency bookkeeping when a renderer has no data reads.
- Optimize `createElement`, `jsx`, brand checks, and `collectArrayChildren` in `@bgub/fig` to avoid rest-array allocations, repeated brand checks, and redundant `mix` lookups.

### Simplify reconciler, data-store, and hydration internals

- Simplify Suspense capture, commit-phase flag gating, hydration scope ownership, lane selection, and root-scoped hidden-boundary tracking in `@bgub/fig-reconciler`, and thread the active root directly through render and hook paths for O(1) root lookup on deep trees.
- Preserve already-hydrated root DOM when recovering from an Activity hydration mismatch, reactivate selective hydration listeners before bindings run on Activity reveal, and track and merge colliding suspended data holds per lane without leaking across parked transition commits.
- Centralize data-resource settlement transitions and single-pass subscription diffs in `@bgub/fig`, allow data-store handle methods to be destructured safely, harden reentrant `equals` and aborted dependent-lookup edge cases, and unify transition settlement observation.
- Support selective hydration listener reactivation in `@bgub/fig-dom`.

### Add `useOptimistic`

- Use `useOptimistic(value)` to show a temporary value during a transition or action. Its setter accepts a value or an updater, just like `useState`.
- Fig replays optimistic updates over new values, keeps them visible during preserved Suspense retries, and removes them when the owning transition commits or is cancelled.
- HTML rendering returns the supplied value. Payload rendering rejects the hook in development. DevTools reports the displayed value and Fig Refresh recognizes the hook.

## @bgub/fig-reconciler@2.2.3

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-reconciler@2.2.2

### Keep sibling state when a conditional child appears

An unkeyed child now keeps its identity when an earlier sibling switches
between rendering nothing and rendering something. `{open && <Panel />}<Counter />`
no longer remounts `Counter`, and an unkeyed sibling after a growing array
keeps its state. This matches React.

### Preserve async context across Suspense retries

Keep HTML and Payload retries in their originating request context when custom
thenables settle inside a different request. Client root pings and committed
boundary retries also preserve the context where their listeners were attached,
so scheduling retains the originating interaction attribution.

Retry notifications now pass through a native promise reaction, including for
synchronously notifying thenables. Fulfillment and rejection each wake a listener
at most once without adopting the settlement value.

## @bgub/fig-reconciler@2.2.0

### Add transfer rules for data resources

Add the `transfer` data-resource option. `transfer: false` keeps a resource's entries (a database client, a connection) out of `getData()`, `takeData()`, `snapshot()`, streamed Suspense data, and Payload data rows. `transfer(value)` requires a loader and sends a serializable form instead, taken when the snapshot or row is written (or just before disposal retires the value); the receiving store hands that form to the resource's next load as `context.transferred` rather than rendering it. In dev, a render read whose load returns a promise for a transferred value throws, since that read would suspend hydration for state that already arrived. Streamed Suspense data and Payload data rows now also carry the entries a read's load ensured through `data` that declare a `transfer` function, ahead of the read, so a derived value arrives with its sources.

Add `requireCapability(condition, reason?)` and `MissingCapabilityError`. A load that needs a capability (such as IndexedDB) asserts its availability with this function; a true condition narrows in TypeScript and continues, while a false condition throws `MissingCapabilityError`; during server rendering a read of that entry leaves the nearest Suspense fallback for the browser (via `readBrowser`) without reporting `onError`, and `data.ensureData` rejects with the error. A requirement thrown before any asynchronous work settles synchronously so the shell decides it.

### Stream transfer dependencies after the reveal

Streamed Suspense data now sends a read's `transfer` dependencies after the boundary's reveal instead of ahead of it, so their size no longer delays the reveal. A marker for each key goes ahead of the reveal. The browser holds a load of a marked key until the key's form arrives, and the form seeds that load as `transferred`. If the document finishes loading without the form, the load runs without one. A seeded TanStack DB collection therefore still imports its rows and sync metadata before its sync starts. Shell reads, `getData()`, and Payload data rows are unchanged.

A direct reader in another boundary can receive a queued dependency form without waiting for the original boundary to finish. Queued forms also remain available to `takeData()`, and each form is delivered only once.

## @bgub/fig-reconciler@2.1.0

### Add intentional browser-only rendering

Components can call `readBrowser(reason?)` to leave their nearest server-rendered
Suspense boundary in its fallback state and render normally during hydration.
Server renderers can observe these intentional fallbacks through
`onBrowserBailout` without treating them as server or recoverable errors.

### Initialize hoisted assets at commit

Keep shared hoisted assets unchanged during suspended renders. Acquire from the latest retry props at commit, preserving existing delivery-asset definitions and deduplicating assets inserted while rendering was suspended.

Hoisted host acquisition now owns initial props and text; generic host initialization no longer writes to potentially shared instances.

Keep declared client binds and event listeners when adopting an existing server or payload asset, without rewriting its live attributes or attaching callbacks from suspended work.

Index existing head assets to avoid repeated full scans when acquiring distinct assets, while preserving discovery of same-turn external DOM changes.

### Require explicit data store handles

Remove the ambient `preloadData`, `ensureData`, `refreshData`, `invalidateData`, `invalidateDataKey`, `invalidateDataPrefix`, and `invalidateDataError` exports. Capture `const data = readDataStore()` during render or another synchronous Fig callback, then call the corresponding methods on `data` before or after awaits. Outside Fig, use `root.data`, route `context.data`, or a pre-created store. `readData()` remains the render-only read API.

Remove preloading from the internal render-dispatcher protocol. Store methods preserve existing loading, retention, invalidation, and refresh behavior. After an await, use a transition's `update` callback when transition priority is required.

### Retain data reads through speculative renders

Hold data entries for every render read, not only reads of pending loads.
Committing a render swaps the hold for a subscription; discarding one releases
it and re-arms inactive cleanup, and a suspended subtree's Suspense boundary
holds every key its content read until it reveals. Abandoned renders no longer
leave entries cached indefinitely, and parked or suspended renders keep their
values, including hydrate-only ones, without reloading.

### Retain push-only data during suspended transitions

Retain pending data reads while a suspended transition preserves its previous screen. Push-only watches now survive the discarded render attempt and can publish the value that resumes the transition, instead of repeatedly evicting and retrying. Release those holds on completion or boundary removal without cancelling other readers or callers.

### Remove redundant data store partitions

Remove `partition` from `createDataStore` and `dataPartition` from client and server renderer options. Each store already owns an isolated cache, so the fixed key prefix provided no additional isolation. Remove these options from callers; include tenant identity in resource keys when one store holds data for multiple tenants. SSR hydration entries remain unchanged.

### Retire hook ownership before teardown

Retire stable events, transition starters, and action runners across deleted or hidden subtrees before invoking teardown callbacks. Cleanup from another hook or sibling can no longer start authoritative work in a retiring owner. Preserve kept siblings and restore hidden owners when their Activity reveals.

### Retire saved transition updates before cleanup

Disable saved transition update handles as soon as their owner retires, before sibling cleanup can invoke them during Activity hiding, deletion, root unmount, or uncaught-error teardown. Preserve update authority in kept siblings and allow new transitions after reveal.

### Retry rebased Suspense updates with current state

Include attempted rebase history when a committed Suspense fallback releases updates for retry. Resolving the promise or urgently revealing the primary now commits the intended state directly, without running effects with stale state first. Preserve skipped priorities and leave abandoned fallback attempts inert.

Initialize retry bookkeeping with each fiber so fresh and reused fibers keep a consistent object layout, avoiding a slowdown in repeated Suspense and error recovery.

### Preserve push-only data reads during root suspension

Preserve pending data reads when suspension reaches the root without a Suspense boundary. Push-only resources can now start their watches and finish initial renders or transitions instead of entering an eviction/retry loop. Use the same lane-scoped handoff as preserved Suspense boundaries and release holds on completion or teardown.

### Stream Suspense boundary data ahead of each reveal

Server stream renders now send the data each Suspense boundary read in a `d`
operation right before that boundary's reveal, and `hydrateRoot` applies it to
the root's store. Late boundaries hydrate from server data instead of
reloading in the browser. Streamed rows fill only entries the client has no
value for. Disable with `streamData: false` or exclude entries with
`streamData: { filter }`.

`takeData()` on stream results returns the settled entries that have not been
streamed, so documents can place the shell's snapshot before the client
bootstrap without duplicating later rows.

The TanStack Start transport no longer waits for every boundary before the
router bootstrap. It uses the renderer's streamed rows, streams initial
Payload responses ahead of the boundaries that render them, and lets Router's
deferred data interleave with streamed boundaries.

### Refresh retained primary content on Suspense retries

Re-render retained primary content on initial Suspense retries so completed siblings reveal fresh data and install their data and external-store subscriptions.

Rebuild uncommitted host output on retries and only release acquired host ownership, preventing stale props and deletion errors when fresh data changes the primary tree before its first reveal.

### Add watched data resources and dependent data handles

Add watched data resources. A resource's optional `watch(...args, context)` pushes values into its entry while a committed reader exists, through `publish`, `fail`, `refresh` (which now resolves with its `DataRefreshResult`), and `invalidate`. A resource with `watch` and no `load` is push-only: its first read suspends until the first publish, and the render or Suspense fallback waiting on it holds the watch open with no time limit. Watches never run on the server and start only after the hydration commit, so hydration always renders the hydrated value.

Load and watch contexts now include `data`, the store running them. `data.ensureData` keeps the ensured entry cached (and a push-only dependency's watch running) while the dependent load's value or watch is live, and a retired dependent's pending wait rejects with its signal's reason. Code that calls a resource's `load` directly, such as an HTTP endpoint or a test, must now pass `data`, for example a `createDataStore()` it disposes afterwards.

Add the `equals` resource option, defaulting to `Object.is`: a load, refresh, or publish equal to the visible value keeps that value, its identity, and its generation, re-renders nothing, and still clears staleness and refresh errors. Previously an identical value re-rendered every reader. Add the per-resource `inactiveRetentionMs` option, overriding the store's inactive retention for that resource's entries.

In the reconciler, a capturing Suspense boundary now takes over the data reads its suspended content was waiting on and subscribes to them with its fallback, and render attempts release discarded read sets to the store. Unmounting a waiting fallback therefore also stops an abandoned value-less load. Client root hosts set `watchSources`; server stores never start watches.

Dependency reads from retired loads or watches reject before creating cache entries.

## @bgub/fig-reconciler@2.0.0

### Allocate update queues only for queued hooks

Keep update history and rebase state on root, state, transition, and action hooks. Memo, effect, ID, deferred-value, external-store, and stable-event hooks no longer allocate unused queue objects. Hook order, strict rendering, and Suspense retry behavior are unchanged.

### Catch data changes before subscription commit

Recheck rendered data values after installing subscriptions so updates from deletion cleanup or reentrant subscription callbacks cannot leave a newly mounted reader permanently stale. Schedule missed visible updates synchronously after commit or deferred capture release, while preserving offscreen priority for hidden readers.

### Use one child identity map

Simplify child matching with one map for explicit keys and positional children, preserving key equivalence and cleanup order.

### Keep binding errors and hydration requests attached to the right commit

Attribute deferred binding errors to the declaring asset owner when multiple components share a hoisted element. Preserve ownership through metadata winner changes as well as asset acquisition and updates.

Queue event-triggered hydration until an active commit finishes instead of re-entering its render attempt. Bind and layout callbacks can focus or click a dehydrated boundary without corrupting the commit; queued replayable events still dispatch once after hydration.

### Prevent torn external snapshots and partial Suspense updates

Validate external-store snapshots before concurrent commits, including yielded work completed by flushSync and parked commits. Retry inconsistent snapshots before publishing host mutations, and route subscription snapshot errors through render error boundaries.

Preserve skipped transition lanes across Suspense retries and urgent reveals so related updates cannot commit partially or become stranded.

### Summarize context dependencies with a bitmask

Replace descendant context arrays with conservative bitmasks to reduce bookkeeping during rendering. Exact consumer checks and nested-provider scoping remain unchanged, including when more than 32 contexts share a renderer.

### Preserve async run ownership through abort callbacks and Activity hiding

Publish transition and action run ownership before invoking predecessor abort listeners, so reentrant starts retain their results and pending slots retire correctly. Saved starters and action runners called while hidden or unmounted now receive aborted signals without acquiring update authority or pending slots; revealing their owner restores normal behavior.

### Preserve stable-event lifetime under reentrant cleanup

Publish each stable-event invocation before aborting its predecessor, and publish retirement before running unmount abort listeners. Reentrant calls now receive the correct signal and remain tracked for cleanup. Revealing an Activity no longer revives stable events or effects inside descendants that are still hidden.

### Keep deferred commits and subscription cleanup consistent

Revalidate store snapshots immediately before deferred host mutations. Abandon stale transactions without capturing or dispatching view-transition callbacks, then retry after releasing the prepared capture. Publish live hook callbacks and run before-layout effects only when the transaction actually commits.

Retire external-store listeners before calling subscription cleanup so synchronous notifications cannot read an unmounted or replaced store, and throwing cleanup cannot run repeatedly during error recovery.

### Preserve server DOM when hydrating deferred values

Match Fig's server-rendered current value during hydration even when useDeferredValue has an initial placeholder. Client-only mounts retain their placeholder behavior.

### Determine host updates during the begin phase

Determine host and text updates once during the begin phase so child reconciliation only handles identity and placement. Preserve host-requested updates when props are unchanged, parent-before-child updates, and error-boundary recovery for host update predicates.

### Finish pending captures before synchronous work

Allow explicit `flushSync` and unmount to interrupt pending View Transition captures. Preserve animations through automatically scheduled synchronous work, including before-paint repairs and external-store notifications, by retaining capture ownership until readiness. Validate pending mutations, restore author styles before urgent work, suppress interrupted transition callbacks, and ignore late browser callbacks.

Automatically cancel captures whose mutation was rejected as stale or failed. Release the document animation lock and wake existing client and streamed-reveal waiters without waiting for the discarded animation, so transition-priority retries can publish promptly even when native cancellation is unavailable or throws.

Custom commit coordinators and View Transition host adapters must return `{ interrupt() }` instead of `"deferred"`. The operation must synchronously finish or reject the pending mutation, restore temporary host state, and release capture. Return `"committed"` only when both mutation and capture restoration have completed.

View Transition host adapters receive `cancelTransition: true` when no candidate was published. Skip the entire native animation and release capture in that case; `canceledNames` and `cancelRootSnapshot` alone only suppress individual snapshots.

Bind DOM pseudo-element handles to the transition signal. Cancel animations created through those handles at completion and reject expired handles, preventing filled animations or saved handles from affecting later transitions with the same surface names. Surface host adapters receive the lifetime signal as a fourth `createSurface` argument.

### Read update queues without consuming them during render

Render candidates read a bounded update history; commit acknowledges the observed prefix while retaining late updates and priority-rebase work. Interrupted renders and strict shadow passes no longer clone, consume, or restore shared queues. Suspense commits release only attempted queue prefixes for retry, preserving skipped priorities and updates arriving after a yield.

### Preserve focus across DOM commits

Add an optional synchronous `HostConfig.commitMutation` scope and a named `HostCommitActivation<Instance>` type for its returned activation callback. Fig DOM captures focus before host mutations and restores surviving focus afterward, then activates binding callbacks against the published tree before component `useBeforePaint` callbacks choose their final focus policy. Binds can focus, select, or blur without restoration overwriting their choices. Native event and custom-element callbacks may be overridden before restoration finishes; native events continue to dispatch normally. Restoration is bounded to one selection repair followed by one explicit focus attempt, including when selection repair itself fires a listener that redirects focus.

Use atomic native moves when nodes share a shadow-including root to preserve browser-managed state, including native dialog/popover membership. Ordinary insertion remains the fallback. Removed or hidden elements are not restored, and focus restoration does not request scrolling.

### Preserve root renders across initial scheduler yields

Process the root update queue inside its fiber work unit so same-priority root renders arriving during the initial scheduler yield are included. The latest render now commits without needing another update to wake the root.

### Preserve author styles when a View Transition capture is abandoned

Restore the committed surface's author styles when snapshot validation abandons a deferred capture. Speculative `view-transition-name` and `view-transition-class` props are restored only after successful mutation.

### Preserve root render priority during urgent updates

Queue and rebase root renders by lane, so urgent child updates cannot expose pending transition props. Preserve skipped root updates across render restarts and keep later synchronous root renders authoritative when deferred work resumes.

### Own speculative work by render attempt

Render attempts own data read sets, client external-store observations, boundary retries, and the sparse commit index. Checkpoints roll these back together, and terminal commit candidates release all speculative ownership. Data stores retain committed subscriptions without retaining values from abandoned fiber generations.

Commit candidates publish once and retain their identity across deferred host callbacks. Capture release is independent of mutation and cannot finish a newer candidate.

Custom commit coordinators must migrate `runMutation()` result handling from `Result | undefined` to `ReconcilerMutationResult<Result>`: `{ kind: "committed", value }`, `{ kind: "stale" }`, or `{ kind: "failed" }`. Stale candidates skip mutation and the post-mutation callback. Failed results indicate an error during publication or the callback; deferred failures are reported through the root, while synchronous failures still throw. Release prepared capture state and call `captureFinished()` for all returned outcomes. Successful callbacks returning `undefined` remain explicitly committed.

### Retain committed Suspense primary trees without cloning

Reuse the committed primary forest when Suspense shows a fallback. Defer parent-link changes and lane retirement until commit, preserving hidden state, hook lifetimes, and queued updates for reveal while avoiding a recursive clone pass.

### Retry errors from abandoned renders

Discard speculative ErrorBoundary errors and fallbacks when Suspense abandons their render. Retries revisit the failed primary beneath stable wrappers, allowing recovered content to reveal without reporting a stale error. Persistent failures report once after their fallback commits, while already committed error fallbacks remain sticky across suspension. This also prevents missing error callbacks and the development parity failure on Suspense reveal.

### Simplify render and data ownership

Use controller identity to retire superseded actions and transitions, and keep each pending data load with its controller in one record. Consolidate speculative data dependencies into one read map while preserving thrown-read subscriptions and releasing value snapshots at commit. Server reads skip client dependency bookkeeping.

Process root and component queues through one operation with explicit fiber ownership. Invalidate each inconsistent component once when checking data and external-store snapshots.

### Unwind render scopes through the fiber return chain

Restore context providers while searching for the boundary that handles a suspended or failed render. This removes separate ancestry scans while preserving nested fallback, hydration recovery, and commit-phase error behavior.

Preserve nested Suspense retries when a fallback also suspends. The surviving outer boundary inherits the discarded inner boundary's pending promises, so primary content can reveal without waiting for its fallback to resolve.

### Preserve hydration snapshots and release discarded data reads

Keep intentional server snapshots valid through deferred selective hydration while continuing to validate client snapshot reads in the same commit. Activity reveals no longer repeatedly abandon View Transition captures when server and client snapshots differ.

Release speculative data snapshots before Suspense or error-boundary rollback removes their owners from the commit index, including suspended attempts retained by committed fiber alternates.

### Keep data reads consistent across yielded renders

Track temporary render-time data snapshots and revalidate them before concurrent commits. Initial reads can no longer remain on an old value when hydration or refresh publishes between render chunks before subscriptions exist.

## @bgub/fig-reconciler@1.0.0

### Explicit async transition ownership

Transition callbacks now receive `(signal, update)`. Wrap post-await updates in `update(() => ...)` to schedule them in the original transition and restore its data store. Pending async callbacks no longer capture unrelated updates. Update handles become inert on callback settlement or cancellation. Action result scheduling remains automatic; arbitrary post-await setters have ordinary priority. Router history loading no longer opens a long-lived transition scope.

The `update` callback's type rejects promise and thenable return values to catch accidental async callbacks before runtime.

Migration: transition and action signals now abort on every settlement, including successful completion. Abort listeners perform lifetime cleanup; `signal.aborted` alone does not identify cancellation or failure. Successful action results still commit, and `isPending` may remain true after the signal retires while rendering waits to commit.

### Independent transition scheduling

Ready transitions can commit while unrelated transitions in the same root are suspended. Transitions sharing a state queue stay coordinated, preserving related updates and View Transition coalescing. Async continuation attribution is unchanged.

## @bgub/fig-reconciler@0.1.3

### Preserve stable-event visibility when Suspense shows a fallback

Re-index hook owners preserved under a hidden Suspense primary so their stable
events become inactive during commit. This fixes a development parity error when
already-rendered content suspends, while preserving handlers and DOM nodes for
reveal and keeping callbacks from discarded renders unpublished.

## @bgub/fig-reconciler@0.1.1

### Document every JSR entrypoint and exported symbol

All Fig packages now publish module documentation for every JSR entrypoint and
API documentation for their exported symbols. This makes the generated JSR
reference complete and improves package discovery and quality scores.

## @bgub/fig-reconciler@0.1.0

### Publish stable pre-1.0 releases

Fig's runtime, tooling, and TanStack adapter packages now publish without an
`alpha` prerelease suffix. Patch releases preserve compatibility within their
current `0.x` minor line; minor releases may make breaking changes before 1.0.

### Support the latest TanStack Router and Start releases

Update the TanStack adapters to Router Core's current store and render
acknowledgement contracts. Async `act()` now also flushes renderer work that
its callback is waiting for, so navigations can settle inside tests.

### Asset descriptors use native names and preserve native ordering

Client-inserted and host-rendered stylesheets now form precedence buckets in
the order each distinct precedence value is first discovered. A stylesheet
discovered later for an existing bucket is inserted before the following
bucket, keeping lazy and payload-delivered CSS in its intended cascade order.

Raw `<script>` elements now enter the asset registry only when explicitly
marked `async`. Non-async scripts retain their native document position and
execution semantics; explicit `script()` descriptors continue to support all
asset-delivery modes.

Asset descriptor options and serialized payload asset rows now use native HTML
attribute names: `crossorigin`, `fetchpriority`, and `http-equiv`. The previous
React-style `crossOrigin`, `fetchPriority`, and `httpEquiv` spellings are
removed.

Host resource resolution now receives the actual host parent and fixes
out-of-band placement once per fiber. SVG and MathML titles consequently stay
in their native namespace, while HTML titles carrying `itemprop` stay in-tree;
ordinary document titles continue to use the shared head registry.

### Restore shadowed document metadata when its winner leaves

Client title and meta entries now keep stable per-fiber ownership claims. The
latest acquired live claim controls the single canonical DOM element; updates
to shadowed claims stay dormant, and removing the winner immediately restores
the latest remaining value.

Hoisted host and declarative asset lifecycle callbacks receive an opaque,
stable `AssetResourceOwner`. Hoisted updates own the complete canonical host
update, including text, so a shadowed fiber cannot overwrite registry state.

### `@bgub/fig-reconciler/devtools` is now type-only

`devtoolsTypeName` and `getFigDevtoolsGlobalHook` were reconciler
implementation helpers, not part of the DevTools protocol; both moved
to an internal module. The subpath now exposes exactly the protocol and
snapshot types (`FigDevtoolsGlobalHook`, `FigDevtools*Snapshot`, ...).
DevTools frontends define their own hook accessor against the
`FigDevtoolsGlobalHook` shape, which is unchanged.

### DevTools show per-fiber data-resource dependencies

`@bgub/fig` data stores expose `inspectDataDependencyCanonicalKeys(owner)`,
a dev-only inspection read of the canonical keys an owner's committed
`readData` subscriptions point at (returns an empty array in prod builds).

`@bgub/fig-reconciler` devtools snapshots record those keys on every fiber
as `FigDevtoolsFiberSnapshot.dataResourceCanonicalKeys`. The field is
required, so external snapshot producers must supply it (empty array when
unknown).

The `@bgub/fig-devtools` panel filters the Data section by the selected
fiber's dependencies instead of always listing the entire store, and tree
rows show a green badge with the fiber's data-resource read count next to
the blue hook-count badge. Selecting
the root still lists every entry, including those with no committed
subscriber (unclaimed preloads, hydrated-but-unread rows). Refreshing
entries no longer render a redundant `Pending` row.

### Keep styles active during document hydration recovery

Full-document hydration recovery now reuses the existing `html`, `head`, and
`body` singletons and clears their contents sparingly. Loaded stylesheet links,
style elements, and scripts stay connected while mismatched content is rebuilt,
preventing a flash of unstyled content.

Recoverable errors now report to the console when a root does not provide an
`onRecoverableError` handler, so hydration mismatches are no longer silent.

### Recover full-document Suspense hydration mismatches

Full-document hydration now escalates a mismatch inside the document-level
Suspense boundary to root recovery, preserves the document doctype, and
rebuilds the document without reusing cleared insertion anchors.

### `ensureData`: the awaitable read for code outside render

`ensureData(resource, ...args)` resolves the value a key would render with:
the cached value when the entry has one (kicking the same background
revalidation a stale `readData` does), or the in-flight load's settlement on
a cache miss. It rejects with the error `readData` would throw, follows
superseding loads and server hydrations to the authoritative value, and never
subscribes — pair it with `readData` in the component, which claims the
settled entry within the preload retention window. An awaiting caller retains
the entry, so the unclaimed-preload eviction cannot abort a load out from
under an ensure.

Available as a free function (ambient store) and on the explicit handle
(`readDataStore()`, `root.data`). This is the delegation verb for external
routers: a route loader awaits `ensureData`, the component reads with
`readData`, and the data store stays the single cache.

### Keep empty children and document assets hydration-safe

Empty string children now normalize away on both the server and client, so a
rendered empty token cannot force hydration to recover the root.

When full-document hydration does recover, declarative stylesheets, titles,
and metadata now acquire against the replacement head instead of disappearing
with the server document.

### Keep `useId` stable through selective hydration

`useId` now follows one canonical server/hydration tree path through Suspense
and Activity. Dehydrated boundaries snapshot that path when they claim their
server marker, then restore it when hydration resumes, so client updates that
insert or move surrounding siblings cannot renumber ids already present in the
server HTML. Suspense's private Activity wrapper is transparent to the path.

Components mounted only on the client now receive ids from a separate
`fig-C-*` namespace. Those ids remain stable for the component lifetime and
cannot collide with ids reserved by server-rendered content that has not
hydrated yet.

### Initial alpha release

First public alpha release of Fig.

### Allow interactive transitions to interrupt native animations

`transition()` and the function returned by `useTransition()` now accept
`viewTransition: "interrupt"`. When another native View Transition is already
animating, Fig skips it, waits for its cleanup to settle, and immediately
commits the latest rendered state, starting a new transition when that commit
has participating boundaries. The default remains serialized so navigations
and streamed reveals retain uninterrupted motion. Interruptible DOM
transitions also drop the implicit full-page snapshot so controls outside
explicit transition surfaces stay live and can express the next intent by
pointer before the current animation finishes.

### `isValidElement` has a single home on the main entry

`isValidElement` was the one runtime export with two homes: the app-facing
main entry and `@bgub/fig/internal` (grouped with the other `$$typeof`
brand predicates). It is now exported only from `@bgub/fig`; the renderer
and server packages import it from there. The internal-only predicates
(`isSuspense`, `isPortal`, ...) are unchanged.

### Make DOM View Transitions explicitly optional

`enableViewTransitions()` from `@bgub/fig-dom/view-transitions` explicitly
activates native DOM View Transitions, including after roots exist. Applications
that omit the optional entry exclude both the reconciler planner and browser
adapter from their bundles.

Renderer authors can install the optional View Transition planner through the
new single-owner commit-coordinator seam. Coordinator types preserve the host's
container and instance identities, while a private type-only contract keeps the
planner's fiber and root views aligned with the reconciler.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Move `act` to `@bgub/fig-reconciler/test-utils`

`act` is testing infrastructure, not renderer construction, so it moves
off the main entry onto a `./test-utils` subpath — the same shape as
`@bgub/fig-dom/test-utils`. DOM tests keep importing `act` from
`@bgub/fig-dom/test-utils`; renderer tests now import it from
`@bgub/fig-reconciler/test-utils`. Behavior is unchanged; the subpath
shares the scheduler instance with the main entry.

### Remove `HostRenderConfig` and `HostValidationConfig`

Both were plain `Pick<HostConfig, ...>` regroupings with no consumers
and no enforcement value. The capability types stay: those are
coherent host method groups for renderers that implement them. Their
`Required<Pick<...>>` portions express complete required method sets,
while intersections preserve deliberately optional notifications such
as `commitHydratedInstance`. `HostPortalConfig` describes the optional
portal lifecycle pair; portals themselves use the core mutation methods.
Hosts that referenced the removed aliases should use
`Pick<HostConfig, ...>` inline or `HostConfig` itself.

### Renderers now install their reconciler implementation

Fig DOM and Fast Refresh now depend on their exact reconciler version directly.
Applications no longer need to install `@bgub/fig-reconciler` alongside Fig DOM;
the reconciler remains a direct dependency only for custom-renderer authors.

Fast Refresh connects to Fig DOM through a renderer-owned adapter, ensuring its
family resolver and scheduled updates always reach the same reconciler instance
even when development tooling resolves through a separate package graph.

### Mark host subtrees committed when a re-placed wrapper inserts them

Re-placing a reused non-host fiber (for example a component moved during the
same commit that reveals a captured Suspense primary) inserts its host
subtree in one pass. Those host fibers were never individually placed, so
they kept claiming they had never committed; the next re-render then
re-assembled their live instances during the render phase, detaching
committed children and crashing the commit's recorded deletions with
`NotFoundError: removeChild`. Subtree insertion now marks never-committed
host fibers committed (acquiring uncommitted hoisted instances), exactly
like a direct host placement, and a dev-mode parity assert fails the commit
that inserts a placed host fiber without marking it — catching the whole
class at its source instead of at the next navigation's crash.

### Fix first-load styling and development client navigation

Keep TanStack Start's compiler-sensitive client modules out of Vite dependency
prebundling so client navigation uses the client server-function transport
instead of executing server-only context access in the browser. Preserve
browser-extension roots appended to document singletons during hydration so a
third-party node cannot trigger document replacement and remove stylesheets.

### Preserve framework-managed asset placement

Framework adapters can now keep externally managed head and body tags in their
declared positions without exposing a DOM prop. TanStack Router uses this for
route-managed links, styles, and scripts while continuing to map title and meta
entries through Fig asset resources. Full-document hydration now ignores the
doctype and one shared marker identifies every server-owned node without a
client fiber. Declarative asset lists also gain a client commit lifecycle, so
route titles and metadata update during navigation.

### Add the TanStack Start runtime adapter

`createDataStore` now creates a root-neutral Fig store that route loaders can
populate before a renderer exists. Server and client renderers adopt that exact
store, preserving one cache while attaching their lifecycle and scheduling.

The new TanStack Start runtime uses the store for route loading, server
rendering, Fig-owned document serialization, client deserialization, and
hydration. Route-managed head and script output maps through the Router adapter,
including Fig asset resources. The end-to-end contract verifies no initial
client refetch and exactly one reload after invalidation.

### Add typed View Transition scopes and abortable lifecycle events

`transition` and the `useTransition` starter now accept explicit transition
types, which Fig carries with the updates that reach each root and forwards to
the browser without leaking into unrelated commits.

`ViewTransition` adds one `onTransition(event, signal)` lifecycle callback for
enter, exit, share, and update phases. Events expose all participating surfaces
and the commit's transition types. Fig DOM's optional View Transition entry can
resolve those opaque surfaces into group, image-pair, old, and new pseudo
handles for animation and inspection; the signal aborts when the native
transition finishes.

### Let Fig's Vite integration own runtime configuration

The new `fig()` Vite integration defines Fig's development gate and installs
Fast Refresh. TanStack Start composes it automatically, so applications no
longer need to configure Fig's compile-time mode or SSR package bundling
themselves.

`@bgub/fig-vite` now uses the application's Fig DOM renderer as a peer instead
of installing a private renderer copy.

The development gate follows Vite's command rather than its mode: serving
enables development behavior, while builds—including `--mode development`—strip
it from production output.

Published npm packages now expose development artifacts through a Fig-owned
condition, allowing the Vite integration to enable diagnostics and Fast Refresh
for ordinary installs while explicit static overrides remain authoritative and
default production imports retain their previous dead-code elimination. A
static `false` override also disables Fast Refresh instrumentation.

## @bgub/fig-reconciler@0.1.0-alpha.7

### Allow interactive transitions to interrupt native animations

`transition()` and the function returned by `useTransition()` now accept
`viewTransition: "interrupt"`. When another native View Transition is already
animating, Fig skips it, waits for its cleanup to settle, and immediately
commits the latest rendered state, starting a new transition when that commit
has participating boundaries. The default remains serialized so navigations
and streamed reveals retain uninterrupted motion. Interruptible DOM
transitions also drop the implicit full-page snapshot so controls outside
explicit transition surfaces stay live and can express the next intent by
pointer before the current animation finishes.

## @bgub/fig-reconciler@0.1.0-alpha.3

### Renderers now install their reconciler implementation

Fig DOM and Fast Refresh now depend on their exact reconciler version directly.
Applications no longer need to install `@bgub/fig-reconciler` alongside Fig DOM;
the reconciler remains a direct dependency only for custom-renderer authors.

Fast Refresh connects to Fig DOM through a renderer-owned adapter, ensuring its
family resolver and scheduled updates always reach the same reconciler instance
even when development tooling resolves through a separate package graph.

### Let Fig's Vite integration own runtime configuration

The new `fig()` Vite integration defines Fig's development gate and installs
Fast Refresh. TanStack Start composes it automatically, so applications no
longer need to configure Fig's compile-time mode or SSR package bundling
themselves.

`@bgub/fig-vite` now uses the application's Fig DOM renderer as a peer instead
of installing a private renderer copy.

The development gate follows Vite's command rather than its mode: serving
enables development behavior, while builds—including `--mode development`—strip
it from production output.

Published npm packages now expose development artifacts through a Fig-owned
condition, allowing the Vite integration to enable diagnostics and Fast Refresh
for ordinary installs while explicit static overrides remain authoritative and
default production imports retain their previous dead-code elimination. A
static `false` override also disables Fast Refresh instrumentation.

## @bgub/fig-reconciler@0.1.0-alpha.2

### Keep empty children and document assets hydration-safe

Empty string children now normalize away on both the server and client, so a
rendered empty token cannot force hydration to recover the root.

When full-document hydration does recover, declarative stylesheets, titles,
and metadata now acquire against the replacement head instead of disappearing
with the server document.

## @bgub/fig-reconciler@0.1.0-alpha.1

### Asset descriptors use native names and preserve native ordering

Client-inserted and host-rendered stylesheets now form precedence buckets in
the order each distinct precedence value is first discovered. A stylesheet
discovered later for an existing bucket is inserted before the following
bucket, keeping lazy and payload-delivered CSS in its intended cascade order.

Raw `<script>` elements now enter the asset registry only when explicitly
marked `async`. Non-async scripts retain their native document position and
execution semantics; explicit `script()` descriptors continue to support all
asset-delivery modes.

Asset descriptor options and serialized payload asset rows now use native HTML
attribute names: `crossorigin`, `fetchpriority`, and `http-equiv`. The previous
React-style `crossOrigin`, `fetchPriority`, and `httpEquiv` spellings are
removed.

Host resource resolution now receives the actual host parent and fixes
out-of-band placement once per fiber. SVG and MathML titles consequently stay
in their native namespace, while HTML titles carrying `itemprop` stay in-tree;
ordinary document titles continue to use the shared head registry.

### Restore shadowed document metadata when its winner leaves

Client title and meta entries now keep stable per-fiber ownership claims. The
latest acquired live claim controls the single canonical DOM element; updates
to shadowed claims stay dormant, and removing the winner immediately restores
the latest remaining value.

Hoisted host and declarative asset lifecycle callbacks receive an opaque,
stable `AssetResourceOwner`. Hoisted updates own the complete canonical host
update, including text, so a shadowed fiber cannot overwrite registry state.

### `@bgub/fig-reconciler/devtools` is now type-only

`devtoolsTypeName` and `getFigDevtoolsGlobalHook` were reconciler
implementation helpers, not part of the DevTools protocol; both moved
to an internal module. The subpath now exposes exactly the protocol and
snapshot types (`FigDevtoolsGlobalHook`, `FigDevtools*Snapshot`, ...).
DevTools frontends define their own hook accessor against the
`FigDevtoolsGlobalHook` shape, which is unchanged.

### DevTools show per-fiber data-resource dependencies

`@bgub/fig` data stores expose `inspectDataDependencyCanonicalKeys(owner)`,
a dev-only inspection read of the canonical keys an owner's committed
`readData` subscriptions point at (returns an empty array in prod builds).

`@bgub/fig-reconciler` devtools snapshots record those keys on every fiber
as `FigDevtoolsFiberSnapshot.dataResourceCanonicalKeys`. The field is
required, so external snapshot producers must supply it (empty array when
unknown).

The `@bgub/fig-devtools` panel filters the Data section by the selected
fiber's dependencies instead of always listing the entire store, and tree
rows show a green badge with the fiber's data-resource read count next to
the blue hook-count badge. Selecting
the root still lists every entry, including those with no committed
subscriber (unclaimed preloads, hydrated-but-unread rows). Refreshing
entries no longer render a redundant `Pending` row.

### Recover full-document Suspense hydration mismatches

Full-document hydration now escalates a mismatch inside the document-level
Suspense boundary to root recovery, preserves the document doctype, and
rebuilds the document without reusing cleared insertion anchors.

### `ensureData`: the awaitable read for code outside render

`ensureData(resource, ...args)` resolves the value a key would render with:
the cached value when the entry has one (kicking the same background
revalidation a stale `readData` does), or the in-flight load's settlement on
a cache miss. It rejects with the error `readData` would throw, follows
superseding loads and server hydrations to the authoritative value, and never
subscribes — pair it with `readData` in the component, which claims the
settled entry within the preload retention window. An awaiting caller retains
the entry, so the unclaimed-preload eviction cannot abort a load out from
under an ensure.

Available as a free function (ambient store) and on the explicit handle
(`readDataStore()`, `root.data`). This is the delegation verb for external
routers: a route loader awaits `ensureData`, the component reads with
`readData`, and the data store stays the single cache.

### Keep `useId` stable through selective hydration

`useId` now follows one canonical server/hydration tree path through Suspense
and Activity. Dehydrated boundaries snapshot that path when they claim their
server marker, then restore it when hydration resumes, so client updates that
insert or move surrounding siblings cannot renumber ids already present in the
server HTML. Suspense's private Activity wrapper is transparent to the path.

Components mounted only on the client now receive ids from a separate
`fig-C-*` namespace. Those ids remain stable for the component lifetime and
cannot collide with ids reserved by server-rendered content that has not
hydrated yet.

### `isValidElement` has a single home on the main entry

`isValidElement` was the one runtime export with two homes: the app-facing
main entry and `@bgub/fig/internal` (grouped with the other `$$typeof`
brand predicates). It is now exported only from `@bgub/fig`; the renderer
and server packages import it from there. The internal-only predicates
(`isSuspense`, `isPortal`, ...) are unchanged.

### Make DOM View Transitions explicitly optional

`enableViewTransitions()` from `@bgub/fig-dom/view-transitions` explicitly
activates native DOM View Transitions, including after roots exist. Applications
that omit the optional entry exclude both the reconciler planner and browser
adapter from their bundles.

Renderer authors can install the optional View Transition planner through the
new single-owner commit-coordinator seam. Coordinator types preserve the host's
container and instance identities, while a private type-only contract keeps the
planner's fiber and root views aligned with the reconciler.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Move `act` to `@bgub/fig-reconciler/test-utils`

`act` is testing infrastructure, not renderer construction, so it moves
off the main entry onto a `./test-utils` subpath — the same shape as
`@bgub/fig-dom/test-utils`. DOM tests keep importing `act` from
`@bgub/fig-dom/test-utils`; renderer tests now import it from
`@bgub/fig-reconciler/test-utils`. Behavior is unchanged; the subpath
shares the scheduler instance with the main entry.

### Remove `HostRenderConfig` and `HostValidationConfig`

Both were plain `Pick<HostConfig, ...>` regroupings with no consumers
and no enforcement value. The capability types stay: those are
coherent host method groups for renderers that implement them. Their
`Required<Pick<...>>` portions express complete required method sets,
while intersections preserve deliberately optional notifications such
as `commitHydratedInstance`. `HostPortalConfig` describes the optional
portal lifecycle pair; portals themselves use the core mutation methods.
Hosts that referenced the removed aliases should use
`Pick<HostConfig, ...>` inline or `HostConfig` itself.

### Mark host subtrees committed when a re-placed wrapper inserts them

Re-placing a reused non-host fiber (for example a component moved during the
same commit that reveals a captured Suspense primary) inserts its host
subtree in one pass. Those host fibers were never individually placed, so
they kept claiming they had never committed; the next re-render then
re-assembled their live instances during the render phase, detaching
committed children and crashing the commit's recorded deletions with
`NotFoundError: removeChild`. Subtree insertion now marks never-committed
host fibers committed (acquiring uncommitted hoisted instances), exactly
like a direct host placement, and a dev-mode parity assert fails the commit
that inserts a placed host fiber without marking it — catching the whole
class at its source instead of at the next navigation's crash.

### Fix first-load styling and development client navigation

Keep TanStack Start's compiler-sensitive client modules out of Vite dependency
prebundling so client navigation uses the client server-function transport
instead of executing server-only context access in the browser. Preserve
browser-extension roots appended to document singletons during hydration so a
third-party node cannot trigger document replacement and remove stylesheets.

### Preserve framework-managed asset placement

Framework adapters can now keep externally managed head and body tags in their
declared positions without exposing a DOM prop. TanStack Router uses this for
route-managed links, styles, and scripts while continuing to map title and meta
entries through Fig asset resources. Full-document hydration now ignores the
doctype and one shared marker identifies every server-owned node without a
client fiber. Declarative asset lists also gain a client commit lifecycle, so
route titles and metadata update during navigation.

### Add the TanStack Start runtime adapter

`createDataStore` now creates a root-neutral Fig store that route loaders can
populate before a renderer exists. Server and client renderers adopt that exact
store, preserving one cache while attaching their lifecycle and scheduling.

The new TanStack Start runtime uses the store for route loading, server
rendering, Fig-owned document serialization, client deserialization, and
hydration. Route-managed head and script output maps through the Router adapter,
including Fig asset resources. The end-to-end contract verifies no initial
client refetch and exactly one reload after invalidation.

### Add typed View Transition scopes and abortable lifecycle events

`transition` and the `useTransition` starter now accept explicit transition
types, which Fig carries with the updates that reach each root and forwards to
the browser without leaking into unrelated commits.

`ViewTransition` adds one `onTransition(event, signal)` lifecycle callback for
enter, exit, share, and update phases. Events expose all participating surfaces
and the commit's transition types. Fig DOM's optional View Transition entry can
resolve those opaque surfaces into group, image-pair, old, and new pseudo
handles for animation and inspection; the signal aborts when the native
transition finishes.

## @bgub/fig-reconciler@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of Fig.
