## @bgub/fig-tanstack-router@2.1.6

### Fix protocol edge cases in data store, view transitions, and router blockers

- `@bgub/fig-reconciler`: preserve pre-install `hydrate`, `hydrateMissing`, `awaitTransferForms`, `releaseTransferForms`, `invalidateDataKey`, and `invalidateDataPrefix` ordering in `createRootDataStore` instead of dropping pre-install invalidations.
- `@bgub/fig-dom`: re-check the document view-transition lock inside `commitViewTransition`'s `run()` so multiple commits chained behind the same active transition serialize instead of running concurrently.
- `@bgub/fig`: stop a watch after `watch.fail()` rejects a value-less entry (including push-only watches held by a render read or subscriber) instead of leaving the watch controller live.
- `@bgub/fig`: keep preload retention timers armed across speculative `readData` until commit and evict orphaned pending loads when speculative retainers are released after expiry.
- `@bgub/fig-tanstack-router`: skip navigation blockers that were unregistered while an earlier async blocker was awaiting.

## @bgub/fig-tanstack-router@2.1.5

### Remove stale development CSS after hydration

TanStack Start now hands stylesheet updates over to Vite after hydration, so deleting a CSS declaration during hot reload takes effect without a page refresh.

### Speed up links and head tags in the router adapter

`Link` mounts faster, route head tags render faster, and apps that do not use `useBlocker` no longer bundle its navigation bookkeeping.

## @bgub/fig-tanstack-router@2.1.4

### Fix lifecycle and cancellation edge cases found by formal verification

- Release pending payload asset gates when `decodePayloadStream` aborts after stream EOF, and detach the abort listener once all pending gates settle.
- Retire `watchController` when a value-less data resource's `watch` callback throws synchronously so push-only resources restart cleanly after invalidation without looping when a value is visible, and clear stale `parkedLoad` callbacks whenever an entry's pending load is replaced or settled.
- Continue draining remaining queued tasks in the reconciler scheduler if a task callback throws.
- Preserve outer navigation attempt state across reentrant `runNavigationAttempt` calls in the TanStack Router navigation broker.

### Keep route swaps inside the navigation transition and forward view-transition types

- `RouterProvider` now owns the rendered match snapshot in lane-aware Fig state instead of reading live per-match external stores during render. `Matches`, `Outlet`, `Match`, `HeadContent`, `Scripts`, `useMatches`, and route-match hooks (including cross-route `{ from }` reads) all read from that snapshot, while `Transitioner` syncs non-navigation store updates (such as background reloads) only when no transition commit is pending. Urgent updates (such as Router Core's `isFetching` updates during `beforeLoad`) can no longer commit the next route synchronously and skip `<ViewTransition>` morphs or Suspense semantics on cached, preloaded, param-only, or back/forward navigations.
- Pending UI offered by Router Core after `pendingMs` now commits urgently so routes sharing a `Suspense` boundary reveal their fallback.
- `viewTransition: { types }` on `navigate`, `<Link>`, and `defaultViewTransition` now resolves transition types and forwards them to Fig's `transition(..., { types })`.

## @bgub/fig-tanstack-router@2.1.3

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Update TanStack dependencies to latest releases

- Update `@bgub/fig-tanstack-router` dependencies to `@tanstack/router-core@1.172.0` and `@tanstack/store@0.11.3` (retaining `@tanstack/history@1.162.5`).
- Update `@bgub/fig-tanstack-start` dependencies to `@tanstack/router-core@1.172.0`, `@tanstack/start-client-core@1.170.40`, `@tanstack/start-plugin-core@1.173.1`, and `@tanstack/start-server-core@1.169.46`.
- Update `@bgub/fig-tanstack-db` dependency to `@tanstack/db@1.0.0-rc.1.8`.

## @bgub/fig-tanstack-router@2.1.2

### Keep `Link` state `bind` slots stable and preserve `store.subscribe` receiver

- Keep client `Link` base `bind` and `activeProps`/`inactiveProps` `bind` in fixed array slots instead of collapsing through `combinePropPair`, so toggling a conditional base `bind` does not abort and re-run state `bind` callbacks.
- Invoke `store.subscribe!(onChange)` directly with `[store]` as the `useCallback` dependency in `useReadableStore` so prototype-based stores retain `this` binding and resubscribe when instances change.

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-tanstack-router@2.1.0

### Preserve Link binding descriptions

Preserve callbacks, host bindings, and nested binding arrays supplied
through Link's base, active, and inactive props. Switching active state preserves
unchanged base binding lifetimes and retires the previous state's bindings.

### Adopt stable TanStack Start cores

Update the Start and Router adapters to TanStack Start's stable cores. Require
Vite 8, wrap the default server entry and handler factory with Start's request scope and error
handling, and expose `createServerEntry` and `handleStartError` for custom entries.
`createFigStartHandler` continues converting uncaught errors into responses,
so existing custom entries need no additional wrapper.
Preserve registered request-context requirements in published server-entry and
handler-factory types.

## @bgub/fig-tanstack-router@1.0.1

### Update TanStack cores and hydration streaming

Update the TanStack Router and Start integrations to the latest stable cores, including Start Server Core 1.169.39's fix for GHSA-qx66-fv34-fjm8. Adapt SSR script rendering to Router Core's initial hydration tags and stream boundary, preserve exact link search matching and explicit undefined values with the new comparison API, and update History and Store dependencies.

Let browser bundles discard server-only adapter branches and reuse native attribute normalization for route asset resources and positioned tags.

## @bgub/fig-tanstack-router@1.0.0

### Explicit async transition ownership

Transition callbacks now receive `(signal, update)`. Wrap post-await updates in `update(() => ...)` to schedule them in the original transition and restore its data store. Pending async callbacks no longer capture unrelated updates. Update handles become inert on callback settlement or cancellation. Action result scheduling remains automatic; arbitrary post-await setters have ordinary priority. Router history loading no longer opens a long-lived transition scope.

The `update` callback's type rejects promise and thenable return values to catch accidental async callbacks before runtime.

Migration: transition and action signals now abort on every settlement, including successful completion. Abort listeners perform lifetime cleanup; `signal.aborted` alone does not identify cancellation or failure. Successful action results still commit, and `isPending` may remain true after the signal retires while rendering waits to commit.

## @bgub/fig-tanstack-router@0.1.2

### Fix consecutive TanStack Router view transitions

TanStack Router history loads now retain their promises inside Fig's transition
scope, so preloaded, cached, back, and forward routes continue to animate shared
elements across consecutive client-side navigations.

## @bgub/fig-tanstack-router@0.1.1

### Fix TanStack Router link lifecycles

Links now preload their current unmasked destination after masked-link updates
and settle per-link transition state when navigation resolves, a blocker
cancels the attempt, or a blocker callback fails. Navigation blocker callbacks
stay current without reinstalling a pending resolver. Adapter internals and
tests are split along their lifecycle and subsystem boundaries.

## @bgub/fig-tanstack-router@0.1.0

### Let tooling and adapters follow independent release trains

Fast Refresh and Vite now accept compatible runtime releases instead of
requiring the same exact Fig version. The TanStack Router and Start adapters do
the same while remaining pinned to matching versions within each adapter pair.

### Publish stable pre-1.0 releases

Fig's runtime, tooling, and TanStack adapter packages now publish without an
`alpha` prerelease suffix. Patch releases preserve compatibility within their
current `0.x` minor line; minor releases may make breaking changes before 1.0.

### Support the latest TanStack Router and Start releases

Update the TanStack adapters to Router Core's current store and render
acknowledgement contracts. Async `act()` now also flushes renderer work that
its callback is waiting for, so navigations can settle inside tests.

### Add the TanStack Router adapter for Fig

`@bgub/fig-tanstack-router` now supplies code-route creation, a Fig router
provider and outlet, router hooks, native anchor links, route preloading, and a
private reactive-store bridge for `@tanstack/router-core` 1.171.15.

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

### Preserve router provider hydration paths

Server rendering now preserves the provider child slot occupied by the client
transition lifecycle. Route descendants therefore derive the same `useId`
paths on the server and during hydration.

### Prioritize render-blocking document assets

Full-document rendering now emits parser- and security-sensitive metadata,
connection hints, critical font and image preloads, and stylesheets before
ordinary metadata and lower-priority JavaScript hints. TanStack Router matches
also register authored links and manifest stylesheets before their generated
module preloads, so render-blocking CSS begins loading earlier without changing
stylesheet order.

### Reduce server link allocations

Server-rendered router links now mark their client navigation behavior directly
instead of resolving a synthetic click mixin. Links without state props, binds,
or mixins also avoid creating empty state objects and composition wrappers.
Payload rendering continues to reject links whose client navigation behavior
would otherwise be lost.

### Remove `useLoaderData`; enforce void loaders for data-backed routers

The adapter no longer exposes `useLoaderData` (standalone, route-bound, or via
`getRouteApi`): the Fig data store is the single route-data cache, so loader
values are read with `readData` against the same resource the loader ensured.
`useLoaderDeps` remains — deps are loader orchestration, not a cache.

In dev builds, a match that commits with `loaderData` set while
`router.context.data` is configured now throws a diagnostic naming the route.
Derive navigation-scoped values from `useLoaderDeps`, search params, or
`beforeLoad`-returned route context. Routers created without `context.data`
keep Router Core's native loader semantics untouched.

### Reduce server link rendering overhead

Links rendered on the server now skip browser-only lifecycle, subscription,
preload, and event setup. Server and client links retain matching component
trees for stable hydration, while Payload rendering continues to reject links
whose navigation behavior cannot be serialized.

### Reuse server route asset plans

Server rendering now builds each route match's asset plan once and reuses it
for match content, head tags, and body scripts. TanStack's inline-CSS manifest
is snapshotted once per render so its generated wrappers do not defeat the
cache.

### Simplify the TanStack Router adapter

The adapter now centralizes route-head translation, constructs shared link
props once, stabilizes match-value selectors, and isolates client navigation
lifecycle handling behind one internal module. Public routing, SSR, hydration,
asset, and navigation behavior are unchanged.

### Skip protocol parsing for generated internal links

Router-generated internal links are safe by construction and no longer pass
through WHATWG `URL` parsing during render. Absolute targets, explicit `href`
values, and locations marked external still receive the same dangerous-protocol
validation.

This removes repeated URL construction from link-heavy SSR pages while
preserving link output and navigation behavior.

### Build generated TanStack Start file routes with Fig

`@bgub/fig-tanstack-router` now implements generated file routes, lazy route
records, lazy components, and lazy loader functions. TanStack Start builds and
reloads those routes in development through its existing generator and code
splitter.

`@bgub/fig-tanstack-start` now exposes Start configuration and middleware
factories. Its demo covers request-isolated middleware context, server and
client redirects, generated error and not-found routes, split chunks, SSR,
hydration, and server-function mutations.

### Preserve TanStack Start inline CSS during hydration

Adopt the server-rendered contents of TanStack Start's inline CSS placeholder
so full-document hydration no longer replaces the application styles with an
empty style element.

### Add canonical bound route APIs

Fig routes and `getRouteApi` now provide bound match, params, search,
loader-deps, loader-data, context, navigation, link, and not-found helpers. The
adapter also adds active-match selection, reactive route matching,
`MatchRoute`, and declarative `Navigate` APIs.

### Expand TanStack Router hook and link parity

Router selectors now honor structural sharing, including the router-wide
default, and support selected locations plus loose or optional match reads.
Links gain composable active and inactive props and render-function children
with active and transitioning state. `linkOptions` and `createRouteMask` add
zero-wrapper helpers for reusable, type-checked navigation options. A
published compatibility matrix now distinguishes the guaranteed Start surface
from compatibility, deferred, and deliberately omitted APIs.

### Complete Fig-native data and navigation patterns

TanStack Start routes can now preload Payload data and return immediately,
letting Fig Suspense stream the result and its asset resources without copying
values into Router loader data. Initial Payload responses registered after the
document shell starts are embedded before hydration, preventing a duplicate
client request.

The Router adapter adds modern object-only `useBlocker` and reactive
`useCanGoBack` hooks, makes the concrete Router and RouteApi constructors
internal, and rejects unsupported proximity preloading in `LinkProps`.
Fig's structural `ViewTransition` remains the sole document-transition owner,
even when a TanStack navigation carries its `viewTransition` option.

### Make data resources the router's default external cache

Put `root.data` in router context, return `ensureRouteData` from loaders, and
read the same resource with `readData` in components. Data-backed routers now
default `defaultPreloadStaleTime` to `0`, the loader helper resolves to `void`
so the value is not duplicated in `loaderData`, and route reset invalidates
attributed Fig data errors before re-running the router. The adapter also
renders Router Core's global not-found state through the root outlet.

### Complete route match rendering semantics

Route matches now honor pending delay and minimum duration, route and default
remount dependencies, explicit Suspense wrapping, client-only and data-only SSR
policies, redirects, and router-level error reporting. Scroll restoration is
installed idempotently and emits its Start SSR bootstrap once.

### Keep outgoing route hooks valid through unmount

Route-scoped hooks now retain their mounted match while navigation replaces the
active match list. Outgoing routes can subscribe to router state without
throwing during browser back navigation and clearing the rendered page.

### Settle Router navigation through Fig transitions

`RouterProvider` now merges partial options and route context before the first
loader runs. Browser navigation uses Fig transitions, publishes Router's load,
mount, resolved, and rendered lifecycle events in order, ignores superseded
navigation completions, and keeps `isTransitioning` accurate while an
asynchronous navigation settles.

Hydration skips duplicate initial loads, canonical validated locations replace
the browser URL, and provider unmounts release history and transition bindings.

### Give each matched route ownership of its Fig assets

Route stylesheets, preload hints, preconnects, font preloads, and async scripts
now enter Fig's shared asset registry at the matched subtree. This gives Start
streaming, client navigation, and Payload assets one deduplicating ownership
model while title, meta, inline styles, JSON-LD, and synchronous scripts retain
their declared document positions.

Manifest `assetCrossOrigin` configuration now belongs to `createRouter`
options, where it is available before the root match renders.

### Define the Start-first Router support contract

The Router adapter now documents generated TanStack Start file routes as its
primary interface, distinguishes supported code-created routes from deferred
or deliberately omitted adapter conveniences, and clarifies when route data
belongs in Fig data resources versus Router `loaderData`. The package also
declares itself side-effect-free and guards the production Start-oriented
surface with a bundle-size limit.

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

## @bgub/fig-tanstack-router@0.1.0-alpha.7

### Preserve router provider hydration paths

Server rendering now preserves the provider child slot occupied by the client
transition lifecycle. Route descendants therefore derive the same `useId`
paths on the server and during hydration.

### Reduce server link allocations

Server-rendered router links now mark their client navigation behavior directly
instead of resolving a synthetic click mixin. Links without state props, binds,
or mixins also avoid creating empty state objects and composition wrappers.
Payload rendering continues to reject links whose client navigation behavior
would otherwise be lost.

### Reduce server link rendering overhead

Links rendered on the server now skip browser-only lifecycle, subscription,
preload, and event setup. Server and client links retain matching component
trees for stable hydration, while Payload rendering continues to reject links
whose navigation behavior cannot be serialized.

### Reuse server route asset plans

Server rendering now builds each route match's asset plan once and reuses it
for match content, head tags, and body scripts. TanStack's inline-CSS manifest
is snapshotted once per render so its generated wrappers do not defeat the
cache.

### Simplify the TanStack Router adapter

The adapter now centralizes route-head translation, constructs shared link
props once, stabilizes match-value selectors, and isolates client navigation
lifecycle handling behind one internal module. Public routing, SSR, hydration,
asset, and navigation behavior are unchanged.

## @bgub/fig-tanstack-router@0.1.0-alpha.6

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

### Skip protocol parsing for generated internal links

Router-generated internal links are safe by construction and no longer pass
through WHATWG `URL` parsing during render. Absolute targets, explicit `href`
values, and locations marked external still receive the same dangerous-protocol
validation.

This removes repeated URL construction from link-heavy SSR pages while
preserving link output and navigation behavior.

## @bgub/fig-tanstack-router@0.1.0-alpha.4

### Preserve TanStack Start inline CSS during hydration

Adopt the server-rendered contents of TanStack Start's inline CSS placeholder
so full-document hydration no longer replaces the application styles with an
empty style element.

## @bgub/fig-tanstack-router@0.1.0-alpha.3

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

## @bgub/fig-tanstack-router@0.1.0-alpha.1

### Add the TanStack Router adapter for Fig

`@bgub/fig-tanstack-router` now supplies code-route creation, a Fig router
provider and outlet, router hooks, native anchor links, route preloading, and a
private reactive-store bridge for `@tanstack/router-core` 1.171.15.

### Prioritize render-blocking document assets

Full-document rendering now emits parser- and security-sensitive metadata,
connection hints, critical font and image preloads, and stylesheets before
ordinary metadata and lower-priority JavaScript hints. TanStack Router matches
also register authored links and manifest stylesheets before their generated
module preloads, so render-blocking CSS begins loading earlier without changing
stylesheet order.

### Remove `useLoaderData`; enforce void loaders for data-backed routers

The adapter no longer exposes `useLoaderData` (standalone, route-bound, or via
`getRouteApi`): the Fig data store is the single route-data cache, so loader
values are read with `readData` against the same resource the loader ensured.
`useLoaderDeps` remains — deps are loader orchestration, not a cache.

In dev builds, a match that commits with `loaderData` set while
`router.context.data` is configured now throws a diagnostic naming the route.
Derive navigation-scoped values from `useLoaderDeps`, search params, or
`beforeLoad`-returned route context. Routers created without `context.data`
keep Router Core's native loader semantics untouched.

### Build generated TanStack Start file routes with Fig

`@bgub/fig-tanstack-router` now implements generated file routes, lazy route
records, lazy components, and lazy loader functions. TanStack Start builds and
reloads those routes in development through its existing generator and code
splitter.

`@bgub/fig-tanstack-start` now exposes Start configuration and middleware
factories. Its demo covers request-isolated middleware context, server and
client redirects, generated error and not-found routes, split chunks, SSR,
hydration, and server-function mutations.

### Add canonical bound route APIs

Fig routes and `getRouteApi` now provide bound match, params, search,
loader-deps, loader-data, context, navigation, link, and not-found helpers. The
adapter also adds active-match selection, reactive route matching,
`MatchRoute`, and declarative `Navigate` APIs.

### Expand TanStack Router hook and link parity

Router selectors now honor structural sharing, including the router-wide
default, and support selected locations plus loose or optional match reads.
Links gain composable active and inactive props and render-function children
with active and transitioning state. `linkOptions` and `createRouteMask` add
zero-wrapper helpers for reusable, type-checked navigation options. A
published compatibility matrix now distinguishes the guaranteed Start surface
from compatibility, deferred, and deliberately omitted APIs.

### Complete Fig-native data and navigation patterns

TanStack Start routes can now preload Payload data and return immediately,
letting Fig Suspense stream the result and its asset resources without copying
values into Router loader data. Initial Payload responses registered after the
document shell starts are embedded before hydration, preventing a duplicate
client request.

The Router adapter adds modern object-only `useBlocker` and reactive
`useCanGoBack` hooks, makes the concrete Router and RouteApi constructors
internal, and rejects unsupported proximity preloading in `LinkProps`.
Fig's structural `ViewTransition` remains the sole document-transition owner,
even when a TanStack navigation carries its `viewTransition` option.

### Make data resources the router's default external cache

Put `root.data` in router context, return `ensureRouteData` from loaders, and
read the same resource with `readData` in components. Data-backed routers now
default `defaultPreloadStaleTime` to `0`, the loader helper resolves to `void`
so the value is not duplicated in `loaderData`, and route reset invalidates
attributed Fig data errors before re-running the router. The adapter also
renders Router Core's global not-found state through the root outlet.

### Complete route match rendering semantics

Route matches now honor pending delay and minimum duration, route and default
remount dependencies, explicit Suspense wrapping, client-only and data-only SSR
policies, redirects, and router-level error reporting. Scroll restoration is
installed idempotently and emits its Start SSR bootstrap once.

### Keep outgoing route hooks valid through unmount

Route-scoped hooks now retain their mounted match while navigation replaces the
active match list. Outgoing routes can subscribe to router state without
throwing during browser back navigation and clearing the rendered page.

### Settle Router navigation through Fig transitions

`RouterProvider` now merges partial options and route context before the first
loader runs. Browser navigation uses Fig transitions, publishes Router's load,
mount, resolved, and rendered lifecycle events in order, ignores superseded
navigation completions, and keeps `isTransitioning` accurate while an
asynchronous navigation settles.

Hydration skips duplicate initial loads, canonical validated locations replace
the browser URL, and provider unmounts release history and transition bindings.

### Give each matched route ownership of its Fig assets

Route stylesheets, preload hints, preconnects, font preloads, and async scripts
now enter Fig's shared asset registry at the matched subtree. This gives Start
streaming, client navigation, and Payload assets one deduplicating ownership
model while title, meta, inline styles, JSON-LD, and synchronous scripts retain
their declared document positions.

Manifest `assetCrossOrigin` configuration now belongs to `createRouter`
options, where it is available before the root match renders.

### Define the Start-first Router support contract

The Router adapter now documents generated TanStack Start file routes as its
primary interface, distinguishes supported code-created routes from deferred
or deliberately omitted adapter conveniences, and clarifies when route data
belongs in Fig data resources versus Router `loaderData`. The package also
declares itself side-effect-free and guards the production Start-oriented
surface with a bundle-size limit.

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

## @bgub/fig-tanstack-router@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of the TanStack Router adapter for Fig.

# Changelog
