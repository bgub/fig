# Payload

Status: stable API; wire encoding internal

Payload is Fig's server-component data format. A server renders a component tree into streamed rows; a client decodes those rows back into renderable Fig elements.

It is called **Payload**, never RSC or Flight. Those are React formats and brands.

Payload is a format, not an application architecture. Endpoints, caching, refresh policy, and hydration timing belong to frameworks and [data resources](./data.md).

The common browser flow is:

1. A server endpoint calls `renderToPayloadStream(<Profile />)`.
2. A Payload component loader obtains that stream.
3. `createPayloadComponent` decodes it into a `FigNode` value backed by the data store.
4. The application renders the Payload component normally.
5. Refreshing the component requests and decodes a replacement tree.

Payload itself only defines steps 1 and 3. The data layer and framework own the rest.

## Trust Boundary

Payload is active application content, not an untrusted data format. Decode a stream only when its producer is trusted to provide the application's HTML and JavaScript. The Payload content type selects and validates the codec; it does not establish the stream's authenticity or authority.

Ordinary data resources never inspect a response's content type or decode it as Payload. A data endpoint returning Payload bytes therefore cannot become executable merely because it uses the same data store. Payload decoding begins only through `createPayloadComponent` or an explicit `decodePayloadStream` call.

Decoder authority comes from callbacks supplied by application code; the stream cannot grant itself capabilities. `createPayloadComponent` deliberately supplies broad capabilities for application-owned streams:

- model rows may produce renderable host elements;
- data rows may hydrate other keys in the component's data store;
- asset rows may prepare stylesheets, scripts, fonts, and hints; and
- client rows may resolve only through the supplied client-reference resolver.

Generation guards prevent retired streams from publishing late rows, but they do not make a live malicious stream safe. Payload endpoints must apply the same authentication and authorization as the application page, and applications must not decode user-controlled uploads or third-party API responses as Payload. Content Security Policy and constrained client-reference resolvers provide defense in depth.

## Package Boundaries

- `@bgub/fig-server/payload` owns `renderToPayloadStream`.
- `@bgub/fig/payload` owns browser-safe `decodePayloadStream` and the client-reference resolver type. Browser code never imports the server package to decode.
- `@bgub/fig` owns `clientReference`, the low-level interactivity escape hatch.
- `@bgub/fig-dom` owns `createPayloadComponent`, which connects decoding to browser assets and hydration.
- `@bgub/fig-tanstack-start/payload` owns `serverPayload`, framework transport, and compiler integration.

Rows, codecs, and graph encoding remain internal.

## Wire Format

Payload uses newline-delimited JSON. The server returns this `Content-Type` header for the compact tuple format.

```text
text/x-fig-payload; codec=json3; charset=utf-8
```

The media type stays `text/x-fig-payload`. The `codec` parameter identifies the private wire encoding. Fig DOM rejects a response that declares a different codec, including the previous `json2` format, and cancels the body before decoding. A missing header or codec parameter skips this check. The low-level `decodePayloadStream` API receives only bytes and cannot check the header.

Within a model, an element is `["$", type, key, props]` with a fifth graph id only when the element needs reference identity. Props are ordinary JSON objects. For example, `["$", "span", null, {"children":"Row 42"}]` represents `<span>Row 42</span>`. Built-in types use named tuples such as `["$fragment"]`. `["$assets"]` appears only in data rows, around an element that declares assets. A client type points to its row with `["$c", id]`. Only host strings, built-in type tuples, and client references are valid element types. A missing key defaults to `null`. Omitted or null props default to an empty record, and other props must decode to a plain object.

Only a string starting with `$` in the first slot of a model array introduces a tag. A child list starting with such a string travels as `["$e", list]` after rendering and flattening. The lists inside container tuples already have a known role and need no escape. Strings elsewhere and object keys such as `$fig` and `__proto__` are ordinary data.

The stream decoder consumes freshly parsed arrays and objects in place. It registers graph definitions before walking their contents so back references can resolve. An element receiving a shared props record gets its own shallow copy for delivery gates.

Deploy matching producers and consumers together and invalidate cached Payload responses when the encoding changes.

Payload `useId` values use the `fig-pl-` prefix. The semantic row kinds are:

- `model` — a serialized tree chunk. Row `0` is the root. `node: true` marks rendered content. A row without it holds data: the value of a promise in a prop that did not resolve to an element.
- `client` — a client reference with `{ id, exportName?, assets?, ssr? }`. `assets` is present whenever the reference declares any, and is empty if earlier rows already delivered them all.
- `data` — settled data-resource hydration entries.
- `assets` — descriptors, optionally attached to the row that owns them.
- `error` — `{ digest?, message? }` from the server's `onError` handler.

Data rows carry directly read entries plus ensured dependencies whose resource declares a `transfer` function, with dependencies before derived values. Plain dependencies used only for computation are omitted; traversal still reaches opted-in sources beneath them. A later direct read can send a previously omitted entry. `transfer: false` excludes an entry even when read directly (see [transfer rules](./data.md#transfer-rules)).

Assets discovered by a subtree stay with the row where that subtree lands. If the subtree suspends, its stylesheet belongs to the outlined row rather than blocking the enclosing tree. Metadata also stays with its owner until that owner commits.

There is no refresh row. A Payload component is backed by an ordinary data-resource entry, so refreshing the component requests a new stream. Server actions and temporary references are also absent.

## Values

Payload is richer than `JSON.stringify`. It supports:

- JSON scalars, arrays, and plain objects;
- `undefined`, `BigInt`, `Date`, `Map`, and `Set`;
- `NaN`, infinities, and `-0`;
- global symbols created with `Symbol.for`;
- shared references and cycles across supported containers; and
- rendered elements, client references, and promises during Payload rendering.

Data arrays preserve holes (`["$h"]`), explicit `undefined` (`["$u"]`), and `null` separately. Rendered children keep their existing rules. Sparse slots in a flat child list travel as `null`, and flattening nested lists produces explicit `undefined` children.

Functions, class instances, other non-plain objects, and non-global symbols are rejected.

Object identity is request-wide. The first occurrence defines an object and later occurrences reference it, so shared and cyclic graphs survive decoding. Definitions always precede their references in a valid stream. A failed or suspended render attempt discards its unpublished definitions. A duplicate definition or an unknown reference fails decoding immediately. After a parse or decode failure, the decoder ignores all later rows, including data and asset rows buffered in the same chunk.

Promises have one wire shape but two meanings. A promise in a prop resolves through value serialization. A promise in child position resolves through node rendering: elements render, portals disappear, nested promises may outline again, and invalid children become error rows.

The decoded result is an ordinary thenable. Its receiving position provides the meaning.

The same value codec backs Payload data rows and TanStack Start's document data, so both preserve the same values.

## Payload Components Are Render-Only

A component rendered through Payload runs on the server and does not run again in the browser. Reads are safe; state and interactivity are not.

Allowed operations include:

- `readContext`, `readPromise`, and `readData`;
- `useMemo` and `useId`;
- the server snapshot side of `useSyncExternalStore`; and
- returning a promise or using an async component.

State hooks (including `useOptimistic`), effects, transitions, actions, and stable events throw in development. Otherwise they would silently freeze server state into the wire. `readBrowser` always throws because a serialized component never reruns in the browser; browser-only behavior belongs in a client reference. `bind` and component-level function-bearing `mix` props fail serialization. Host mixins resolve before serialization, so safe results such as ARIA props remain while client-only `on()` behavior throws.

An ordinary context provider in a Payload render is consumed on the server and is not serialized. A client-reference island reads client context from the location where the decoded tree is mounted. To provide a value to client descendants, pass props or render the context itself as a client reference, as shown below.

## Activity Boundaries

Payload preserves `Activity` elements, including their keys, modes, and children. Decoding creates ordinary Activity boundaries, so hidden content remains hidden during HTML rendering and client rendering and uses the existing Activity hydration and reveal lifecycle. Nested boundaries and suspended server children retain their structure.

A hidden boundary does not skip execution of its server components: Payload still computes and streams their output. Visibility and client effect lifetimes belong to the decoded boundary.

## Client References

`clientReference({ id, assets?, ssr? })` creates a component that serializes as a reference instead of executing in Payload.

Ids are opaque. Fig tooling commonly authors `"<module>#<export>"`, but the server splits that convention once and sends `exportName` separately. Client resolvers never parse ids.

`resolveClientReference(reference)` receives the full decoded object and returns a component, a promise for one, or `undefined`. Resolution starts as soon as the row arrives, overlapping module loading with the rest of the stream. An SSR-capable reference may render through a registered server implementation during server-side decoding.

TanStack Start applications normally combine `createPayloadComponent`, `serverPayload`, and `<Isomorphic component={Counter} />`. Its compiler creates references, manifests, resolvers, and CSS metadata. A `.payload.tsx` filename is only a convention; the `serverPayload` callback defines the Payload boundary.

### Context providers through Isomorphic

`Isomorphic` accepts an imported Fig context directly. A wrapper provider component is unnecessary:

```tsx
// theme.tsx
import { createContext, readContext } from "@bgub/fig";

export const Theme = createContext("light");

export function ThemeLabel() {
  return <span>Theme: {readContext(Theme)}</span>;
}
```

```tsx
// page.payload.tsx
import { createPayloadComponent } from "@bgub/fig-dom";
import { Isomorphic, serverPayload } from "@bgub/fig-tanstack-start/payload";
import { Theme, ThemeLabel } from "./theme.tsx";

export const Page = createPayloadComponent({
  key: ["theme-page"],
  load: serverPayload(() => (
    <Isomorphic component={Theme} value="dark">
      <Isomorphic component={ThemeLabel} />
    </Isomorphic>
  )),
});
```

The compiler emits a client reference to the imported `Theme` export. Payload transports that reference, its serializable `value`, and its children. The decoder resolves the original context and creates its provider, so `ThemeLabel` renders “Theme: dark.” Nested providers override the value for their descendants and restore the outer value for siblings.

This boundary is explicit. Replacing `<Isomorphic component={Theme} value="dark">` with ordinary `<Theme value="dark">` scopes server context reads only; it does not transport the provider to client descendants. Similarly, an Isomorphic provider does not establish server context for Payload components evaluated inside its children.

## Server API

```ts
renderToPayloadStream(node, options);
// => { stream, allReady, contentType }
```

Options include error handling, component and client-reference assets, flow control, and cancellation.

Cancellation is signal-only. Aborting the signal or cancelling the stream stops a hung render and rejects `allReady`. Payload has no result-level `abort()` because that would duplicate signal cancellation; HTML rendering keeps its `abort()` because it can still send client-render operations to a live consumer.

The stream uses the same backpressure model as HTML. Rendering and `allReady` continue independently, while row output pauses between complete rows at the byte high-water mark.

Bundler-provided component assets join the same pending scope as explicit `assets()` declarations, so a suspension assigns them to the correct row.

Frameworks may carry initial Payload streams inside HTML. TanStack Start streams them as private inline records ahead of the boundaries that render them; that transport is not part of either Payload package's public API.

## Client API

```ts
decodePayloadStream(stream, options);
// => Promise<AwaitedFigNode>
```

The returned promise resolves when the root row is ready. Decoding continues in the background, so nested holes may still suspend and fill later. It rejects only when the stream fails before the root or the root itself receives an error row.

Important options are:

- `signal` cancels ingestion. Late rows are ignored and unresolved holes receive an internal cancellation reason.
- `hydrate(entries)` receives data rows. The caller should guard it with the owning data-resource generation.
- `prepareAssets(assets)` prepares delivery assets as soon as they arrive. Its promise gates only the content that declared those assets; fulfillment or rejection both release the gate.
- `retainAssets` keeps delivery descriptors attached to decoded owners. Server document decoding uses this; browsers usually retain only metadata. It never changes the shape of the decoded tree (see below).
- `resolveClientReference` resolves client components.
- `onHoleError` observes non-cancellation hole failures.
- `onStreamDone` runs exactly once with `"complete"`, `"failed"`, or `"aborted"`.

Rendered content decodes to one assets element around the content, even when the row declares no assets or this decode retains none. The root is therefore always an assets element, so render it rather than inspect it. `useId` depends on the shape of the tree, and the reconciler keeps state by it. A shape that followed the assets would give the server and the browser different ids, and would remount content when a refresh adds, drops, or deduplicates a stylesheet. For the same reason, a row that resolves to another promise settles only once that promise does. Rows that resolve to each other in a cycle are rejected.

A promise in a prop follows the same rule when it resolves to an element. Any other value is data and decodes unchanged: its row's assets are prepared and gate it, and each element inside that declares assets decodes to an assets element that holds them, with the element's key. That includes assets another row delivered, so the shape does not depend on the rest of the page. It does change if the element itself starts or stops declaring assets. The automatic preload of a high-priority image does not count, so it stays an `img` element.

Observer callbacks are never awaited. Their own errors and rejected promises are swallowed so reporting cannot break decoder teardown.

Metadata is always retained on its owner and published only by renderer commit. Delivery assets may be prepared eagerly. A client-reference wrapper keeps assets above its module and reveal suspension points, so late content still receives its stylesheet before reveal.

## Payload Component API

`createPayloadComponent({ key, load })` accepts a stable namespace key and a loader receiving `(props, { key, signal })`. The loader returns either a `Response` or `{ stream, contentType }`. Optional `resolveClientReference`, `prepareAssets`, and `retainAssets` settings configure the same decoder behavior described above.

Props become the default cache-key suffix through a canonical encoding of Payload-compatible values. Plain-object keys are traversed in sorted order before graph ids are assigned, so property insertion order does not change cache identity. This both validates the transport boundary and prevents a newly added render-affecting prop from silently sharing an old entry. `cacheKey(props)` is the explicit escape hatch for excluding props. Children are rejected.

The returned function is also the backing `DataResource<[Props], AwaitedFigNode>`. This is why `ensureRouteData`, `FigRoot.data`, and ordinary data freshness and diagnostics work without a second Payload-specific store protocol.

A Payload component is a client-visible delivery and cache boundary, not a server component to nest inside another Payload render. Development rendering rejects that pattern: otherwise the inner stream would be decoded on the server and flattened into the outer stream, so the browser would not mount the inner component or retain its independent refresh boundary. Compose ordinary server components inside `serverPayload`; mount separate Payload components from the client tree when they need separate keys and refresh lifecycles.

## Reference Identity And Asset Gates

A synchronously resolved reference that declares no assets decodes to the component itself, preserving type identity across refreshes. If it declares assets, it decodes to a wrapper cached per component, so its identity is stable too, whether or not a decode gates or retains them. In development, Fast Refresh compares the components inside two such wrappers, so an edit keeps state. An asynchronously resolved reference, or one that resolves to a host element name and declares assets, gets a wrapper per decode.

`createPayloadClientReferenceResolver(resolve)` owns one stable wrapper per reference id across every decode that shares the resolver. This lets component state survive repeated Payload refreshes even when resolution or assets are asynchronous.

Unresolvable references are not cached. The resolver exposes `delete` and `clear` for manifest lifetimes outside normal Fast Refresh behavior.

Component identity belongs to the resolver; an asset gate belongs to one decoded element. A newer stream waiting on CSS cannot re-suspend an island already on screen, while every new island waits for the assets it declared.

Each decode creates fresh element objects. Normal keys and reconciliation preserve component identity. Row ids and graph ids exist only within one request. Fig does not maintain cross-refresh decoded-chunk identity because profiling found decoding, not reconciliation, dominated this path.

## Failure Semantics

| Failure | Result |
| --- | --- |
| Stream already locked by another reader | `decodePayloadStream` throws synchronously. |
| Transport or protocol failure before root | Decode promise rejects; `onStreamDone` reports failure. |
| Root `error` row | Decode promise rejects with the digest-carrying error. |
| Hole `error` row | That hole rejects into its nearest ErrorBoundary; the root remains published. |
| Failure after root | Every unresolved hole rejects; completed content remains published. |
| Client-reference resolution failure | The referencing component rejects into its nearest ErrorBoundary. |
| Abort or supersession | Remaining rows are ignored, holes cancel, and `onStreamDone` reports aborted. Aborting after stream EOF releases arrived-but-gated content without firing `onStreamDone` again. |
| Late data or asset row | The generation guard ignores it. |
