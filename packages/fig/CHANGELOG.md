## @bgub/fig@2.4.1

### Faster effect updates

- Aborting the signal of an effect, event, transition, action, or `bind` callback no longer records a new stack trace. In Chrome, running 1,000 effects again takes about 40% less time.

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

## @bgub/fig@2.4.0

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

## @bgub/fig@2.3.2

### Block JavaScript URLs in host attributes

Fig now replaces `javascript:` URLs in `href`, `src`, `action`, `formaction`, and `xlink:href` with a URL that throws when used. This applies to client mounts, updates, and server-rendered HTML.

### Fix data retention and hydration edge cases

- Cap finite retention at the longest delay `setTimeout` supports (about 24.8 days) instead of evicting almost immediately.
- Keep inactive cleanup scheduled when `refreshData` is called on a resource with no loader.
- Validate every key passed to `hydrate` before writing any entry.

### Reload hydrated data invalidated before its first read

- Invalidating a hydrated or awaited transfer form before a resource consumes it now discards the form, so the next load fetches a live value instead of rebuilding the old one and marking it fresh.
- Invalidating a key whose streamed transfer form is still on its way now drops that form when it arrives, even if nothing had read the key yet. An explicit `hydrate` after the invalidation still applies.
- A streamed transfer form that arrives after its key got a value another way is always dropped, so it can no longer replace newer data after an invalidation or eviction.

### Shrink asset helpers and built-in components

Stylesheet, preload, module preload, and preconnect assets share one code path, and bundlers can drop built-in components such as `Activity` when an app does not use them.

### Simplify data store internals and reduce bundle size

- Unify data store entry settlement, failure, retention timers, and parked transfer-form resumption while eliminating boxed state wrappers, eager error `WeakSet`s, and redundant key-encoding allocations.
- Pass lanes directly into `publish()` instead of retaining `entry.lane`, preventing stale transition lanes from leaking into later watch failures.
- Share `withDataStore` and move controller attachment helpers into `data.ts` to keep renderer store stubs decoupled from `data-store.ts`.

### Shrink and speed up the Payload decoder

The Payload decoder uses less code, and large payloads that arrive in several chunks decode faster.

`decodePayloadStream` now throws when its stream is already locked by another reader. Previously the returned promise never settled.

### Preserve inline CSS and JavaScript during server rendering

Keep operators such as `>` and `&&` intact in HTML script and style text, protect against premature closing tags, and recognize the escaped source during hydration.

### Align SSR style serialization with DOM rendering

Server rendering now ignores numeric and bigint style values and warns in development, just like the DOM renderer. Server rendering and hydration agree on CSS names for `cssFloat` and vendor-prefixed properties.

## @bgub/fig@2.3.1

### Fix lifecycle and cancellation edge cases found by formal verification

- Release pending payload asset gates when `decodePayloadStream` aborts after stream EOF, and detach the abort listener once all pending gates settle.
- Retire `watchController` when a value-less data resource's `watch` callback throws synchronously so push-only resources restart cleanly after invalidation without looping when a value is visible, and clear stale `parkedLoad` callbacks whenever an entry's pending load is replaced or settled.
- Continue draining remaining queued tasks in the reconciler scheduler if a task callback throws.
- Preserve outer navigation attempt state across reentrant `runNavigationAttempt` calls in the TanStack Router navigation broker.

## @bgub/fig@2.3.0

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Speed up Payload rendering and refreshes

Encode elements and special values as compact JSON tuples and decode fresh props in place. Preserve sparse data arrays and own `__proto__` properties through Payload, cache keys, and document hydration.

Failed promise props no longer break siblings that share an object. Decoding now stops at malformed rows, including duplicate object definitions and invalid element types or props.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding and generated Payload cache keys have changed. Fig DOM now expects `codec=json2` and rejects responses labeled `codec=json` before decoding.

### Shrink `@bgub/fig-dom` bundle size and improve tree-shaking

- **`@bgub/fig-dom`**: Mark `@bgub/fig-dom` `"sideEffects": false`, lazily initialize `domRenderer` and `on()`'s mixin, and split hydration-only host hooks, early-event adoption, suspense markers, and streamed-data wiring into an internal `hydration.ts` module so `createRoot`-only bundles tree-shake hydration and Payload code cleanly (cutting `Fig DOM createRoot without View Transitions` by ~2.0 kB br and `createRoot` standalone by ~20.6% br).
- **`@bgub/fig-dom`**: Deduplicate `payload-key.ts` against `@bgub/fig/internal`'s `encodePayloadValueWithGraph`, unify persistent-resource lookup/registration and collapse `MetadataClaims` into lean helpers in `asset-resources.ts` / `metadata-claims.ts`, compact event classification tables and flatten `event-propagation.ts` (eliminating per-event restore closures and skipping `currentTarget` patching for direct listeners), replace `focus.ts` boundary closure factories with plain boundary descriptors, simplify `bind.ts` reconciliation (single `Map`, numeric callback keys, fast path for single callbacks), deduplicate `form-controls.ts`/`props.ts`/`styles.ts`/`suspense-markers.ts`, and omit dev-only nesting validators from production `hostConfig`.
- **`@bgub/fig`**: Add optional `sortKeys` mode to `PayloadGraphEncodeContext` and deduplicate payload graph registration helpers in `payload-format.ts` so `@bgub/fig-dom` can reuse the shared encoder for canonical Payload component keys.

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

## @bgub/fig@2.2.3

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig@2.2.2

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

## @bgub/fig@2.2.1

### Stream shell dependencies after the shell

The shell's reads now get the same treatment as a streamed Suspense
boundary's. Their opted-in `transfer` dependencies, such as a TanStack DB
collection behind a live query, follow the shell in a `d` operation instead
of riding in `takeData()`'s snapshot. The renderer writes their markers
ahead of the shell, first in `<head>` for a document, so the browser holds
those loads until the forms arrive or the document finishes loading. A page
that awaits a query in its route loader, with no Suspense boundary, now
hydrates from the query's rows before the collection's rows download.

`takeData()` no longer returns those dependency keys; `hydrateRoot` applies
them from the stream. `streamData: false` and prerendering are unchanged.

## @bgub/fig@2.2.0

### Add transfer rules for data resources

Add the `transfer` data-resource option. `transfer: false` keeps a resource's entries (a database client, a connection) out of `getData()`, `takeData()`, `snapshot()`, streamed Suspense data, and Payload data rows. `transfer(value)` requires a loader and sends a serializable form instead, taken when the snapshot or row is written (or just before disposal retires the value); the receiving store hands that form to the resource's next load as `context.transferred` rather than rendering it. In dev, a render read whose load returns a promise for a transferred value throws, since that read would suspend hydration for state that already arrived. Streamed Suspense data and Payload data rows now also carry the entries a read's load ensured through `data` that declare a `transfer` function, ahead of the read, so a derived value arrives with its sources.

Add `requireCapability(condition, reason?)` and `MissingCapabilityError`. A load that needs a capability (such as IndexedDB) asserts its availability with this function; a true condition narrows in TypeScript and continues, while a false condition throws `MissingCapabilityError`; during server rendering a read of that entry leaves the nearest Suspense fallback for the browser (via `readBrowser`) without reporting `onError`, and `data.ensureData` rejects with the error. A requirement thrown before any asynchronous work settles synchronously so the shell decides it.

### Stream only opted-in data dependencies

Stream ensured data dependencies only when their resource declares a `transfer` function. Continue traversing plain intermediary dependencies to discover opted-in sources. Direct reads and explicit snapshots retain their existing transfer behavior; use `transfer: false` to exclude an entry from all transfer paths.

Payload data rows now carry only the entries a payload read, plus the opted-in dependencies those reads ensured. Previously every entry that settled during a payload render was sent, including entries only ensured through `data` for computation; those no longer cross unless read directly or opted in. This keeps entries out of the stream, not on the server: use `transfer: false` for values that must never leave it.

### Stream transfer dependencies after the reveal

Streamed Suspense data now sends a read's `transfer` dependencies after the boundary's reveal instead of ahead of it, so their size no longer delays the reveal. A marker for each key goes ahead of the reveal. The browser holds a load of a marked key until the key's form arrives, and the form seeds that load as `transferred`. If the document finishes loading without the form, the load runs without one. A seeded TanStack DB collection therefore still imports its rows and sync metadata before its sync starts. Shell reads, `getData()`, and Payload data rows are unchanged.

A direct reader in another boundary can receive a queued dependency form without waiting for the original boundary to finish. Queued forms also remain available to `takeData()`, and each form is delivered only once.

### Keep transfer forms out of watch equality

Keep unconsumed custom transfer forms out of watched data resources' live-value equality callbacks. A new watch publication replaces the form without loading it; ordinary hydrated values still use equality to suppress unchanged publications.

## @bgub/fig@2.1.0

### Add intentional browser-only rendering

Components can call `readBrowser(reason?)` to leave their nearest server-rendered
Suspense boundary in its fallback state and render normally during hydration.
Server renderers can observe these intentional fallbacks through
`onBrowserBailout` without treating them as server or recoverable errors.

### Preserve data read handoffs and settle comparison failures

Keep pending loader-backed data entries alive when a replacement Suspense boundary takes over their reads, without cancelling loads needed by suspended transitions. Handle equality-comparator exceptions as load failures so synchronous and asynchronous refreshes settle with a rejected outcome while preserving the previous value.

### Require explicit data store handles

Remove the ambient `preloadData`, `ensureData`, `refreshData`, `invalidateData`, `invalidateDataKey`, `invalidateDataPrefix`, and `invalidateDataError` exports. Capture `const data = readDataStore()` during render or another synchronous Fig callback, then call the corresponding methods on `data` before or after awaits. Outside Fig, use `root.data`, route `context.data`, or a pre-created store. `readData()` remains the render-only read API.

Remove preloading from the internal render-dispatcher protocol. Store methods preserve existing loading, retention, invalidation, and refresh behavior. After an await, use a transition's `update` callback when transition priority is required.

### Preserve asynchronous data failure state

Prevent automatic refresh loops when a data loader rejects with an undefined reason. Cache failures thrown while subscribing to a thenable, and preserve its first settlement across duplicate callbacks or subsequent throws.

### Retain data reads through speculative renders

Hold data entries for every render read, not only reads of pending loads.
Committing a render swaps the hold for a subscription; discarding one releases
it and re-arms inactive cleanup, and a suspended subtree's Suspense boundary
holds every key its content read until it reveals. Abandoned renders no longer
leave entries cached indefinitely, and parked or suspended renders keep their
values, including hydrate-only ones, without reloading.

### Preserve data lifetimes during reentrant cancellation

Make data load replacement and retirement safe when abort listeners synchronously start new work. Refresh, rejection, hydration, eviction, and attributed-error invalidation preserve successor values, signals, and pending results. Skip loaders superseded before invocation and stop hydration batches after store disposal. Treat throwing thenable accessors as normal loader failures.

### Remove redundant data store partitions

Remove `partition` from `createDataStore` and `dataPartition` from client and server renderer options. Each store already owns an isolated cache, so the fixed key prefix provided no additional isolation. Remove these options from callers; include tenant identity in resource keys when one store holds data for multiple tenants. SSR hydration entries remain unchanged.

### Simplify font assets and binding types

Make `font()` shorthand for a font `PreloadResource`, preserving its anonymous cross-origin default. Remove `FontResource` and the separate `font` descriptor and Payload asset kind; use `preload` with `as: "font"` instead. Update clients and servers together when using Payload.

Remove the redundant `BindCallback` type alias. Use `Bind` for callbacks and `Binding` for the full bind-prop representation.

### Stop hydration batches when their generation retires

Stop applying a loader's hydration batch if an entry's abort listener retires
the delivering generation. Remaining Payload data entries can no longer
overwrite data published by its successor.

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

### Unify data entry retention ownership

Simplify internal data retention bookkeeping by tracking pending callers, dependent generations, and speculative reads in one lazily allocated owner set, preserving existing cancellation and subscription lifetimes.

### Add watched data resources and dependent data handles

Add watched data resources. A resource's optional `watch(...args, context)` pushes values into its entry while a committed reader exists, through `publish`, `fail`, `refresh` (which now resolves with its `DataRefreshResult`), and `invalidate`. A resource with `watch` and no `load` is push-only: its first read suspends until the first publish, and the render or Suspense fallback waiting on it holds the watch open with no time limit. Watches never run on the server and start only after the hydration commit, so hydration always renders the hydrated value.

Load and watch contexts now include `data`, the store running them. `data.ensureData` keeps the ensured entry cached (and a push-only dependency's watch running) while the dependent load's value or watch is live, and a retired dependent's pending wait rejects with its signal's reason. Code that calls a resource's `load` directly, such as an HTTP endpoint or a test, must now pass `data`, for example a `createDataStore()` it disposes afterwards.

Add the `equals` resource option, defaulting to `Object.is`: a load, refresh, or publish equal to the visible value keeps that value, its identity, and its generation, re-renders nothing, and still clears staleness and refresh errors. Previously an identical value re-rendered every reader. Add the per-resource `inactiveRetentionMs` option, overriding the store's inactive retention for that resource's entries.

In the reconciler, a capturing Suspense boundary now takes over the data reads its suspended content was waiting on and subscribes to them with its fallback, and render attempts release discarded read sets to the store. Unmounting a waiting fallback therefore also stops an abandoned value-less load. Client root hosts set `watchSources`; server stores never start watches.

Dependency reads from retired loads or watches reject before creating cache entries.

## @bgub/fig@2.0.0

### Catch data changes before subscription commit

Recheck rendered data values after installing subscriptions so updates from deletion cleanup or reentrant subscription callbacks cannot leave a newly mounted reader permanently stale. Schedule missed visible updates synchronously after commit or deferred capture release, while preserving offscreen priority for hidden readers.

### Preserve host behavior lifetimes across configuration updates

Add `context.owns(prop)` to identify the last mixin writer of a host prop, even
when a later override writes the same value.

Add `hostBinding(context, owner, update)` for mixins that register committed DOM
configuration. Updates keep their lifetime signal; removal, owner replacement,
and Activity hiding abort it synchronously.

The host `bind` prop additionally accepts host-binding descriptions and nested
binding arrays through the new `Binding` type. Array members have independent
signals and development strict checks. `Bind` remains callable, and
`composeBind` preserves its callable result and shared lifetime semantics.
`BindCallback` is an alias for `Bind`.

Headless widgets adopt shared committed value, registration, and reference owners.
Controlled props cannot leak from suspended renders, accepted uncontrolled
requests compose before commit, and compound Combobox changes cancel together.
Host configuration updates preserve typeahead and toast work while actual
removal cleans up immediately. Caller-authored native disability and accessible
names remain authoritative.

### Own speculative work by render attempt

Render attempts own data read sets, client external-store observations, boundary retries, and the sparse commit index. Checkpoints roll these back together, and terminal commit candidates release all speculative ownership. Data stores retain committed subscriptions without retaining values from abandoned fiber generations.

Commit candidates publish once and retain their identity across deferred host callbacks. Capture release is independent of mutation and cannot finish a newer candidate.

Custom commit coordinators must migrate `runMutation()` result handling from `Result | undefined` to `ReconcilerMutationResult<Result>`: `{ kind: "committed", value }`, `{ kind: "stale" }`, or `{ kind: "failed" }`. Stale candidates skip mutation and the post-mutation callback. Failed results indicate an error during publication or the callback; deferred failures are reported through the root, while synchronous failures still throw. Release prepared capture state and call `captureFinished()` for all returned outcomes. Successful callbacks returning `undefined` remain explicitly committed.

### Simplify render and data ownership

Use controller identity to retire superseded actions and transitions, and keep each pending data load with its controller in one record. Consolidate speculative data dependencies into one read map while preserving thrown-read subscriptions and releasing value snapshots at commit. Server reads skip client dependency bookkeeping.

Process root and component queues through one operation with explicit fiber ownership. Invalidate each inconsistent component once when checking data and external-store snapshots.

### Keep data reads consistent across yielded renders

Track temporary render-time data snapshots and revalidate them before concurrent commits. Initial reads can no longer remain on an old value when hydration or refresh publishes between render chunks before subscriptions exist.

## @bgub/fig@1.0.0

### Preserve Activity boundaries through Payload

Server components can return Activity boundaries whose modes, keys, and nested children survive Payload decoding. Hidden content remains hidden during subsequent HTML and client rendering.

### Explicit async transition ownership

Transition callbacks now receive `(signal, update)`. Wrap post-await updates in `update(() => ...)` to schedule them in the original transition and restore its data store. Pending async callbacks no longer capture unrelated updates. Update handles become inert on callback settlement or cancellation. Action result scheduling remains automatic; arbitrary post-await setters have ordinary priority. Router history loading no longer opens a long-lived transition scope.

The `update` callback's type rejects promise and thenable return values to catch accidental async callbacks before runtime.

Migration: transition and action signals now abort on every settlement, including successful completion. Abort listeners perform lifetime cleanup; `signal.aborted` alone does not identify cancellation or failure. Successful action results still commit, and `isPending` may remain true after the signal retires while rendering waits to commit.

## @bgub/fig@0.1.1

### Document every JSR entrypoint and exported symbol

All Fig packages now publish module documentation for every JSR entrypoint and
API documentation for their exported symbols. This makes the generated JSR
reference complete and improves package discovery and quality scores.

## @bgub/fig@0.1.0

### Publish stable pre-1.0 releases

Fig's runtime, tooling, and TanStack adapter packages now publish without an
`alpha` prerelease suffix. Patch releases preserve compatibility within their
current `0.x` minor line; minor releases may make breaking changes before 1.0.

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

### Preload eligible host images during server rendering

HTML and Payload rendering now derive image preload assets from eager `<img>`
hosts. The hints share Fig's existing asset registry, dedupe against explicit
preloads, preserve responsive `srcset` and `sizes` selection, and arrive before
the content that depends on them.

The first ten distinct images receive early shell delivery without being
forced to high browser priority. Lazy, explicitly low-priority, data-URL,
`<picture>`, and `<noscript>` images remain untouched.

### Drop the `clientReferenceAssets` helper from the main entry

The runtime helper `clientReferenceAssets(reference)` (read a client
reference's declared assets, resolving thunks) had two homes; it is now
exported only from `@bgub/fig/internal`, where its consumers — the payload
serializer and framework manifest plumbing — already import it. Apps
declare assets with `clientReference({ assets })` and never call the
helper. The `ClientReferenceAssets` type stays on the main entry because
it appears in the public `ClientReferenceOptions.assets` signature.

### Stable client-reference identity across decodes

`@bgub/fig/payload` exposes `createPayloadClientReferenceResolver(resolve)`:
a caller-owned stateful resolver passed as the `resolveClientReference`
decode option. With one, every resolvable client reference decodes to one
resolver-owned wrapper per reference id across all decodes sharing the
resolver — gated, ungated, or asynchronously resolved — so re-decoding a
payload updates islands in place instead of remounting them. Reveal gates
ride the decoded element instances rather than the wrapper: each decode
gates exactly its own content, so a newer decode's pending assets never
re-suspend an island already on screen, while its new island instances
still wait for the stylesheets they declared. The caller owns the
resolver's lifetime; under fast refresh no manual invalidation is needed
(hot edits remap the latched resolution through component families, and
unaccepted updates full-reload), while `delete`/`clear` cover manifest
swaps without a reload. With a plain resolve function, gated and async
references keep their per-decode wrapper identity, now with the same
per-element gating.

`@bgub/fig-dom`'s `payloadDataLoader` accepts the stateful resolver through
its existing `resolveClientReference` option.

Framework adapters can retain one resolver across refreshes and navigations,
preventing asset-gated islands from remounting on every re-decode.

### Publish metadata only with its visible owner

Title and meta resources now travel through Payload as owner-bound
declarations and update the document only when their decoded tree commits.
Pending or superseded refreshes keep the previous metadata visible.

Streaming HTML now treats Suspense fallbacks as metadata owners and reconciles
the completed visible metadata snapshot in the boundary reveal operation.
Partial segments and failed or abandoned primary work cannot mutate the head.

The obsolete `onAssetError` option and its asset-diagnostic types are removed:
late metadata is delivered with its owner instead of being dropped.

### Identify why data-loader signals abort

Data-resource loader signals now expose whether their generation was
superseded, evicted, or disposed. Rejected generations and values invalidated
through an attributed error receive the originating error as their abort
reason; reasonless rejections receive the platform's default `AbortError`.

### Supersession abort waits for the successor's value

Refreshing a fulfilled data-resource entry no longer aborts the previous
generation's signal when the new load starts. Authority transfers when the
successor's value publishes: the visible stale value keeps streaming through
the refresh window (payload holes keep filling), subscribers re-render onto
the new tree in the same pass the old generation retires in, and a failed
refresh leaves the previous generation fully alive — stale value usable,
live holes included. Value-less pending loads still abort immediately when
superseded, and hydrate-over/eviction/disposal still end every generation.

This closes the gap where refreshing a serialized-component resource while
its holes were still streaming surfaced "Payload decode aborted." through
the nearest ErrorBoundary — cancellation now stays retirement, never a user
error, for plain consumers too.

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

### Serialized components move to the data-resource model

Serialized trees are now ordinary data resources: servers return plain
Payload streams, and clients consume them through keyed `dataResource`
instances with `payloadDataLoader`. Refresh is `refreshData`, navigation can
select a new key, and back/forward navigations reuse cached entries. Commits
wait for the incoming Payload, island modules, and stylesheet gates.

Supporting API additions: `payloadDataLoader` accepts a `prepareAssets`
override (defaults to `insertAssetResources`), and `decodePayloadStream`
accepts an `onClientReference` observer for reference metadata.

### Compose host behavior with mixins

Core now exports `createMixin()` and resolves render-time host behavior through
the `mix` prop. Mixins may contribute host props or nested mixins while keeping
the host type and subtree fixed. Explicit host props form the baseline; mixins
run in authoring order, and later results win.

DOM event listeners now use `mix={on(type, callback)}`. Migrate
`events={[on(type, callback)]}` to `mix={on(type, callback)}`; multiple or
conditional descriptors move into `mix={[...]}` and preserve positional
listener identity.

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

### Expose the payload decoder on JSR

The JSR manifest now exports `@bgub/fig/payload`, matching the npm package
and making the browser-safe payload decoder available from both registries.

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

### Payload exposes rendering and decoding, not its implementation

The payload packages now present two primary operations:
`renderToPayloadStream` on the server and `decodePayloadStream` in the
browser-safe core entry. Row/model types, value encoding, codec machinery,
content-type negotiation helpers, and framework document transports are
internal implementation details.

Client references use one `resolveClientReference(reference)` seam that may
return a component synchronously or asynchronously. It replaces the separate
load, resolve, and observation callbacks; reference metadata now includes its
stream-safe assets. The unused `load` field is also removed from
`clientReference(...)` declarations.

`payloadDataLoader` keeps only `request`, `resolveClientReference`, and the
optional `prepareAssets` override. Payload encoding is fixed internally rather
than exposed as a speculative custom-codec interface.

### Generation-lifetime loader signals and `payloadDataLoader`

Data-resource loader signals now live as long as their load's generation,
not just the pending promise: the `{ signal }` a loader receives stays
unaborted after the value lands and aborts when the generation loses
authority — a newer load supersedes it, a server push hydrates over it, the
entry evicts, or the store is disposed. A rejected load's own signal aborts
on settlement, and `invalidateData` never aborts (marking stale does not
revoke authority). Loaders that stream into their value in the background —
payload decodes filling holes — tie that work to the signal; plain fetch
loaders are unaffected.

The load context also carries an internal, generation-guarded hydration
capability (symbol-keyed; read through `@bgub/fig/internal`) that hydrates
server-pushed `data` rows through the calling store only while the load is
authoritative, skipping rows that target the loading entry's own key.

New in `@bgub/fig-dom`: `payloadDataLoader({ request,
resolveClientReference?, prepareAssets? })` adapts a payload-stream
endpoint into an ordinary data-resource loader. It validates the response
(status, body, payload codec content-type; unusable bodies are cancelled),
wires `decodePayloadStream` to the generation-lifetime signal, hydrates
`data` rows through the store capability, inserts stream-discovered assets
with `insertAssetResources` (stylesheet gates delay only dependent reveal),
and resolves with the decoded root value — so `readData(postResource, slug)`
suspends like any read and returns renderable elements while streamed holes
keep filling in the background.

### `@bgub/fig/payload`: the browser-safe payload home and `decodePayloadStream`

The payload decoder moved from `@bgub/fig-server/payload` to a new browser-safe
`@bgub/fig/payload` entry. Browser code no longer imports the server package to
decode; fig-server's serializer and the decoder share their private row/value
format through `@bgub/fig/internal`.

New client half: `decodePayloadStream(stream, options)` returns a live
`PayloadDecode` — `value` resolves when the root row decodes while outlined
holes keep streaming in, the never-rejecting `completion` reports
complete/failed/aborted, and `abort()` idempotently rejects unresolved holes
with an internal cancellation reason. Options wire data-row hydration
(`hydrate`), unified client-reference resolution, and asset preparation with
reveal gating (`prepareAssets`).

Internally, `assets` rows now carry an optional `for` — the row id whose
reveal depends on those assets, decided at serialization scope exit so a
suspended subtree's assets gate its outlined row rather than the enclosing
tree.

Dev-time enforcement: serialized components are render-only. During
`renderToPayloadStream`, `useState`, `useActionState`, `useTransition`,
`useStableEvent`, and the effect hooks now throw in development; the read
verbs, `useMemo`, `useId`, and `useSyncExternalStore`'s `getServerSnapshot`
path stay server-safe.

### Deliver client-reference assets outside the resolution suspension

A decoded client reference's asset declarations now attach above its
module-load and reveal-gate suspension points. A server document render
that hits a cold reference module emits the island's stylesheet with the
segment containing the reference instead of with the late fill, so
first-request asset ordering matches warm requests.

### Move `createPortalNode` to `@bgub/fig/internal`

`createPortalNode` is the cross-package seam renderers wrap in their
container-typed `createPortal`; apps never call it directly. It now lives
on the internal entry with the other renderer protocol exports instead of
the app-facing main entry. Portal-creating apps keep using
`createPortal(children, container, key?)` from `@bgub/fig-dom`; the
`FigPortal` type stays on the main entry because it appears in public
signatures.

### Promise-shaped payload decoder

`decodePayloadStream` now returns `Promise<FigNode>` directly — the root
value promise — instead of a `PayloadDecode` handle. Cancellation is
signal-only (`options.signal`, unchanged); the redundant `abort()` method is
gone. The `completion` promise is replaced by an `onStreamDone(result)`
decode option, called exactly once when ingestion settles as `complete`,
`failed`, or `aborted` — post-root failures that strand no pending hole
remain observable there. The callback is never awaited and its exceptions
and rejections are swallowed, so an observer — sync or async — cannot break
decode teardown or leak an unhandled rejection. The
`PayloadDecode` interface and its non-thenable caveat are deleted;
`PayloadDecodeCompletion` remains as the callback's result type.

`@bgub/fig-dom`'s `payloadDataLoader` migrates internally; its public API is
unchanged.

Also considered and declined: narrowing `ResolveClientReference` to an
opaque id. The reference's `exportName`/`ssr`/`assets` mirror the `client`
row's wire fields and are all load-bearing in framework document pipelines;
the rationale is recorded in `docs/concepts/payload.md`.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Tighten public component, loader, asset, and bind signatures

`@bgub/fig` now names the shared data loader contract as
`DataResourceLoader`, constrains lazy loaders to components, and exposes
`ComponentProps` so lazy wrappers preserve the loaded component's props
without exposing its implementation statics. Client-reference SSR
implementations stay aligned with the reference's props. Stable-event typing
now models the trailing lifecycle signal separately from caller arguments.

`meta()` descriptors now require exactly one valid metadata identity:
`charset`, `name` plus `content`, `property` plus `content`, or `http-equiv`
plus `content`. Raw meta elements that do not satisfy the same shape remain
ordinary host elements instead of entering the asset registry.

`@bgub/fig-dom` payload requests now receive the standard
`DataResourceLoadContext`, portals retain their DOM container type in the
returned `FigPortal`, and bind callbacks must return `undefined`; cleanup is
exclusively driven by their `AbortSignal`.

### Reduce asset serialization allocations

Asset resources now build their canonical host props directly. Server rendering
fills its owned props object in place instead of creating attribute tuples,
filtering them, converting them with `Object.fromEntries`, and cloning again to
append a nonce. Client insertion uses the same canonical props without changing
the generated elements or server HTML.

### Reduce render-path allocations

Child reconciliation now reuses arrays that are already normalized. Server
rendering defers `useId` path formatting on branches that do not request an
ID. This avoids unnecessary allocations in common client-update and sparse-ID
server trees without changing rendered output.

### Reduce server link allocations

Server-rendered router links now mark their client navigation behavior directly
instead of resolving a synthetic click mixin. Links without state props, binds,
or mixins also avoid creating empty state objects and composition wrappers.
Payload rendering continues to reject links whose client navigation behavior
would otherwise be lost.

### Attribute rejected payload holes to their data resource

Payload hole errors are attributed to the authoritative owning data-resource
generation. Error boundaries receive `dataResourceKeys`, and
`invalidateDataError` retires the broken fulfilled value before retrying so a
remounted boundary suspends on fresh content instead of immediately catching
the same rejected hole. `decodePayloadStream` also exposes an observational
`onHoleError` callback.

The load context's hydration capability now shares the same authority window:
a still-visible generation's `data` rows keep hydrating through a superseding
refresh's window instead of being dropped the moment the refresh starts.

### Remove the `FigText` type alias

`FigText` was a two-member alias (`string | number`) whose only use was
as a constituent of the `FigNode` union; no signature anywhere took it
by name. The union now spells out `string | number` directly, and the
alias is gone from both the main and internal entries. Code that
referenced `FigText` should use `string | number` (or `FigNode` where
the full children type is meant).

### Remove the `h` alias for `createElement`

`@bgub/fig` no longer exports `createElement` under the second name `h`.
Every export has one home and one name; migrate by importing
`createElement` (or alias it locally: `const h = createElement`).

### Use one data-resource API in every environment

`dataResource` now covers shared, browser, and server-only loaders without a
second API. Server-only loaders belong behind the framework's server module
boundary; browser code uses an explicit key-only resource when it needs the
same hydrated value.

The pass-through `serverDataResource` API, `@bgub/fig/server` entry point,
`figData` Vite transform, and generated browser resource stubs are removed.

### The targeted-refresh protocol and payload consumer are gone

The serialized-components deletion gate passed across the demo e2e suites,
so the legacy architecture is removed rather than deprecated:

- `@bgub/fig-server/payload` no longer exports `createPayloadConsumer`,
  `PayloadConsumer`, `PayloadBoundary`, `PAYLOAD_BOUNDARY_HEADER`,
  `PayloadFetchError`, or the consumer fetch/ingestion seam, and
  `renderToPayloadStream` drops its `refreshBoundary` option.
- The wire format loses the `refresh`/`refresh-error` rows and the
  `$fig:"boundary"` model: the refresh unit is the data-resource key that
  delivers the payload, so refreshing is requesting the same stream again.

Replacements, all already shipping: `decodePayloadStream` in
`@bgub/fig/payload` is the client half; fig-dom's `payloadDataLoader`
delivers a serialized tree as an ordinary data resource; the freshness
verbs (`refreshData`/`invalidateData`) are the refresh story; sub-tree
refresh granularity is finer resource keys.

### Move HTML escaping helpers to a focused subpath

`escapeAttribute`, `escapeText`, `escapeScriptText`, and `escapeScriptJson` now export from
`@bgub/fig-server/html` instead of the main `@bgub/fig-server` entry.
The dedicated subpath keeps companion-markup helpers separate from server
render entry points while preserving their exact escaping behavior. The
TanStack Start adapter now consumes these helpers, Fig's internal data-store
brand predicate, and its own storage-context API instead of duplicating them.

### Simplify Payload rendering and decoding

Payload now keeps client-reference identity and delivery state together,
encapsulates server asset deduplication and wire lowering, and removes
redundant request, graph, and chunk bookkeeping. The public API, wire values,
streaming, asset gating, cancellation, and error behavior are unchanged.

### Server-route navigations commit content in one pass

Navigating to a payload server route used to commit an empty slot for one
retry beat (stretched to the full animation length when a view transition
was running) before the content revealed, because three already-settled
promises still suspended on their first render read:

- payload element gates are now tracked at creation, so a gate that settles
  before its first read resolves synchronously;
- client-reference module resolutions are tracked the same way;
- pre-commit asset preparation now reveals the island hydration gate,
  so navigations mount real islands instead of paying a placeholder →
  reveal follow-up commit.

The route swap now lands as a single commit containing the full decoded
content, so view transitions capture the destination page with its content
already present.

### Resolved client references keep their identity across decodes

`decodePayloadStream` used to wrap every client reference in a fresh
per-decode component, so re-decoding a surrounding payload (refreshing a
server component that contains islands) remounted every island and dropped
its client state.

References that `resolveClientReference` resolves synchronously and that carry no asset
gate now decode to the resolved component itself. The element type is
identity-stable across decodes, so a refresh of the surrounding payload
updates islands in place and their state survives. Gated or
asynchronously resolved references still decode to per-decode wrappers.

### Preserve framework-managed asset placement

Framework adapters can now keep externally managed head and body tags in their
declared positions without exposing a DOM prop. TanStack Router uses this for
route-managed links, styles, and scripts while continuing to map title and meta
entries through Fig asset resources. Full-document hydration now ignores the
doctype and one shared marker identifies every server-owned node without a
client fiber. Declarative asset lists also gain a client commit lifecycle, so
route titles and metadata update during navigation.

### Add Payload routes to the TanStack Start adapter

`@bgub/fig-tanstack-start/payload` now exposes `payloadResource`, which compiles
an inline render callback into a private server function and Fig-owned route
data resource. Applications supply the cache key and component tree without
authoring transport plumbing. The shared declaration can stay in one
`.payload.tsx` module; its render callback and render-only imports are omitted
from the browser build. The initial SSR response is embedded into the document
and adopted without refetching; client navigation and refresh use the same
resource request path. Payload data rows
hydrate the shared store, asset resources are retained on their owning server
segments or inserted through the browser registry, and client references retain
their resolver-defined identity. `decodePayloadStream` and `payloadDataLoader`
now expose `retainAssets` for server document renderers that need this delivery
path.

`@bgub/fig-tanstack-start/server` exposes the lower-level
`renderPayloadResponse` used by the generated TanStack server function; it
defaults its render abort signal to the incoming request, so a disconnected
client cancels the Payload render. Shell
HTML streams while outlined Suspense holes settle, and the completed initial
responses are embedded before TanStack starts full-document hydration. The Vite
adapter also publishes assets imported only by server modules into the client
build output. Fig Router links also consume TanStack's `viewTransition`
navigation option without forwarding it as an invalid attribute to the rendered
anchor, and derive active state from the resolved route instead of an in-flight
location.

### Add the TanStack Start runtime adapter

`createDataStore` now creates a root-neutral Fig store that route loaders can
populate before a renderer exists. Server and client renderers adopt that exact
store, preserving one cache while attaching their lifecycle and scheduling.

The new TanStack Start runtime uses the store for route loading, server
rendering, Fig-owned document serialization, client deserialization, and
hydration. Route-managed head and script output maps through the Router adapter,
including Fig asset resources. The end-to-end contract verifies no initial
client refetch and exactly one reload after invalidation.

### Share the text-separator protocol constant; small DOM cleanups

The `<!--,-->` text-separator comment the server writes between adjacent text
fibers was hardcoded independently by the server renderer and fig-dom's
hydration cursor. The comment data now lives in `@bgub/fig/internal` as
`TEXT_SEPARATOR_DATA`, next to the other streaming protocol constants, so the
two sides cannot drift. No wire change — the emitted markup is identical.

fig-dom also drops an unused internal `rootFor` helper, routes style clearing
through the shared `isEmptyPropValue` predicate, and simplifies a redundant
branch in select-value syncing. No behavior change.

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

### Bound stalled view-transition waits

Transition-eligible commits and annotated streaming reveals now wait at most 60
seconds for a previous browser View Transition. If its completion promise never
settles, Fig releases the document mutex and proceeds with the latest work
instead of parking it forever.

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

## @bgub/fig@0.1.0-alpha.7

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

### Reduce asset serialization allocations

Asset resources now build their canonical host props directly. Server rendering
fills its owned props object in place instead of creating attribute tuples,
filtering them, converting them with `Object.fromEntries`, and cloning again to
append a nonce. Client insertion uses the same canonical props without changing
the generated elements or server HTML.

### Reduce render-path allocations

Child reconciliation now reuses arrays that are already normalized. Server
rendering defers `useId` path formatting on branches that do not request an
ID. This avoids unnecessary allocations in common client-update and sparse-ID
server trees without changing rendered output.

### Reduce server link allocations

Server-rendered router links now mark their client navigation behavior directly
instead of resolving a synthetic click mixin. Links without state props, binds,
or mixins also avoid creating empty state objects and composition wrappers.
Payload rendering continues to reject links whose client navigation behavior
would otherwise be lost.

### Simplify Payload rendering and decoding

Payload now keeps client-reference identity and delivery state together,
encapsulates server asset deduplication and wire lowering, and removes
redundant request, graph, and chunk bookkeeping. The public API, wire values,
streaming, asset gating, cancellation, and error behavior are unchanged.

## @bgub/fig@0.1.0-alpha.6

### Identify why data-loader signals abort

Data-resource loader signals now expose whether their generation was
superseded, evicted, or disposed. Rejected generations and values invalidated
through an attributed error receive the originating error as their abort
reason; reasonless rejections receive the platform's default `AbortError`.

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

## @bgub/fig@0.1.0-alpha.3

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

## @bgub/fig@0.1.0-alpha.2

### Preload eligible host images during server rendering

HTML and Payload rendering now derive image preload assets from eager `<img>`
hosts. The hints share Fig's existing asset registry, dedupe against explicit
preloads, preserve responsive `srcset` and `sizes` selection, and arrive before
the content that depends on them.

The first ten distinct images receive early shell delivery without being
forced to high browser priority. Lazy, explicitly low-priority, data-URL,
`<picture>`, and `<noscript>` images remain untouched.

### Keep empty children and document assets hydration-safe

Empty string children now normalize away on both the server and client, so a
rendered empty token cannot force hydration to recover the root.

When full-document hydration does recover, declarative stylesheets, titles,
and metadata now acquire against the replacement head instead of disappearing
with the server document.

## @bgub/fig@0.1.0-alpha.1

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

### Drop the `clientReferenceAssets` helper from the main entry

The runtime helper `clientReferenceAssets(reference)` (read a client
reference's declared assets, resolving thunks) had two homes; it is now
exported only from `@bgub/fig/internal`, where its consumers — the payload
serializer and framework manifest plumbing — already import it. Apps
declare assets with `clientReference({ assets })` and never call the
helper. The `ClientReferenceAssets` type stays on the main entry because
it appears in the public `ClientReferenceOptions.assets` signature.

### Stable client-reference identity across decodes

`@bgub/fig/payload` exposes `createPayloadClientReferenceResolver(resolve)`:
a caller-owned stateful resolver passed as the `resolveClientReference`
decode option. With one, every resolvable client reference decodes to one
resolver-owned wrapper per reference id across all decodes sharing the
resolver — gated, ungated, or asynchronously resolved — so re-decoding a
payload updates islands in place instead of remounting them. Reveal gates
ride the decoded element instances rather than the wrapper: each decode
gates exactly its own content, so a newer decode's pending assets never
re-suspend an island already on screen, while its new island instances
still wait for the stylesheets they declared. The caller owns the
resolver's lifetime; under fast refresh no manual invalidation is needed
(hot edits remap the latched resolution through component families, and
unaccepted updates full-reload), while `delete`/`clear` cover manifest
swaps without a reload. With a plain resolve function, gated and async
references keep their per-decode wrapper identity, now with the same
per-element gating.

`@bgub/fig-dom`'s `payloadDataLoader` accepts the stateful resolver through
its existing `resolveClientReference` option.

Framework adapters can retain one resolver across refreshes and navigations,
preventing asset-gated islands from remounting on every re-decode.

### Publish metadata only with its visible owner

Title and meta resources now travel through Payload as owner-bound
declarations and update the document only when their decoded tree commits.
Pending or superseded refreshes keep the previous metadata visible.

Streaming HTML now treats Suspense fallbacks as metadata owners and reconciles
the completed visible metadata snapshot in the boundary reveal operation.
Partial segments and failed or abandoned primary work cannot mutate the head.

The obsolete `onAssetError` option and its asset-diagnostic types are removed:
late metadata is delivered with its owner instead of being dropped.

### Supersession abort waits for the successor's value

Refreshing a fulfilled data-resource entry no longer aborts the previous
generation's signal when the new load starts. Authority transfers when the
successor's value publishes: the visible stale value keeps streaming through
the refresh window (payload holes keep filling), subscribers re-render onto
the new tree in the same pass the old generation retires in, and a failed
refresh leaves the previous generation fully alive — stale value usable,
live holes included. Value-less pending loads still abort immediately when
superseded, and hydrate-over/eviction/disposal still end every generation.

This closes the gap where refreshing a serialized-component resource while
its holes were still streaming surfaced "Payload decode aborted." through
the nearest ErrorBoundary — cancellation now stays retirement, never a user
error, for plain consumers too.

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

### Serialized components move to the data-resource model

Serialized trees are now ordinary data resources: servers return plain
Payload streams, and clients consume them through keyed `dataResource`
instances with `payloadDataLoader`. Refresh is `refreshData`, navigation can
select a new key, and back/forward navigations reuse cached entries. Commits
wait for the incoming Payload, island modules, and stylesheet gates.

Supporting API additions: `payloadDataLoader` accepts a `prepareAssets`
override (defaults to `insertAssetResources`), and `decodePayloadStream`
accepts an `onClientReference` observer for reference metadata.

### Compose host behavior with mixins

Core now exports `createMixin()` and resolves render-time host behavior through
the `mix` prop. Mixins may contribute host props or nested mixins while keeping
the host type and subtree fixed. Explicit host props form the baseline; mixins
run in authoring order, and later results win.

DOM event listeners now use `mix={on(type, callback)}`. Migrate
`events={[on(type, callback)]}` to `mix={on(type, callback)}`; multiple or
conditional descriptors move into `mix={[...]}` and preserve positional
listener identity.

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

### Expose the payload decoder on JSR

The JSR manifest now exports `@bgub/fig/payload`, matching the npm package
and making the browser-safe payload decoder available from both registries.

### Payload exposes rendering and decoding, not its implementation

The payload packages now present two primary operations:
`renderToPayloadStream` on the server and `decodePayloadStream` in the
browser-safe core entry. Row/model types, value encoding, codec machinery,
content-type negotiation helpers, and framework document transports are
internal implementation details.

Client references use one `resolveClientReference(reference)` seam that may
return a component synchronously or asynchronously. It replaces the separate
load, resolve, and observation callbacks; reference metadata now includes its
stream-safe assets. The unused `load` field is also removed from
`clientReference(...)` declarations.

`payloadDataLoader` keeps only `request`, `resolveClientReference`, and the
optional `prepareAssets` override. Payload encoding is fixed internally rather
than exposed as a speculative custom-codec interface.

### Generation-lifetime loader signals and `payloadDataLoader`

Data-resource loader signals now live as long as their load's generation,
not just the pending promise: the `{ signal }` a loader receives stays
unaborted after the value lands and aborts when the generation loses
authority — a newer load supersedes it, a server push hydrates over it, the
entry evicts, or the store is disposed. A rejected load's own signal aborts
on settlement, and `invalidateData` never aborts (marking stale does not
revoke authority). Loaders that stream into their value in the background —
payload decodes filling holes — tie that work to the signal; plain fetch
loaders are unaffected.

The load context also carries an internal, generation-guarded hydration
capability (symbol-keyed; read through `@bgub/fig/internal`) that hydrates
server-pushed `data` rows through the calling store only while the load is
authoritative, skipping rows that target the loading entry's own key.

New in `@bgub/fig-dom`: `payloadDataLoader({ request,
resolveClientReference?, prepareAssets? })` adapts a payload-stream
endpoint into an ordinary data-resource loader. It validates the response
(status, body, payload codec content-type; unusable bodies are cancelled),
wires `decodePayloadStream` to the generation-lifetime signal, hydrates
`data` rows through the store capability, inserts stream-discovered assets
with `insertAssetResources` (stylesheet gates delay only dependent reveal),
and resolves with the decoded root value — so `readData(postResource, slug)`
suspends like any read and returns renderable elements while streamed holes
keep filling in the background.

### `@bgub/fig/payload`: the browser-safe payload home and `decodePayloadStream`

The payload decoder moved from `@bgub/fig-server/payload` to a new browser-safe
`@bgub/fig/payload` entry. Browser code no longer imports the server package to
decode; fig-server's serializer and the decoder share their private row/value
format through `@bgub/fig/internal`.

New client half: `decodePayloadStream(stream, options)` returns a live
`PayloadDecode` — `value` resolves when the root row decodes while outlined
holes keep streaming in, the never-rejecting `completion` reports
complete/failed/aborted, and `abort()` idempotently rejects unresolved holes
with an internal cancellation reason. Options wire data-row hydration
(`hydrate`), unified client-reference resolution, and asset preparation with
reveal gating (`prepareAssets`).

Internally, `assets` rows now carry an optional `for` — the row id whose
reveal depends on those assets, decided at serialization scope exit so a
suspended subtree's assets gate its outlined row rather than the enclosing
tree.

Dev-time enforcement: serialized components are render-only. During
`renderToPayloadStream`, `useState`, `useActionState`, `useTransition`,
`useStableEvent`, and the effect hooks now throw in development; the read
verbs, `useMemo`, `useId`, and `useSyncExternalStore`'s `getServerSnapshot`
path stay server-safe.

### Deliver client-reference assets outside the resolution suspension

A decoded client reference's asset declarations now attach above its
module-load and reveal-gate suspension points. A server document render
that hits a cold reference module emits the island's stylesheet with the
segment containing the reference instead of with the late fill, so
first-request asset ordering matches warm requests.

### Move `createPortalNode` to `@bgub/fig/internal`

`createPortalNode` is the cross-package seam renderers wrap in their
container-typed `createPortal`; apps never call it directly. It now lives
on the internal entry with the other renderer protocol exports instead of
the app-facing main entry. Portal-creating apps keep using
`createPortal(children, container, key?)` from `@bgub/fig-dom`; the
`FigPortal` type stays on the main entry because it appears in public
signatures.

### Promise-shaped payload decoder

`decodePayloadStream` now returns `Promise<FigNode>` directly — the root
value promise — instead of a `PayloadDecode` handle. Cancellation is
signal-only (`options.signal`, unchanged); the redundant `abort()` method is
gone. The `completion` promise is replaced by an `onStreamDone(result)`
decode option, called exactly once when ingestion settles as `complete`,
`failed`, or `aborted` — post-root failures that strand no pending hole
remain observable there. The callback is never awaited and its exceptions
and rejections are swallowed, so an observer — sync or async — cannot break
decode teardown or leak an unhandled rejection. The
`PayloadDecode` interface and its non-thenable caveat are deleted;
`PayloadDecodeCompletion` remains as the callback's result type.

`@bgub/fig-dom`'s `payloadDataLoader` migrates internally; its public API is
unchanged.

Also considered and declined: narrowing `ResolveClientReference` to an
opaque id. The reference's `exportName`/`ssr`/`assets` mirror the `client`
row's wire fields and are all load-bearing in framework document pipelines;
the rationale is recorded in `docs/concepts/payload.md`.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Tighten public component, loader, asset, and bind signatures

`@bgub/fig` now names the shared data loader contract as
`DataResourceLoader`, constrains lazy loaders to components, and exposes
`ComponentProps` so lazy wrappers preserve the loaded component's props
without exposing its implementation statics. Client-reference SSR
implementations stay aligned with the reference's props. Stable-event typing
now models the trailing lifecycle signal separately from caller arguments.

`meta()` descriptors now require exactly one valid metadata identity:
`charset`, `name` plus `content`, `property` plus `content`, or `http-equiv`
plus `content`. Raw meta elements that do not satisfy the same shape remain
ordinary host elements instead of entering the asset registry.

`@bgub/fig-dom` payload requests now receive the standard
`DataResourceLoadContext`, portals retain their DOM container type in the
returned `FigPortal`, and bind callbacks must return `undefined`; cleanup is
exclusively driven by their `AbortSignal`.

### Attribute rejected payload holes to their data resource

Payload hole errors are attributed to the authoritative owning data-resource
generation. Error boundaries receive `dataResourceKeys`, and
`invalidateDataError` retires the broken fulfilled value before retrying so a
remounted boundary suspends on fresh content instead of immediately catching
the same rejected hole. `decodePayloadStream` also exposes an observational
`onHoleError` callback.

The load context's hydration capability now shares the same authority window:
a still-visible generation's `data` rows keep hydrating through a superseding
refresh's window instead of being dropped the moment the refresh starts.

### Remove the `FigText` type alias

`FigText` was a two-member alias (`string | number`) whose only use was
as a constituent of the `FigNode` union; no signature anywhere took it
by name. The union now spells out `string | number` directly, and the
alias is gone from both the main and internal entries. Code that
referenced `FigText` should use `string | number` (or `FigNode` where
the full children type is meant).

### Remove the `h` alias for `createElement`

`@bgub/fig` no longer exports `createElement` under the second name `h`.
Every export has one home and one name; migrate by importing
`createElement` (or alias it locally: `const h = createElement`).

### Use one data-resource API in every environment

`dataResource` now covers shared, browser, and server-only loaders without a
second API. Server-only loaders belong behind the framework's server module
boundary; browser code uses an explicit key-only resource when it needs the
same hydrated value.

The pass-through `serverDataResource` API, `@bgub/fig/server` entry point,
`figData` Vite transform, and generated browser resource stubs are removed.

### The targeted-refresh protocol and payload consumer are gone

The serialized-components deletion gate passed across the demo e2e suites,
so the legacy architecture is removed rather than deprecated:

- `@bgub/fig-server/payload` no longer exports `createPayloadConsumer`,
  `PayloadConsumer`, `PayloadBoundary`, `PAYLOAD_BOUNDARY_HEADER`,
  `PayloadFetchError`, or the consumer fetch/ingestion seam, and
  `renderToPayloadStream` drops its `refreshBoundary` option.
- The wire format loses the `refresh`/`refresh-error` rows and the
  `$fig:"boundary"` model: the refresh unit is the data-resource key that
  delivers the payload, so refreshing is requesting the same stream again.

Replacements, all already shipping: `decodePayloadStream` in
`@bgub/fig/payload` is the client half; fig-dom's `payloadDataLoader`
delivers a serialized tree as an ordinary data resource; the freshness
verbs (`refreshData`/`invalidateData`) are the refresh story; sub-tree
refresh granularity is finer resource keys.

### Move HTML escaping helpers to a focused subpath

`escapeAttribute`, `escapeText`, `escapeScriptText`, and `escapeScriptJson` now export from
`@bgub/fig-server/html` instead of the main `@bgub/fig-server` entry.
The dedicated subpath keeps companion-markup helpers separate from server
render entry points while preserving their exact escaping behavior. The
TanStack Start adapter now consumes these helpers, Fig's internal data-store
brand predicate, and its own storage-context API instead of duplicating them.

### Server-route navigations commit content in one pass

Navigating to a payload server route used to commit an empty slot for one
retry beat (stretched to the full animation length when a view transition
was running) before the content revealed, because three already-settled
promises still suspended on their first render read:

- payload element gates are now tracked at creation, so a gate that settles
  before its first read resolves synchronously;
- client-reference module resolutions are tracked the same way;
- pre-commit asset preparation now reveals the island hydration gate,
  so navigations mount real islands instead of paying a placeholder →
  reveal follow-up commit.

The route swap now lands as a single commit containing the full decoded
content, so view transitions capture the destination page with its content
already present.

### Resolved client references keep their identity across decodes

`decodePayloadStream` used to wrap every client reference in a fresh
per-decode component, so re-decoding a surrounding payload (refreshing a
server component that contains islands) remounted every island and dropped
its client state.

References that `resolveClientReference` resolves synchronously and that carry no asset
gate now decode to the resolved component itself. The element type is
identity-stable across decodes, so a refresh of the surrounding payload
updates islands in place and their state survives. Gated or
asynchronously resolved references still decode to per-decode wrappers.

### Preserve framework-managed asset placement

Framework adapters can now keep externally managed head and body tags in their
declared positions without exposing a DOM prop. TanStack Router uses this for
route-managed links, styles, and scripts while continuing to map title and meta
entries through Fig asset resources. Full-document hydration now ignores the
doctype and one shared marker identifies every server-owned node without a
client fiber. Declarative asset lists also gain a client commit lifecycle, so
route titles and metadata update during navigation.

### Add Payload routes to the TanStack Start adapter

`@bgub/fig-tanstack-start/payload` now exposes `payloadResource`, which compiles
an inline render callback into a private server function and Fig-owned route
data resource. Applications supply the cache key and component tree without
authoring transport plumbing. The shared declaration can stay in one
`.payload.tsx` module; its render callback and render-only imports are omitted
from the browser build. The initial SSR response is embedded into the document
and adopted without refetching; client navigation and refresh use the same
resource request path. Payload data rows
hydrate the shared store, asset resources are retained on their owning server
segments or inserted through the browser registry, and client references retain
their resolver-defined identity. `decodePayloadStream` and `payloadDataLoader`
now expose `retainAssets` for server document renderers that need this delivery
path.

`@bgub/fig-tanstack-start/server` exposes the lower-level
`renderPayloadResponse` used by the generated TanStack server function; it
defaults its render abort signal to the incoming request, so a disconnected
client cancels the Payload render. Shell
HTML streams while outlined Suspense holes settle, and the completed initial
responses are embedded before TanStack starts full-document hydration. The Vite
adapter also publishes assets imported only by server modules into the client
build output. Fig Router links also consume TanStack's `viewTransition`
navigation option without forwarding it as an invalid attribute to the rendered
anchor, and derive active state from the resolved route instead of an in-flight
location.

### Add the TanStack Start runtime adapter

`createDataStore` now creates a root-neutral Fig store that route loaders can
populate before a renderer exists. Server and client renderers adopt that exact
store, preserving one cache while attaching their lifecycle and scheduling.

The new TanStack Start runtime uses the store for route loading, server
rendering, Fig-owned document serialization, client deserialization, and
hydration. Route-managed head and script output maps through the Router adapter,
including Fig asset resources. The end-to-end contract verifies no initial
client refetch and exactly one reload after invalidation.

### Share the text-separator protocol constant; small DOM cleanups

The `<!--,-->` text-separator comment the server writes between adjacent text
fibers was hardcoded independently by the server renderer and fig-dom's
hydration cursor. The comment data now lives in `@bgub/fig/internal` as
`TEXT_SEPARATOR_DATA`, next to the other streaming protocol constants, so the
two sides cannot drift. No wire change — the emitted markup is identical.

fig-dom also drops an unused internal `rootFor` helper, routes style clearing
through the shared `isEmptyPropValue` predicate, and simplifies a redundant
branch in select-value syncing. No behavior change.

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

### Bound stalled view-transition waits

Transition-eligible commits and annotated streaming reveals now wait at most 60
seconds for a previous browser View Transition. If its completion promise never
settles, Fig releases the document mutex and proceeds with the latest work
instead of parking it forever.

## @bgub/fig@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of Fig.

# Changelog
