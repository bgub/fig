## @bgub/fig-dom@2.4.1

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

### Faster text updates

- Update an element's single text node in place instead of replacing it via `textContent`.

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

## @bgub/fig-dom@2.4.0

### Suspended updates with a deferred value

- Fix rendering forever when an urgent and a normal update both suspended without a `Suspense` boundary and a component used `useDeferredValue`.

### Hidden Activity next to suspended content

- Fix a hidden `Activity` that behaved as if it were visible after its `Suspense` boundary waited on first load. Its components subscribed to external stores, and their stable events received a live signal.
- Fix the development crash that emptied the page the next time such an `Activity` rendered.
- Fix an element that lost its children when it was first shown, if an earlier attempt that suspended had rendered it with `unsafeHTML`.
- Fix urgent updates that arrived late in an `Activity` that became visible while another one around it was still hidden.

### Embedded content loading twice

- Fix `iframe`, `object`, `embed`, `img` and `video` elements in server HTML loading a second time when they hydrated. Hydration no longer writes attributes that already have the right value.

### Windows line breaks in server-rendered text

- Fix a hydration mismatch, and a full client render, when text contained a carriage return (`\r\n`), as text submitted from a `<textarea>` does. Browsers turn a raw carriage return in HTML into a line feed, so the server now escapes it.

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

## @bgub/fig-dom@2.3.2

### Block JavaScript URLs in host attributes

Fig now replaces `javascript:` URLs in `href`, `src`, `action`, `formaction`, and `xlink:href` with a URL that throws when used. This applies to client mounts, updates, and server-rendered HTML.

### Restore controlled inputs after ignored edits

Text inputs, textareas, checkboxes, radio groups, and selects now return to their committed values when an event handler leaves state unchanged. Accepted text edits keep the caret in place.

### Preserve streamed Suspense insertion context and retire orphaned segments

- Track WHATWG HTML parser insertion context (`table`, `tbody`/`thead`/`tfoot`, `tr`, `colgroup`, `svg`, `math`, MathML text integration points, and SVG/MathML HTML integration points) on server segments so streamed Suspense boundaries and partial segments parse in the right namespace and table insertion mode.
- Close implicit `<tbody>`/`<colgroup>` containers around `<table>`-direct Suspense boundary markers so bare `<tr>`/`<col>` children cannot swallow boundary comments.
- Clean up outer staging wrappers (`<table hidden>`, `<math>`) on reveal, partial fill, and error cleanup, and remove orphaned staged segments without starting view transitions or updating metadata when a pending boundary or placeholder was already removed on the client.
- Clear `__figRetry` hooks when dehydrated Suspense boundaries commit or are removed, and align `fig-dom`'s element namespace resolution with WHATWG SVG/MathML integration points.

### Hide server content while Suspense hydrates

Hiding an Activity now immediately hides server-rendered Suspense content inside it. Siblings outside the boundary stay visible and keep their DOM nodes.

### Preserve input values when constraints change

Fig now sets the input type and constraints before applying form state on mount and update. A range input can receive a larger value and maximum together without clipping the value to the old maximum.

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

### Align SSR style serialization with DOM rendering

Server rendering now ignores numeric and bigint style values and warns in development, just like the DOM renderer. Server rendering and hydration agree on CSS names for `cssFloat` and vendor-prefixed properties.

### Fix out-of-sync state after a Suspense boundary falls back

- Components inside a Suspense boundary no longer reveal one update behind the rest of the page. This happened when the boundary suspended before rendering them and another update of the same priority arrived during that render.

## @bgub/fig-dom@2.3.0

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

### Fix shared portal targets and headless widget updates

- Nested portals can share a target such as `document.body`. Events follow each child's logical ancestors once in each phase.
- Menubar triggers can read the bar and menu from separate context providers without causing a render loop.
- Controlled Number Field edits snap and clamp before blur validation even when input and blur occur in the same task.

### Simplify reconciler, data-store, and hydration internals

- Simplify Suspense capture, commit-phase flag gating, hydration scope ownership, lane selection, and root-scoped hidden-boundary tracking in `@bgub/fig-reconciler`, and thread the active root directly through render and hook paths for O(1) root lookup on deep trees.
- Preserve already-hydrated root DOM when recovering from an Activity hydration mismatch, reactivate selective hydration listeners before bindings run on Activity reveal, and track and merge colliding suspended data holds per lane without leaking across parked transition commits.
- Centralize data-resource settlement transitions and single-pass subscription diffs in `@bgub/fig`, allow data-store handle methods to be destructured safely, harden reentrant `equals` and aborted dependent-lookup edge cases, and unify transition settlement observation.
- Support selective hydration listener reactivation in `@bgub/fig-dom`.

### Add `useOptimistic`

- Use `useOptimistic(value)` to show a temporary value during a transition or action. Its setter accepts a value or an updater, just like `useState`.
- Fig replays optimistic updates over new values, keeps them visible during preserved Suspense retries, and removes them when the owning transition commits or is cancelled.
- HTML rendering returns the supplied value. Payload rendering rejects the hook in development. DevTools reports the displayed value and Fig Refresh recognizes the hook.

## @bgub/fig-dom@2.2.3

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-dom@2.2.2

### Fix ancestor-portal event deduplication and delegated handler error isolation

- DOM events are no longer dispatched twice when a portal target contains its own Fig root.
- Delegated event handler errors now report globally via `reportError` (matching native listener semantics) without interrupting remaining listeners or aborting event replay.

### Preserve async context across Suspense retries

Keep HTML and Payload retries in their originating request context when custom
thenables settle inside a different request. Client root pings and committed
boundary retries also preserve the context where their listeners were attached,
so scheduling retains the originating interaction attribution.

Retry notifications now pass through a native promise reaction, including for
synchronously notifying thenables. Fulfillment and rejection each wake a listener
at most once without adopting the settlement value.

## @bgub/fig-dom@2.2.0

### Stream transfer dependencies after the reveal

Streamed Suspense data now sends a read's `transfer` dependencies after the boundary's reveal instead of ahead of it, so their size no longer delays the reveal. A marker for each key goes ahead of the reveal. The browser holds a load of a marked key until the key's form arrives, and the form seeds that load as `transferred`. If the document finishes loading without the form, the load runs without one. A seeded TanStack DB collection therefore still imports its rows and sync metadata before its sync starts. Shell reads, `getData()`, and Payload data rows are unchanged.

A direct reader in another boundary can receive a queued dependency form without waiting for the original boundary to finish. Queued forms also remain available to `takeData()`, and each form is delivered only once.

## @bgub/fig-dom@2.1.0

### Add intentional browser-only rendering

Components can call `readBrowser(reason?)` to leave their nearest server-rendered
Suspense boundary in its fallback state and render normally during hydration.
Server renderers can observe these intentional fallbacks through
`onBrowserBailout` without treating them as server or recoverable errors.

### Retain bindings through error cleanup

Keep every retained binding reachable during updates so error teardown aborts
all live binding signals even when an earlier callback or host binding throws.

### Initialize hoisted assets at commit

Keep shared hoisted assets unchanged during suspended renders. Acquire from the latest retry props at commit, preserving existing delivery-asset definitions and deduplicating assets inserted while rendering was suspended.

Hoisted host acquisition now owns initial props and text; generic host initialization no longer writes to potentially shared instances.

Keep declared client binds and event listeners when adopting an existing server or payload asset, without rewriting its live attributes or attaching callbacks from suspended work.

Index existing head assets to avoid repeated full scans when acquiring distinct assets, while preserving discovery of same-turn external DOM changes.

### Make host bindings opaque

Make the new `HostBinding<T>` API opaque before its first release. Create host
bindings through `hostBinding()`; ownership, mixin slots, and update callbacks
are private implementation details. Reject structural lookalikes while preserving
element typing, binding composition, and committed lifetime behavior.

### Remove redundant data store partitions

Remove `partition` from `createDataStore` and `dataPartition` from client and server renderer options. Each store already owns an isolated cache, so the fixed key prefix provided no additional isolation. Remove these options from callers; include tenant identity in resource keys when one store holds data for multiple tenants. SSR hydration entries remain unchanged.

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

## @bgub/fig-dom@2.0.0

### Keep binding errors and hydration requests attached to the right commit

Attribute deferred binding errors to the declaring asset owner when multiple components share a hoisted element. Preserve ownership through metadata winner changes as well as asset acquisition and updates.

Queue event-triggered hydration until an active commit finishes instead of re-entering its render attempt. Bind and layout callbacks can focus or click a dehydrated boundary without corrupting the commit; queued replayable events still dispatch once after hydration.

### Apply host properties before updating bindings

Run callback and host bindings after the host's attributes and form properties
have been applied. Widgets now follow form reassociation through later mixins,
removing the old form's reset listener and registering with the new form.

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

### Finish pending captures before synchronous work

Allow explicit `flushSync` and unmount to interrupt pending View Transition captures. Preserve animations through automatically scheduled synchronous work, including before-paint repairs and external-store notifications, by retaining capture ownership until readiness. Validate pending mutations, restore author styles before urgent work, suppress interrupted transition callbacks, and ignore late browser callbacks.

Automatically cancel captures whose mutation was rejected as stale or failed. Release the document animation lock and wake existing client and streamed-reveal waiters without waiting for the discarded animation, so transition-priority retries can publish promptly even when native cancellation is unavailable or throws.

Custom commit coordinators and View Transition host adapters must return `{ interrupt() }` instead of `"deferred"`. The operation must synchronously finish or reject the pending mutation, restore temporary host state, and release capture. Return `"committed"` only when both mutation and capture restoration have completed.

View Transition host adapters receive `cancelTransition: true` when no candidate was published. Skip the entire native animation and release capture in that case; `canceledNames` and `cancelRootSnapshot` alone only suppress individual snapshots.

Bind DOM pseudo-element handles to the transition signal. Cancel animations created through those handles at completion and reject expired handles, preventing filled animations or saved handles from affecting later transitions with the same surface names. Surface host adapters receive the lifetime signal as a fourth `createSurface` argument.

### Preserve focus across DOM commits

Add an optional synchronous `HostConfig.commitMutation` scope and a named `HostCommitActivation<Instance>` type for its returned activation callback. Fig DOM captures focus before host mutations and restores surviving focus afterward, then activates binding callbacks against the published tree before component `useBeforePaint` callbacks choose their final focus policy. Binds can focus, select, or blur without restoration overwriting their choices. Native event and custom-element callbacks may be overridden before restoration finishes; native events continue to dispatch normally. Restoration is bounded to one selection repair followed by one explicit focus attempt, including when selection repair itself fires a listener that redirects focus.

Use atomic native moves when nodes share a shadow-including root to preserve browser-managed state, including native dialog/popover membership. Ordinary insertion remains the fallback. Removed or hidden elements are not restored, and focus restoration does not request scrolling.

### Preserve text selection across DOM commits

Capture input, textarea, and DOM selection once before mutations and restore surviving boundaries and direction before `useBeforePaint`. Child boundaries follow surviving children instead of stale indices, so sibling edits preserve the selected text and caret position. Cover accessible shadow roots, multi-node moves, and focused descendants of editing hosts. Skip removed or reordered boundaries that no longer define a valid range, and clamp shortened text offsets. Component layout policy runs after preservation, replacing per-move callback-intent heuristics with explicit commit ordering.

### Keep native widget changes in step with input

Run native toggle, dialog dismissal, form reset, and pointer/touch cancellation events at discrete priority. This prevents a dismissed popover from reopening with stale state and closing another popup opened by the next click.

## @bgub/fig-dom@0.1.2

### Ignore temporary view transition styles during hydration

Hydration diagnostics no longer report inline view transition declarations
that match a streamed surface's `data-fig-vt-*` annotations, including the
otherwise capture-only `style` attribute. Unrelated authored server styles on
the same element continue to produce the normal diagnostic.

## @bgub/fig-dom@0.1.1

### Document every JSR entrypoint and exported symbol

All Fig packages now publish module documentation for every JSR entrypoint and
API documentation for their exported symbols. This makes the generated JSR
reference complete and improves package discovery and quality scores.

## @bgub/fig-dom@0.1.0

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

### Restore shadowed document metadata when its winner leaves

Client title and meta entries now keep stable per-fiber ownership claims. The
latest acquired live claim controls the single canonical DOM element; updates
to shadowed claims stay dormant, and removing the winner immediately restores
the latest remaining value.

Hoisted host and declarative asset lifecycle callbacks receive an opaque,
stable `AssetResourceOwner`. Hoisted updates own the complete canonical host
update, including text, so a shadowed fiber cannot overwrite registry state.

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

### Make `configureDomRefreshScheduler` internal

The `@bgub/fig-dom/refresh` subpath now exports only `scheduleRefresh`
and the `RefreshFamily`/`RefreshUpdate` types. The wiring setter was
called by exactly one place — fig-dom's own renderer, as a module side
effect — and HMR runtimes only ever needed `scheduleRefresh`. The
before-main-entry update buffering is unchanged and keeps living in a
single shared module, so pre-evaluation refreshes still replay once the
renderer configures itself.

### Attach beforetoggle listeners directly

`beforetoggle` does not bubble, so `on("beforetoggle", ...)` was attached as a
delegated root listener and never fired for a popover or a dialog. It now
attaches to its element like the other non-bubbling events, `toggle` included.

### Preserve stopped propagation on read-only DOM events

Logical propagation stops now call the restored native `stopPropagation()`
method instead of assigning `cancelBubble`, which can be read-only in DOM
implementations.

### Split fig-dom's oversized modules into focused ones

Internal restructuring with no API or behavior change. The host config and
renderer wiring move out of the package entry into `renderer.ts`; form
control value/checked/select handling, style application, the `on()` event
descriptor, and the propagation-state patching each get their own module.
Event slot attachment state is now a discriminated union instead of four
nullable fields.

### Serialized components move to the data-resource model

Serialized trees are now ordinary data resources: servers return plain
Payload streams, and clients consume them through keyed `dataResource`
instances with `payloadDataLoader`. Refresh is `refreshData`, navigation can
select a new key, and back/forward navigations reuse cached entries. Commits
wait for the incoming Payload, island modules, and stylesheet gates.

Supporting API additions: `payloadDataLoader` accepts a `prepareAssets`
override (defaults to `insertAssetResources`), and `decodePayloadStream`
accepts an `onClientReference` observer for reference metadata.

### Diagnose hoisted resource declassification

Development now throws when an update would turn a permanently hoisted host
fiber into an ordinary in-tree element, naming the affected asset and
explaining that changing placement requires a different Fig element key.
Production ignores the update instead of mutating a shared delivery asset or
overwriting the owner's last valid title or metadata claim.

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

### Trim DOM renderer hot-path work

The DOM renderer now avoids transient collections while diffing host props,
updating event descriptors, and scanning document assets. Event routing keeps
root state in one container record, stores less per-listener metadata, and
builds dispatch paths in place. Host configuration callbacks whose signatures
already match now connect directly instead of paying forwarding closures.

Controlled single-select elements also keep their scalar value without
allocating a one-entry `Set`; multi-select values retain set lookup behavior.
These changes preserve the public API while reducing the production entry
bundle and allocation pressure during mount, update, dispatch, and teardown.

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

### Make DOM View Transitions explicitly optional

`enableViewTransitions()` from `@bgub/fig-dom/view-transitions` explicitly
activates native DOM View Transitions, including after roots exist. Applications
that omit the optional entry exclude both the reconciler planner and browser
adapter from their bundles.

Renderer authors can install the optional View Transition planner through the
new single-owner commit-coordinator seam. Coordinator types preserve the host's
container and instance identities, while a private type-only contract keeps the
planner's fiber and root views aligned with the reconciler.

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

### Move `act` to `@bgub/fig-reconciler/test-utils`

`act` is testing infrastructure, not renderer construction, so it moves
off the main entry onto a `./test-utils` subpath — the same shape as
`@bgub/fig-dom/test-utils`. DOM tests keep importing `act` from
`@bgub/fig-dom/test-utils`; renderer tests now import it from
`@bgub/fig-reconciler/test-utils`. Behavior is unchanged; the subpath
shares the scheduler instance with the main entry.

### Reduce asset serialization allocations

Asset resources now build their canonical host props directly. Server rendering
fills its owned props object in place instead of creating attribute tuples,
filtering them, converting them with `Object.fromEntries`, and cloning again to
append a nonce. Client insertion uses the same canonical props without changing
the generated elements or server HTML.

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

### Renderers now install their reconciler implementation

Fig DOM and Fast Refresh now depend on their exact reconciler version directly.
Applications no longer need to install `@bgub/fig-reconciler` alongside Fig DOM;
the reconciler remains a direct dependency only for custom-renderer authors.

Fast Refresh connects to Fig DOM through a renderer-owned adapter, ensuring its
family resolver and scheduled updates always reach the same reconciler instance
even when development tooling resolves through a separate package graph.

### Avoid false selected-option hydration warnings

Hydrating a select now recognizes the `selected` attributes synthesized by
server rendering from the select's value. Genuine mismatched selected options
still produce a development warning, and uncontrolled selects continue to
preserve user changes made before hydration.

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

## @bgub/fig-dom@0.1.0-alpha.7

### Attach beforetoggle listeners directly

`beforetoggle` does not bubble, so `on("beforetoggle", ...)` was attached as a
delegated root listener and never fired for a popover or a dialog. It now
attaches to its element like the other non-bubbling events, `toggle` included.

### Preserve stopped propagation on read-only DOM events

Logical propagation stops now call the restored native `stopPropagation()`
method instead of assigning `cancelBubble`, which can be read-only in DOM
implementations.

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

## @bgub/fig-dom@0.1.0-alpha.5

### Avoid false selected-option hydration warnings

Hydrating a select now recognizes the `selected` attributes synthesized by
server rendering from the select's value. Genuine mismatched selected options
still produce a development warning, and uncontrolled selects continue to
preserve user changes made before hydration.

## @bgub/fig-dom@0.1.0-alpha.3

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

## @bgub/fig-dom@0.1.0-alpha.2

### Keep empty children and document assets hydration-safe

Empty string children now normalize away on both the server and client, so a
rendered empty token cannot force hydration to recover the root.

When full-document hydration does recover, declarative stylesheets, titles,
and metadata now acquire against the replacement head instead of disappearing
with the server document.

## @bgub/fig-dom@0.1.0-alpha.1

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

### Recover full-document Suspense hydration mismatches

Full-document hydration now escalates a mismatch inside the document-level
Suspense boundary to root recovery, preserves the document doctype, and
rebuilds the document without reusing cleared insertion anchors.

### Make `configureDomRefreshScheduler` internal

The `@bgub/fig-dom/refresh` subpath now exports only `scheduleRefresh`
and the `RefreshFamily`/`RefreshUpdate` types. The wiring setter was
called by exactly one place — fig-dom's own renderer, as a module side
effect — and HMR runtimes only ever needed `scheduleRefresh`. The
before-main-entry update buffering is unchanged and keeps living in a
single shared module, so pre-evaluation refreshes still replay once the
renderer configures itself.

### Split fig-dom's oversized modules into focused ones

Internal restructuring with no API or behavior change. The host config and
renderer wiring move out of the package entry into `renderer.ts`; form
control value/checked/select handling, style application, the `on()` event
descriptor, and the propagation-state patching each get their own module.
Event slot attachment state is now a discriminated union instead of four
nullable fields.

### Serialized components move to the data-resource model

Serialized trees are now ordinary data resources: servers return plain
Payload streams, and clients consume them through keyed `dataResource`
instances with `payloadDataLoader`. Refresh is `refreshData`, navigation can
select a new key, and back/forward navigations reuse cached entries. Commits
wait for the incoming Payload, island modules, and stylesheet gates.

Supporting API additions: `payloadDataLoader` accepts a `prepareAssets`
override (defaults to `insertAssetResources`), and `decodePayloadStream`
accepts an `onClientReference` observer for reference metadata.

### Diagnose hoisted resource declassification

Development now throws when an update would turn a permanently hoisted host
fiber into an ordinary in-tree element, naming the affected asset and
explaining that changing placement requires a different Fig element key.
Production ignores the update instead of mutating a shared delivery asset or
overwriting the owner's last valid title or metadata claim.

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

### Trim DOM renderer hot-path work

The DOM renderer now avoids transient collections while diffing host props,
updating event descriptors, and scanning document assets. Event routing keeps
root state in one container record, stores less per-listener metadata, and
builds dispatch paths in place. Host configuration callbacks whose signatures
already match now connect directly instead of paying forwarding closures.

Controlled single-select elements also keep their scalar value without
allocating a one-entry `Set`; multi-select values retain set lookup behavior.
These changes preserve the public API while reducing the production entry
bundle and allocation pressure during mount, update, dispatch, and teardown.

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

### Make DOM View Transitions explicitly optional

`enableViewTransitions()` from `@bgub/fig-dom/view-transitions` explicitly
activates native DOM View Transitions, including after roots exist. Applications
that omit the optional entry exclude both the reconciler planner and browser
adapter from their bundles.

Renderer authors can install the optional View Transition planner through the
new single-owner commit-coordinator seam. Coordinator types preserve the host's
container and instance identities, while a private type-only contract keeps the
planner's fiber and root views aligned with the reconciler.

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

### Move `act` to `@bgub/fig-reconciler/test-utils`

`act` is testing infrastructure, not renderer construction, so it moves
off the main entry onto a `./test-utils` subpath — the same shape as
`@bgub/fig-dom/test-utils`. DOM tests keep importing `act` from
`@bgub/fig-dom/test-utils`; renderer tests now import it from
`@bgub/fig-reconciler/test-utils`. Behavior is unchanged; the subpath
shares the scheduler instance with the main entry.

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

## @bgub/fig-dom@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of Fig.

# Changelog
