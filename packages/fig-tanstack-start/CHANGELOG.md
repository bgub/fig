## @bgub/fig-tanstack-start@2.1.3

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Speed up Payload rendering and refreshes

Encode elements and special values as compact JSON tuples and decode fresh props in place. Preserve sparse data arrays and own `__proto__` properties through Payload, cache keys, and document hydration.

Failed promise props no longer break siblings that share an object. Decoding now stops at malformed rows, including duplicate object definitions and invalid element types or props.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding and generated Payload cache keys have changed. Fig DOM now expects `codec=json2` and rejects responses labeled `codec=json` before decoding.

### Update TanStack dependencies to latest releases

- Update `@bgub/fig-tanstack-router` dependencies to `@tanstack/router-core@1.172.0` and `@tanstack/store@0.11.3` (retaining `@tanstack/history@1.162.5`).
- Update `@bgub/fig-tanstack-start` dependencies to `@tanstack/router-core@1.172.0`, `@tanstack/start-client-core@1.170.40`, `@tanstack/start-plugin-core@1.173.1`, and `@tanstack/start-server-core@1.169.46`.
- Update `@bgub/fig-tanstack-db` dependency to `@tanstack/db@1.0.0-rc.1.8`.

## @bgub/fig-tanstack-start@2.1.2

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-tanstack-start@2.1.1

### Initialize server request storage synchronously

Remove top-level await and Node detection from Start request-storage initialization so service-worker builds can supply a `node:async_hooks` adapter without rewriting generated code. Preserve Node's async request isolation and resolve browser storage imports to a separate inert module. Single-slot worker adapters still require application-owned serialization through full response-body consumption.

## @bgub/fig-tanstack-start@2.1.0

### Skip code generation during Start analysis

Skip Babel code generation when collecting Isomorphic boundaries and stylesheet
imports. Analysis keeps the existing source filters and lazy compiler loading.

### Filter Start snapshots with explicit Payload keys

Filter Payload-backed entries at the document snapshot serialization boundary
using its explicit key lookup. Remove the ambient filtering fallback and the
unused read-only request-registry mode while preserving late Payload registration.

### Separate Start reference resolution and manifest enrichment

Separate Isomorphic reference resolution from manifest stylesheet enrichment.
Payload transforms resolve component identities without constructing development
stylesheet metadata; manifest loading retains stylesheet URLs and HMR fingerprints.

### Test concrete Start Vite plugin factories

Preserve concrete internal Vite plugin types and test each plugin factory directly.
Remove duplicated hook interfaces and positional plugin casts while retaining
separate plugin-composition and ordering checks.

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

### Adopt stable TanStack Start cores

Update the Start and Router adapters to TanStack Start's stable cores. Require
Vite 8, wrap the default server entry and handler factory with Start's request scope and error
handling, and expose `createServerEntry` and `handleStartError` for custom entries.
`createFigStartHandler` continues converting uncaught errors into responses,
so existing custom entries need no additional wrapper.
Preserve registered request-context requirements in published server-entry and
handler-factory types.

## @bgub/fig-tanstack-start@1.0.1

### Update TanStack cores and hydration streaming

Update the TanStack Router and Start integrations to the latest stable cores, including Start Server Core 1.169.39's fix for GHSA-qx66-fv34-fjm8. Adapt SSR script rendering to Router Core's initial hydration tags and stream boundary, preserve exact link search matching and explicit undefined values with the new comparison API, and update History and Store dependencies.

Let browser bundles discard server-only adapter branches and reuse native attribute normalization for route asset resources and positioned tags.

## @bgub/fig-tanstack-start@0.1.0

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

### Refresh resolves the app's renderer runtime

`figRefresh` now imports `@bgub/fig-dom/refresh` through its bare specifier
rather than a resolved `/@fs/` path, so app-level aliases, dedupe, and
prebundling apply and the refresh scheduler cannot be instantiated twice.

### TanStack Start's client graph is prebundled

The TanStack Start adapter now prebundles `@tanstack/start-client-core` in
development while leaving its application-bound router and Start imports as
external Vite modules. This reduces the module-request waterfall without
freezing generated app entries or the linked Fig adapter packages. Production
continues to use Vite's normal application bundling.

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

### Make Payload trees directly renderable

`createPayloadComponent` now creates a props-typed component backed by Fig's
ordinary data store. Complete props form its cache identity by default through
a canonical encoding of Payload-compatible values, and the component works
with route loaders and the existing data-resource freshness APIs and explicit
store handles.

The lower-level `payloadDataLoader` and `PayloadDataLoaderOptions` exports have
been removed. Use `createPayloadComponent`, or `decodePayloadStream` when
managing the transport and data integration directly.

TanStack Start replaces `payloadResource({ key, render })` with
`createPayloadComponent({ key, load: serverPayload(render) })`. Its compiler
can extract a component imported from `.server.tsx`, while initial companion
streams, client references, and compiled asset dependencies keep their existing
transport behavior.

Payload component loaders receive the resolved resource `key` alongside
`signal`, so framework transports can register responses under the exact cache
entry without changing ordinary data loaders.

Default keys are canonical across plain-object property order, and Payload
components use their namespace as their DevTools label. TanStack Start renders
the supplied component inside the Payload renderer so root-level reads and
suspension work, and rejects uncompiled `serverPayload` calls before invoking
application code.

Payload rendering also rejects nesting one Payload component inside another in
development. Payload components are client-visible delivery boundaries;
compose ordinary server components inside them or mount separate Payload
components from the client tree to preserve independent refresh keys.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Move HTML escaping helpers to a focused subpath

`escapeAttribute`, `escapeText`, `escapeScriptText`, and `escapeScriptJson` now export from
`@bgub/fig-server/html` instead of the main `@bgub/fig-server` entry.
The dedicated subpath keeps companion-markup helpers separate from server
render entry points while preserving their exact escaping behavior. The
TanStack Start adapter now consumes these helpers, Fig's internal data-store
brand predicate, and its own storage-context API instead of duplicating them.

### Expose render-discovered assets as response preload headers

Server stream results now provide a bounded, deduplicated HTTP `Link` value for
preconnects, fonts, stylesheets, explicit preloads, and module preloads
discovered before the shell becomes ready. Filters let adapters exclude asset
URLs that are unsafe for a shared cache.

The TanStack Start renderer can opt into merging that shell snapshot with the
response's existing `Link` header before constructing the streamed response.
Assets discovered after the shell continue to arrive through HTML streaming.

### Simplify the TanStack Start adapter

The adapter now uses its renderer directly in the default request path,
centralizes data-store transport validation, simplifies Payload document
injection, and avoids parsing asset-free modules during stylesheet analysis.
Public request, hydration, Payload, and compiler behavior is unchanged.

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

### Give each matched route ownership of its Fig assets

Route stylesheets, preload hints, preconnects, font preloads, and async scripts
now enter Fig's shared asset registry at the matched subtree. This gives Start
streaming, client navigation, and Payload assets one deduplicating ownership
model while title, meta, inline styles, JSON-LD, and synchronous scripts retain
their declared document positions.

Manifest `assetCrossOrigin` configuration now belongs to `createRouter`
options, where it is available before the root match renders.

### Fix first-load styling and development client navigation

Keep TanStack Start's compiler-sensitive client modules out of Vite dependency
prebundling so client navigation uses the client server-function transport
instead of executing server-only context access in the browser. Preserve
browser-extension roots appended to document singletons during hydration so a
third-party node cannot trigger document replacement and remove stylesheets.

### Compile Payload components and their assets

Fig TanStack Start now turns stylesheet imports in the ordinary component graph
reached from a `payloadResource` render callback into Payload asset dependencies
automatically. The same declaration compiles to a private TanStack server
function and Payload response, so applications no longer author
`createServerFn`, `renderPayloadResponse`, or request plumbing for Payload
routes. Payload rendering is independent of filenames. Applications
conventionally use `.payload.tsx` for the shared resource declaration, but the
suffix is only a human label. Components and assets referenced only by the
render callback are omitted from the browser bundle. Compiled styles use the
existing Payload row ownership, dedupe, streaming, and reveal-gating behavior
without requiring an `assets(stylesheet(...))` wrapper.

Applications mark the exceptional SSR-plus-hydration boundary with
`<Isomorphic component={Counter} ... />` and an ordinary static import. The
generated per-bundle manifest owns module resolution, stable component
identity, and client CSS metadata, so applications no longer author
`clientReference`, `createPayloadClientReferenceResolver`, ids, or dynamic
imports. Ordinary component uses remain Payload-rendered.

### Own the TanStack Start document transport

`StartScripts` now owns Fig data serialization, the initial Payload insertion
point, and TanStack's bootstrap scripts as one ordered document surface. The
Payload transport targets a Fig-owned marker instead of matching TanStack's
private hydration-barrier markup.

The Vite adapter records its exact Router and Start core compatibility profile
and rejects emitted Solid Router or Start adapter modules. Server-only assets
are still mirrored into the public client output, but a conflicting client
asset now fails the build instead of being silently overwritten.

### TanStack Start gains state-preserving Fast Refresh

The TanStack Start Vite adapter now installs Fig Fast Refresh automatically.
Component edits update in place and preserve hook state in accepted modules.

`@bgub/fig-vite` is now a public package containing the reusable Fast Refresh
and server data-resource transforms.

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

### Reduce the TanStack Start production SSR graph

The private default server entry now composes TanStack's handler with a shared
Fig renderer module. This keeps Payload response rendering and its compiled
application-reference manifest out of the production SSR service without
adding another public package entrypoint.

### Hydrate render-discovered Fig data

TanStack Start now snapshots Fig data after the document render is ready, so
values first loaded by route components hydrate without duplicate client loads.

### TanStack Start preserves one router module identity

The TanStack Start adapter now keeps both the compiler-facing Solid aliases and
their Fig package targets out of Vite dependency prebundling. Router providers,
outlets, and hooks therefore share the same context during development, while
the framework-independent Router Core dependencies remain prebundled.

### Add the TanStack Start runtime adapter

`createDataStore` now creates a root-neutral Fig store that route loaders can
populate before a renderer exists. Server and client renderers adopt that exact
store, preserving one cache while attaching their lifecycle and scheduling.

The new TanStack Start runtime uses the store for route loading, server
rendering, Fig-owned document serialization, client deserialization, and
hydration. Route-managed head and script output maps through the Router adapter,
including Fig asset resources. The end-to-end contract verifies no initial
client refetch and exactly one reload after invalidation.

### Build Fig applications with TanStack Start and Vite

`@bgub/fig-tanstack-start/plugin/vite` now delegates client and SSR builds,
development and preview serving, manifests, and server-function compilation to
TanStack Start's plugin core. Default entries stream and hydrate Fig documents
without application-owned build or HTTP glue.

The package root now exposes `createServerFn`. Compiled mutations use TanStack's
RPC transport and can invalidate the live Fig data store afterward; the demo
proves the full production flow from SSR hydration through mutation and one
data-resource refresh.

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

## @bgub/fig-tanstack-start@0.1.0-alpha.7

### Simplify the TanStack Start adapter

The adapter now uses its renderer directly in the default request path,
centralizes data-store transport validation, simplifies Payload document
injection, and avoids parsing asset-free modules during stylesheet analysis.
Public request, hydration, Payload, and compiler behavior is unchanged.

### Reduce the TanStack Start production SSR graph

The private default server entry now composes TanStack's handler with a shared
Fig renderer module. This keeps Payload response rendering and its compiled
application-reference manifest out of the production SSR service without
adding another public package entrypoint.

### Hydrate render-discovered Fig data

TanStack Start now snapshots Fig data after the document render is ready, so
values first loaded by route components hydrate without duplicate client loads.

## @bgub/fig-tanstack-start@0.1.0-alpha.6

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

## @bgub/fig-tanstack-start@0.1.0-alpha.4

### Preserve TanStack Start inline CSS during hydration

Adopt the server-rendered contents of TanStack Start's inline CSS placeholder
so full-document hydration no longer replaces the application styles with an
empty style element.

## @bgub/fig-tanstack-start@0.1.0-alpha.3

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

## @bgub/fig-tanstack-start@0.1.0-alpha.1

### Refresh resolves the app's renderer runtime

`figRefresh` now imports `@bgub/fig-dom/refresh` through its bare specifier
rather than a resolved `/@fs/` path, so app-level aliases, dedupe, and
prebundling apply and the refresh scheduler cannot be instantiated twice.

### TanStack Start's client graph is prebundled

The TanStack Start adapter now prebundles `@tanstack/start-client-core` in
development while leaving its application-bound router and Start imports as
external Vite modules. This reduces the module-request waterfall without
freezing generated app entries or the linked Fig adapter packages. Production
continues to use Vite's normal application bundling.

### Make Payload trees directly renderable

`createPayloadComponent` now creates a props-typed component backed by Fig's
ordinary data store. Complete props form its cache identity by default through
a canonical encoding of Payload-compatible values, and the component works
with route loaders and the existing data-resource freshness APIs and explicit
store handles.

The lower-level `payloadDataLoader` and `PayloadDataLoaderOptions` exports have
been removed. Use `createPayloadComponent`, or `decodePayloadStream` when
managing the transport and data integration directly.

TanStack Start replaces `payloadResource({ key, render })` with
`createPayloadComponent({ key, load: serverPayload(render) })`. Its compiler
can extract a component imported from `.server.tsx`, while initial companion
streams, client references, and compiled asset dependencies keep their existing
transport behavior.

Payload component loaders receive the resolved resource `key` alongside
`signal`, so framework transports can register responses under the exact cache
entry without changing ordinary data loaders.

Default keys are canonical across plain-object property order, and Payload
components use their namespace as their DevTools label. TanStack Start renders
the supplied component inside the Payload renderer so root-level reads and
suspension work, and rejects uncompiled `serverPayload` calls before invoking
application code.

Payload rendering also rejects nesting one Payload component inside another in
development. Payload components are client-visible delivery boundaries;
compose ordinary server components inside them or mount separate Payload
components from the client tree to preserve independent refresh keys.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

### Move HTML escaping helpers to a focused subpath

`escapeAttribute`, `escapeText`, `escapeScriptText`, and `escapeScriptJson` now export from
`@bgub/fig-server/html` instead of the main `@bgub/fig-server` entry.
The dedicated subpath keeps companion-markup helpers separate from server
render entry points while preserving their exact escaping behavior. The
TanStack Start adapter now consumes these helpers, Fig's internal data-store
brand predicate, and its own storage-context API instead of duplicating them.

### Expose render-discovered assets as response preload headers

Server stream results now provide a bounded, deduplicated HTTP `Link` value for
preconnects, fonts, stylesheets, explicit preloads, and module preloads
discovered before the shell becomes ready. Filters let adapters exclude asset
URLs that are unsafe for a shared cache.

The TanStack Start renderer can opt into merging that shell snapshot with the
response's existing `Link` header before constructing the streamed response.
Assets discovered after the shell continue to arrive through HTML streaming.

### Build generated TanStack Start file routes with Fig

`@bgub/fig-tanstack-router` now implements generated file routes, lazy route
records, lazy components, and lazy loader functions. TanStack Start builds and
reloads those routes in development through its existing generator and code
splitter.

`@bgub/fig-tanstack-start` now exposes Start configuration and middleware
factories. Its demo covers request-isolated middleware context, server and
client redirects, generated error and not-found routes, split chunks, SSR,
hydration, and server-function mutations.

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

### Give each matched route ownership of its Fig assets

Route stylesheets, preload hints, preconnects, font preloads, and async scripts
now enter Fig's shared asset registry at the matched subtree. This gives Start
streaming, client navigation, and Payload assets one deduplicating ownership
model while title, meta, inline styles, JSON-LD, and synchronous scripts retain
their declared document positions.

Manifest `assetCrossOrigin` configuration now belongs to `createRouter`
options, where it is available before the root match renders.

### Fix first-load styling and development client navigation

Keep TanStack Start's compiler-sensitive client modules out of Vite dependency
prebundling so client navigation uses the client server-function transport
instead of executing server-only context access in the browser. Preserve
browser-extension roots appended to document singletons during hydration so a
third-party node cannot trigger document replacement and remove stylesheets.

### Compile Payload components and their assets

Fig TanStack Start now turns stylesheet imports in the ordinary component graph
reached from a `payloadResource` render callback into Payload asset dependencies
automatically. The same declaration compiles to a private TanStack server
function and Payload response, so applications no longer author
`createServerFn`, `renderPayloadResponse`, or request plumbing for Payload
routes. Payload rendering is independent of filenames. Applications
conventionally use `.payload.tsx` for the shared resource declaration, but the
suffix is only a human label. Components and assets referenced only by the
render callback are omitted from the browser bundle. Compiled styles use the
existing Payload row ownership, dedupe, streaming, and reveal-gating behavior
without requiring an `assets(stylesheet(...))` wrapper.

Applications mark the exceptional SSR-plus-hydration boundary with
`<Isomorphic component={Counter} ... />` and an ordinary static import. The
generated per-bundle manifest owns module resolution, stable component
identity, and client CSS metadata, so applications no longer author
`clientReference`, `createPayloadClientReferenceResolver`, ids, or dynamic
imports. Ordinary component uses remain Payload-rendered.

### Own the TanStack Start document transport

`StartScripts` now owns Fig data serialization, the initial Payload insertion
point, and TanStack's bootstrap scripts as one ordered document surface. The
Payload transport targets a Fig-owned marker instead of matching TanStack's
private hydration-barrier markup.

The Vite adapter records its exact Router and Start core compatibility profile
and rejects emitted Solid Router or Start adapter modules. Server-only assets
are still mirrored into the public client output, but a conflicting client
asset now fails the build instead of being silently overwritten.

### TanStack Start gains state-preserving Fast Refresh

The TanStack Start Vite adapter now installs Fig Fast Refresh automatically.
Component edits update in place and preserve hook state in accepted modules.

`@bgub/fig-vite` is now a public package containing the reusable Fast Refresh
and server data-resource transforms.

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

### Build Fig applications with TanStack Start and Vite

`@bgub/fig-tanstack-start/plugin/vite` now delegates client and SSR builds,
development and preview serving, manifests, and server-function compilation to
TanStack Start's plugin core. Default entries stream and hydrate Fig documents
without application-owned build or HTTP glue.

The package root now exposes `createServerFn`. Compiled mutations use TanStack's
RPC transport and can invalidate the live Fig data store afterward; the demo
proves the full production flow from SSR hydration through mutation and one
data-resource refresh.

## @bgub/fig-tanstack-start@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of the TanStack Start adapter for Fig.

# Changelog
