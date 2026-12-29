## @bgub/fig-server@2.4.1

### Faster server rendering

- Rendering to HTML takes about 30% less time. Tags are looked up once, and neighboring markup is joined as it is written. `renderToHtml`, `renderToDocumentHtml` and `prerender` build their string directly instead of encoding it to bytes and decoding it again.

### Less memory for new elements

- Open large pages about 5 to 10% faster, with about 12% less memory to clean up afterwards. Elements with event handlers gain the most.

## @bgub/fig-server@2.4.0

### Embedded content loading twice

- Fix `iframe`, `object`, `embed`, `img` and `video` elements in server HTML loading a second time when they hydrated. Hydration no longer writes attributes that already have the right value.

### Windows line breaks in server-rendered text

- Fix a hydration mismatch, and a full client render, when text contained a carriage return (`\r\n`), as text submitted from a `<textarea>` does. Browsers turn a raw carriage return in HTML into a line feed, so the server now escapes it.

### Late content in a hidden Activity

- Fix streamed content that never reached its place in a hidden `Activity`. A nested hidden `Activity` stayed on its fallback after a reveal, and content that suspended without its own `Suspense` boundary went missing.

### Hidden Activity inside a visible one

- Fix the hydration mismatch when a hidden `Activity` came first inside a visible one, or right after a visible one that rendered nothing. The visible `Activity` took the hidden one's server HTML.

### Ids in styled server payloads

- Fix `useId` returning different ids on the server and in the browser when a payload part or a client component declares a stylesheet or another delivery asset.
- Keep content mounted when a payload refresh adds or drops a stylesheet.
- Keep the state of a client component with assets when its payload refreshes and `resolveClientReference` is a plain function that returns the component directly.
- `decodePayloadStream` now always resolves to an element that holds the payload's assets, with the rendered content as its children. Render the result instead of reading its `type` or `props`.
- The same applies to a promise in a prop that resolves to an element. Other promised data keeps its shape. Before, server rendering replaced it with an assets element if an element inside it was styled.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding has changed. Fig DOM now expects `codec=json3` and rejects responses labeled `codec=json2` before decoding.

## @bgub/fig-server@2.3.2

### Block JavaScript URLs in host attributes

Fig now replaces `javascript:` URLs in `href`, `src`, `action`, `formaction`, and `xlink:href` with a URL that throws when used. This applies to client mounts, updates, and server-rendered HTML.

### Preserve streamed Suspense insertion context and retire orphaned segments

- Track WHATWG HTML parser insertion context (`table`, `tbody`/`thead`/`tfoot`, `tr`, `colgroup`, `svg`, `math`, MathML text integration points, and SVG/MathML HTML integration points) on server segments so streamed Suspense boundaries and partial segments parse in the right namespace and table insertion mode.
- Close implicit `<tbody>`/`<colgroup>` containers around `<table>`-direct Suspense boundary markers so bare `<tr>`/`<col>` children cannot swallow boundary comments.
- Clean up outer staging wrappers (`<table hidden>`, `<math>`) on reveal, partial fill, and error cleanup, and remove orphaned staged segments without starting view transitions or updating metadata when a pending boundary or placeholder was already removed on the client.
- Clear `__figRetry` hooks when dehydrated Suspense boundaries commit or are removed, and align `fig-dom`'s element namespace resolution with WHATWG SVG/MathML integration points.

### Preserve inline CSS and JavaScript during server rendering

Keep operators such as `>` and `&&` intact in HTML script and style text, protect against premature closing tags, and recognize the escaped source during hydration.

### Align SSR style serialization with DOM rendering

Server rendering now ignores numeric and bigint style values and warns in development, just like the DOM renderer. Server rendering and hydration agree on CSS names for `cssFloat` and vendor-prefixed properties.

## @bgub/fig-server@2.3.0

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Speed up Payload rendering and refreshes

Encode elements and special values as compact JSON tuples and decode fresh props in place. Preserve sparse data arrays and own `__proto__` properties through Payload, cache keys, and document hydration.

Failed promise props no longer break siblings that share an object. Decoding now stops at malformed rows, including duplicate object definitions and invalid element types or props.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding and generated Payload cache keys have changed. Fig DOM now expects `codec=json2` and rejects responses labeled `codec=json` before decoding.

### Add `useOptimistic`

- Use `useOptimistic(value)` to show a temporary value during a transition or action. Its setter accepts a value or an updater, just like `useState`.
- Fig replays optimistic updates over new values, keeps them visible during preserved Suspense retries, and removes them when the owning transition commits or is cancelled.
- HTML rendering returns the supplied value. Payload rendering rejects the hook in development. DevTools reports the displayed value and Fig Refresh recognizes the hook.

## @bgub/fig-server@2.2.3

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-server@2.2.2

### Preserve async context across Suspense retries

Keep HTML and Payload retries in their originating request context when custom
thenables settle inside a different request. Client root pings and committed
boundary retries also preserve the context where their listeners were attached,
so scheduling retains the originating interaction attribution.

Retry notifications now pass through a native promise reaction, including for
synchronously notifying thenables. Fulfillment and rejection each wake a listener
at most once without adopting the settlement value.

## @bgub/fig-server@2.2.1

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

## @bgub/fig-server@2.2.0

### Add transfer rules for data resources

Add the `transfer` data-resource option. `transfer: false` keeps a resource's entries (a database client, a connection) out of `getData()`, `takeData()`, `snapshot()`, streamed Suspense data, and Payload data rows. `transfer(value)` requires a loader and sends a serializable form instead, taken when the snapshot or row is written (or just before disposal retires the value); the receiving store hands that form to the resource's next load as `context.transferred` rather than rendering it. In dev, a render read whose load returns a promise for a transferred value throws, since that read would suspend hydration for state that already arrived. Streamed Suspense data and Payload data rows now also carry the entries a read's load ensured through `data` that declare a `transfer` function, ahead of the read, so a derived value arrives with its sources.

Add `requireCapability(condition, reason?)` and `MissingCapabilityError`. A load that needs a capability (such as IndexedDB) asserts its availability with this function; a true condition narrows in TypeScript and continues, while a false condition throws `MissingCapabilityError`; during server rendering a read of that entry leaves the nearest Suspense fallback for the browser (via `readBrowser`) without reporting `onError`, and `data.ensureData` rejects with the error. A requirement thrown before any asynchronous work settles synchronously so the shell decides it.

### Stream only opted-in data dependencies

Stream ensured data dependencies only when their resource declares a `transfer` function. Continue traversing plain intermediary dependencies to discover opted-in sources. Direct reads and explicit snapshots retain their existing transfer behavior; use `transfer: false` to exclude an entry from all transfer paths.

Payload data rows now carry only the entries a payload read, plus the opted-in dependencies those reads ensured. Previously every entry that settled during a payload render was sent, including entries only ensured through `data` for computation; those no longer cross unless read directly or opted in. This keeps entries out of the stream, not on the server: use `transfer: false` for values that must never leave it.

### Terminate streams when disposal fails

Terminate HTML and Payload streams when data transfer fails during disposal. Preserve the original render or cancellation error when disposal also throws, after completing data-store cleanup.

### Stream transfer dependencies after the reveal

Streamed Suspense data now sends a read's `transfer` dependencies after the boundary's reveal instead of ahead of it, so their size no longer delays the reveal. A marker for each key goes ahead of the reveal. The browser holds a load of a marked key until the key's form arrives, and the form seeds that load as `transferred`. If the document finishes loading without the form, the load runs without one. A seeded TanStack DB collection therefore still imports its rows and sync metadata before its sync starts. Shell reads, `getData()`, and Payload data rows are unchanged.

A direct reader in another boundary can receive a queued dependency form without waiting for the original boundary to finish. Queued forms also remain available to `takeData()`, and each form is delivered only once.

## @bgub/fig-server@2.1.0

### Add intentional browser-only rendering

Components can call `readBrowser(reason?)` to leave their nearest server-rendered
Suspense boundary in its fallback state and render normally during hydration.
Server renderers can observe these intentional fallbacks through
`onBrowserBailout` without treating them as server or recoverable errors.

### Require explicit data store handles

Remove the ambient `preloadData`, `ensureData`, `refreshData`, `invalidateData`, `invalidateDataKey`, `invalidateDataPrefix`, and `invalidateDataError` exports. Capture `const data = readDataStore()` during render or another synchronous Fig callback, then call the corresponding methods on `data` before or after awaits. Outside Fig, use `root.data`, route `context.data`, or a pre-created store. `readData()` remains the render-only read API.

Remove preloading from the internal render-dispatcher protocol. Store methods preserve existing loading, retention, invalidation, and refresh behavior. After an await, use a transition's `update` callback when transition priority is required.

### Preserve fallbacks and finish failed Suspense responses

Cancel nested work in discarded primary content so server errors cannot leave
streaming or prerender responses waiting on unreachable suspended tasks. Keep
suspended fallback work alive so error recovery renders the intended fallback.

### Remove redundant data store partitions

Remove `partition` from `createDataStore` and `dataPartition` from client and server renderer options. Each store already owns an isolated cache, so the fixed key prefix provided no additional isolation. Remove these options from callers; include tenant identity in resource keys when one store holds data for multiple tenants. SSR hydration entries remain unchanged.

### Remove staged content from failed Suspense boundaries

Remove already-streamed staging containers when a boundary fails, including
nested discarded boundaries, before retrying hydration. Preserve fallback
staging and ignore delayed reveals for removed containers.

### Simplify font assets and binding types

Make `font()` shorthand for a font `PreloadResource`, preserving its anonymous cross-origin default. Remove `FontResource` and the separate `font` descriptor and Payload asset kind; use `preload` with `as: "font"` instead. Update clients and servers together when using Payload.

Remove the redundant `BindCallback` type alias. Use `Bind` for callbacks and `Binding` for the full bind-prop representation.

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

## @bgub/fig-server@2.0.0

### Simplify render and data ownership

Use controller identity to retire superseded actions and transitions, and keep each pending data load with its controller in one record. Consolidate speculative data dependencies into one read map while preserving thrown-read subscriptions and releasing value snapshots at commit. Server reads skip client dependency bookkeeping.

Process root and component queues through one operation with explicit fiber ownership. Invalidate each inconsistent component once when checking data and external-store snapshots.

## @bgub/fig-server@1.0.0

### Preserve Activity boundaries through Payload

Server components can return Activity boundaries whose modes, keys, and nested children survive Payload decoding. Hidden content remains hidden during subsequent HTML and client rendering.

### Explicit async transition ownership

Transition callbacks now receive `(signal, update)`. Wrap post-await updates in `update(() => ...)` to schedule them in the original transition and restore its data store. Pending async callbacks no longer capture unrelated updates. Update handles become inert on callback settlement or cancellation. Action result scheduling remains automatic; arbitrary post-await setters have ordinary priority. Router history loading no longer opens a long-lived transition scope.

The `update` callback's type rejects promise and thenable return values to catch accidental async callbacks before runtime.

Migration: transition and action signals now abort on every settlement, including successful completion. Abort listeners perform lifetime cleanup; `signal.aborted` alone does not identify cancellation or failure. Successful action results still commit, and `isPending` may remain true after the signal retires while rendering waits to commit.

## @bgub/fig-server@0.1.1

### Document every JSR entrypoint and exported symbol

All Fig packages now publish module documentation for every JSR entrypoint and
API documentation for their exported symbols. This makes the generated JSR
reference complete and improves package discovery and quality scores.

## @bgub/fig-server@0.1.0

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

### Publish metadata only with its visible owner

Title and meta resources now travel through Payload as owner-bound
declarations and update the document only when their decoded tree commits.
Pending or superseded refreshes keep the previous metadata visible.

Streaming HTML now treats Suspense fallbacks as metadata owners and reconciles
the completed visible metadata snapshot in the boundary reveal operation.
Partial segments and failed or abandoned primary work cannot mutate the head.

The obsolete `onAssetError` option and its asset-diagnostic types are removed:
late metadata is delivered with its owner instead of being dropped.

### Further simplify HTML server rendering

HTML server rendering now removes unreachable child cases, normalizes host
names once, centralizes request cleanup and document-head asset ordering, and
avoids document-result forwarding closures. Rendered output and streaming,
Suspense, abort, backpressure, asset, and hydration behavior are unchanged.

### Initial alpha release

First public alpha release of Fig.

### `isValidElement` has a single home on the main entry

`isValidElement` was the one runtime export with two homes: the app-facing
main entry and `@bgub/fig/internal` (grouped with the other `$$typeof`
brand predicates). It is now exported only from `@bgub/fig`; the renderer
and server packages import it from there. The internal-only predicates
(`isSuspense`, `isPortal`, ...) are unchanged.

### Serialize preload headers on demand

Server rendering now retains a lightweight value snapshot of shell preload
resources and serializes their HTTP `Link` values only when
`getPreloadHeader()` is used.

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

### Rename the payload decoding API to `createPayloadConsumer`

`createPayloadResponse` is now `createPayloadConsumer`, and the returned
object is a `PayloadConsumer` (options: `PayloadConsumerOptions`). The old
name described the object as a response when it is the long-lived decoding
end of the payload wire: it ingests many HTTP responses over its lifetime,
holds decode caches and boundary state, and re-renders a bound root.

The standalone `fetchPayload(response, input, options?)` function is now a
method: `consumer.fetch(input, options?)`. Behavior is unchanged — it sends
the consumer codec in `Accept`, sends `refreshBoundary` via
`PAYLOAD_BOUNDARY_HEADER`, rejects non-2xx with `PayloadFetchError`, and
resolves after the body is fully ingested.

Both changes are breaking renames with no compatibility aliases; migrate by
renaming call sites.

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

### `renderToPayloadStream` cancels through its signal only

The payload render result no longer carries an `abort()` method; it is
`{ stream, allReady, contentType }`. Cancellation is signal-only, matching
the payload decoder: pass `signal` in the render options (or cancel the
stream) to abort a hung payload render and reject `allReady`. The HTML
renderer keeps its `abort()` method, whose semantics are genuinely distinct
there (it delivers client-render ops for pending boundaries to a live
consumer); on the payload side it was a third spelling of the same
cancellation.

### Prioritize render-blocking document assets

Full-document rendering now emits parser- and security-sensitive metadata,
connection hints, critical font and image preloads, and stylesheets before
ordinary metadata and lower-priority JavaScript hints. TanStack Router matches
also register authored links and manifest stylesheets before their generated
module preloads, so render-blocking CSS begins loading earlier without changing
stylesheet order.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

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

### Reduce server flush garbage collection

Server streaming now accumulates each flush pass in one string instead of an
array that must be flattened before encoding. This shortens the lifetime of
serialized response data and substantially reduces garbage-collection pauses
without changing stream chunk boundaries or rendered HTML.

### Reduce server HTML escaping work

Server rendering now skips replacement work for text and attribute values that
do not contain HTML-special characters and reuses replacement callbacks for
values that require escaping. Rendered markup and escaping behavior are
unchanged.

### Release server-rendered chunks after flushing

Server rendering now releases a segment's serialized fragments as soon as
they are flushed, reducing retained memory for large responses.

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

### Batch server-rendered opening tags

Server HTML rendering now serializes each host opening tag and its attributes
into one segment chunk. Attribute-heavy trees avoid per-attribute segment and
flush-buffer entries while preserving byte-identical HTML output.

### Expose render-discovered assets as response preload headers

Server stream results now provide a bounded, deduplicated HTTP `Link` value for
preconnects, fonts, stylesheets, explicit preloads, and module preloads
discovered before the shell becomes ready. Filters let adapters exclude asset
URLs that are unsafe for a shared cache.

The TanStack Start renderer can opt into merging that shell snapshot with the
response's existing `Link` header before constructing the streamed response.
Assets discovered after the shell continue to arrive through HTML streaming.

### Simplify server rendering internals

Payload rendering now serializes child arrays and asset resources directly
into their destination buffers, while shared server paths avoid transient
metadata, callback, and dispatcher allocations. Public rendering behavior and
wire formats are unchanged.

### Simplify Payload rendering and decoding

Payload now keeps client-reference identity and delivery state together,
encapsulates server asset deduplication and wire lowering, and removes
redundant request, graph, and chunk bookkeeping. The public API, wire values,
streaming, asset gating, cancellation, and error behavior are unchanged.

### Simplify server rendering state

Server rendering now avoids duplicate completion and task-ownership state,
reuses static callbacks and protocol source, and emits assets without several
temporary arrays and wrapper objects. Rendered HTML, payload rows, streaming,
Suspense, abort, and backpressure behavior are unchanged.

### Simplify HTML server-rendering state

HTML server rendering now resumes suspended tasks from their existing render
frames and derives pending work and scheduling from its task collections. This
removes duplicated state and allocation while preserving streamed HTML,
Suspense, abort, backpressure, asset, and hydration behavior.

### Streaming HTML and payload respect consumer backpressure

Server render streams — HTML and payload — now carry a byte-length queuing
strategy with a new `highWaterMark` option (default 65536 bytes). When the
stream's internal queue reaches the mark, completed Suspense content waits in
segment form (HTML) or encoded rows wait queued (payload) and flush through
the stream's pull handler as the consumer reads, so a slow connection no
longer buffers the entire remaining document in memory.
Rendering itself never pauses, and `shellReady`/`headReady`/`allReady` still
settle on task completion regardless of consumer pace. Gating sits between
boundary flushes, so every chunk still ends on complete markup. As a side
effect, boundaries that settle while the flow is blocked coalesce into a
single staged piece with one reveal op instead of partial fills.

Cancelling the stream mid-render (`reader.cancel()`) now aborts the render
cleanly instead of throwing from an enqueue into the cancelled stream.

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

## @bgub/fig-server@0.1.0-alpha.7

### Further simplify HTML server rendering

HTML server rendering now removes unreachable child cases, normalizes host
names once, centralizes request cleanup and document-head asset ordering, and
avoids document-result forwarding closures. Rendered output and streaming,
Suspense, abort, backpressure, asset, and hydration behavior are unchanged.

### Serialize preload headers on demand

Server rendering now retains a lightweight value snapshot of shell preload
resources and serializes their HTTP `Link` values only when
`getPreloadHeader()` is used.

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

### Reduce server flush garbage collection

Server streaming now accumulates each flush pass in one string instead of an
array that must be flattened before encoding. This shortens the lifetime of
serialized response data and substantially reduces garbage-collection pauses
without changing stream chunk boundaries or rendered HTML.

### Reduce server HTML escaping work

Server rendering now skips replacement work for text and attribute values that
do not contain HTML-special characters and reuses replacement callbacks for
values that require escaping. Rendered markup and escaping behavior are
unchanged.

### Release server-rendered chunks after flushing

Server rendering now releases a segment's serialized fragments as soon as
they are flushed, reducing retained memory for large responses.

### Simplify server rendering internals

Payload rendering now serializes child arrays and asset resources directly
into their destination buffers, while shared server paths avoid transient
metadata, callback, and dispatcher allocations. Public rendering behavior and
wire formats are unchanged.

### Simplify Payload rendering and decoding

Payload now keeps client-reference identity and delivery state together,
encapsulates server asset deduplication and wire lowering, and removes
redundant request, graph, and chunk bookkeeping. The public API, wire values,
streaming, asset gating, cancellation, and error behavior are unchanged.

### Simplify server rendering state

Server rendering now avoids duplicate completion and task-ownership state,
reuses static callbacks and protocol source, and emits assets without several
temporary arrays and wrapper objects. Rendered HTML, payload rows, streaming,
Suspense, abort, and backpressure behavior are unchanged.

### Simplify HTML server-rendering state

HTML server rendering now resumes suspended tasks from their existing render
frames and derives pending work and scheduling from its task collections. This
removes duplicated state and allocation while preserving streamed HTML,
Suspense, abort, backpressure, asset, and hydration behavior.

## @bgub/fig-server@0.1.0-alpha.6

### Reduce server-render and TanStack Start overhead

Server rendering now avoids redundant child normalization, component-stack,
and asset-classification work. Route assets are normalized lazily, payload
markers are injected without decoding and re-encoding HTML bytes, and
successful stream cancellation propagates directly through the existing Web
stream chain.

## @bgub/fig-server@0.1.0-alpha.3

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

## @bgub/fig-server@0.1.0-alpha.2

### Preload eligible host images during server rendering

HTML and Payload rendering now derive image preload assets from eager `<img>`
hosts. The hints share Fig's existing asset registry, dedupe against explicit
preloads, preserve responsive `srcset` and `sizes` selection, and arrive before
the content that depends on them.

The first ten distinct images receive early shell delivery without being
forced to high browser priority. Lazy, explicitly low-priority, data-URL,
`<picture>`, and `<noscript>` images remain untouched.

## @bgub/fig-server@0.1.0-alpha.1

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

### Publish metadata only with its visible owner

Title and meta resources now travel through Payload as owner-bound
declarations and update the document only when their decoded tree commits.
Pending or superseded refreshes keep the previous metadata visible.

Streaming HTML now treats Suspense fallbacks as metadata owners and reconciles
the completed visible metadata snapshot in the boundary reveal operation.
Partial segments and failed or abandoned primary work cannot mutate the head.

The obsolete `onAssetError` option and its asset-diagnostic types are removed:
late metadata is delivered with its owner instead of being dropped.

### `isValidElement` has a single home on the main entry

`isValidElement` was the one runtime export with two homes: the app-facing
main entry and `@bgub/fig/internal` (grouped with the other `$$typeof`
brand predicates). It is now exported only from `@bgub/fig`; the renderer
and server packages import it from there. The internal-only predicates
(`isSuspense`, `isPortal`, ...) are unchanged.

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

### Rename the payload decoding API to `createPayloadConsumer`

`createPayloadResponse` is now `createPayloadConsumer`, and the returned
object is a `PayloadConsumer` (options: `PayloadConsumerOptions`). The old
name described the object as a response when it is the long-lived decoding
end of the payload wire: it ingests many HTTP responses over its lifetime,
holds decode caches and boundary state, and re-renders a bound root.

The standalone `fetchPayload(response, input, options?)` function is now a
method: `consumer.fetch(input, options?)`. Behavior is unchanged — it sends
the consumer codec in `Accept`, sends `refreshBoundary` via
`PAYLOAD_BOUNDARY_HEADER`, rejects non-2xx with `PayloadFetchError`, and
resolves after the body is fully ingested.

Both changes are breaking renames with no compatibility aliases; migrate by
renaming call sites.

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

### `renderToPayloadStream` cancels through its signal only

The payload render result no longer carries an `abort()` method; it is
`{ stream, allReady, contentType }`. Cancellation is signal-only, matching
the payload decoder: pass `signal` in the render options (or cancel the
stream) to abort a hung payload render and reject `allReady`. The HTML
renderer keeps its `abort()` method, whose semantics are genuinely distinct
there (it delivers client-render ops for pending boundaries to a live
consumer); on the payload side it was a third spelling of the same
cancellation.

### Prioritize render-blocking document assets

Full-document rendering now emits parser- and security-sensitive metadata,
connection hints, critical font and image preloads, and stylesheets before
ordinary metadata and lower-priority JavaScript hints. TanStack Router matches
also register authored links and manifest stylesheets before their generated
module preloads, so render-blocking CSS begins loading earlier without changing
stylesheet order.

### Promise-valued children render through Suspense

`FigNode` now accepts promises of nodes. Promise children occupy distinct,
host-transparent child slots, suspend through the nearest `Suspense`, and route
rejections or invalid resolved children through normal error handling.

HTML rendering retains exact promise children as independent streaming tasks,
while Payload uses node-validated promise rows that decode to the same child
shape. Payload-rendered async components are invoked once and retain their
component-scoped assets on the outlined row.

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

### Batch server-rendered opening tags

Server HTML rendering now serializes each host opening tag and its attributes
into one segment chunk. Attribute-heavy trees avoid per-attribute segment and
flush-buffer entries while preserving byte-identical HTML output.

### Expose render-discovered assets as response preload headers

Server stream results now provide a bounded, deduplicated HTTP `Link` value for
preconnects, fonts, stylesheets, explicit preloads, and module preloads
discovered before the shell becomes ready. Filters let adapters exclude asset
URLs that are unsafe for a shared cache.

The TanStack Start renderer can opt into merging that shell snapshot with the
response's existing `Link` header before constructing the streamed response.
Assets discovered after the shell continue to arrive through HTML streaming.

### Streaming HTML and payload respect consumer backpressure

Server render streams — HTML and payload — now carry a byte-length queuing
strategy with a new `highWaterMark` option (default 65536 bytes). When the
stream's internal queue reaches the mark, completed Suspense content waits in
segment form (HTML) or encoded rows wait queued (payload) and flush through
the stream's pull handler as the consumer reads, so a slow connection no
longer buffers the entire remaining document in memory.
Rendering itself never pauses, and `shellReady`/`headReady`/`allReady` still
settle on task completion regardless of consumer pace. Gating sits between
boundary flushes, so every chunk still ends on complete markup. As a side
effect, boundaries that settle while the flow is blocked coalesce into a
single staged piece with one reveal op instead of partial fills.

Cancelling the stream mid-render (`reader.cancel()`) now aborts the render
cleanly instead of throwing from an enqueue into the cancelled stream.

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

### Bound stalled view-transition waits

Transition-eligible commits and annotated streaming reveals now wait at most 60
seconds for a previous browser View Transition. If its completion promise never
settles, Fig releases the document mutex and proceeds with the latest work
instead of parking it forever.

## @bgub/fig-server@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of Fig.
