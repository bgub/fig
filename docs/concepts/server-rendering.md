# Server Rendering

Status: stable

Fig's server renderer writes Web `ReadableStream`s, works across runtimes, and treats streaming and static output as two different semantics.

## Retry Context

HTML and Payload suspension retries preserve the async context in which their listeners were attached. A custom thenable resolved by another request must not move the retry into that request’s async context (including its `AsyncLocalStorage` stores). Listeners bridge through native promise reactions, so this works without importing a runtime-specific async-context API. Each listener schedules at most one retry, on fulfillment or rejection, and ignores the settlement value.

## Entry Points

|          | Stream                   | Buffered string        |
| -------- | ------------------------ | ---------------------- |
| Fragment | `renderToStream`         | `renderToHtml`         |
| Document | `renderToDocumentStream` | `renderToDocumentHtml` |

Stream calls return immediately with an object containing `stream`, readiness promises, the request data store, cancellation, content type, and snapshot helpers:

```ts
{
  stream,
  shellReady,
  headReady?,
  allReady,
  data,
  getHead?,
  getData,
  takeData,
  getPreloadHeader,
  abort,
  contentType,
}
```

A shell failure rejects `shellReady` and errors the stream. If data transfer throws during final disposal, cleanup still runs and the stream errors instead of remaining open. A disposal failure during fatal-error or cancellation handling preserves the original failure. There is no callback-only error channel and no promise that delays access to the stream.

A basic request handler looks like this:

```tsx
export async function handleRequest(): Promise<Response> {
  const result = renderToDocumentStream(<App />);

  await result.shellReady;

  const headers = new Headers({ "content-type": result.contentType });
  const preloadHeader = result.getPreloadHeader();
  if (preloadHeader !== undefined) headers.append("link", preloadHeader);

  return new Response(result.stream, {
    headers,
  });
}
```

Waiting for `shellReady` lets the handler catch a fatal shell error before committing the HTTP response. The stream object itself exists immediately.

`getPreloadHeader({ filter?, maxLength? })` snapshots the shell's preconnects, fonts, explicit preloads and module preloads, and stylesheet preloads into one deduplicated HTTP `Link` value. It prioritizes connection hints, fonts and high-priority images, and stylesheets before remaining hints. The default length budget is 2,000 UTF-16 code units; entries that do not fit are omitted. The filter lets an adapter exclude private or request-specific URLs before a shared cache can replay them.

The snapshot seals with `shellReady`; `getPreloadHeader()` returns `undefined` before then. Assets discovered by later Suspense or Payload work still stream beside their content, but response headers cannot be changed after the `Response` is created. This is a final-response header API, not `103 Early Hints`; interim responses remain runtime-specific.

Fragment mode collects head content through `getHead()` and `headReady`. Document mode requires the root to render `<html>` and `<head>` and writes assets directly into that document. Its head begins with the early-event capture script. Positioned head children retain source order; collected shell assets then prioritize charset/CSP and viewport metadata, connection and critical preload hints, and blocking stylesheets ahead of ordinary metadata, module preloads, and scripts. Every framework-owned script carries `data-fig-hydration-skip` so full-document hydration knows it has no application fiber.

The `data` handle belongs to this request. Passing `dataStore` adopts a store populated before rendering by route loaders; the renderer does not copy it. `initialData` remains the simpler option when no store exists yet. The render owns disposal of an adopted store.

Data read inside Suspense boundaries streams by default: each reveal is preceded by a `d` operation carrying the rows its content read (see [Suspense Streaming](./suspense-streaming.md#streamed-data)). `streamData: false` disables it; `streamData: { filter }` excludes entries an adapter transports another way. `takeData()` returns the settled entries not yet delivered or scheduled, honoring that filter, and marks them delivered. Call it where the document places its hydration snapshot, before the client bootstrap. It leaves out the shell reads' opted-in `transfer` dependencies, which stream after the shell behind markers the renderer places ahead of it ([data.md](./data.md#transfer-rules)). `getData()` still returns the full snapshot.

`renderToHtml` returns the exact output that a stream consumer which keeps up receives, including reveal scripts, once all work is done. It is useful for response caching and snapshots, but it is not React's settled `renderToString`.

Function components may return promises. The renderer invokes the component once, retains that promise as a child slot, and resumes the slot through normal streaming when it resolves.

## Browser-Only Rendering

`readBrowser(reason?)` from `@bgub/fig-dom` marks a component as requiring the browser. During HTML server rendering, Fig stops rendering that component, leaves the nearest Suspense fallback in the output, and marks the boundary for intentional browser rendering. Hydration replaces the fallback with the component without reporting `onRecoverableError`.

```tsx
function SavedDraft() {
  readBrowser("The draft is stored in localStorage.");
  return <Editor initialValue={localStorage.getItem("draft") ?? ""} />;
}

<Suspense fallback={<p>Loading draft…</p>}>
  <SavedDraft />
</Suspense>;
```

The optional reason is a string or a lazy `() => unknown`. Lazy reasons run only when the HTML server encounters the read, never in the browser. A browser-only read without an enclosing Suspense boundary is a fatal shell error.

"The browser" means the document that hydrates. A service worker that renders HTML uses the server renderer, so it leaves `readBrowser` boundaries for the page as well. Data a worker can read but the origin server cannot, such as IndexedDB, should not use `readBrowser`: give the load a dependency that each environment provides, and assert its availability with `requireCapability(condition, reason?)` (see [capability-gated loads](./data.md#capability-gated-loads)).

`onBrowserBailout(error, info)` reports each boundary left for the browser. The reason is available as `error.cause`, and `info.componentStack` identifies the read. Reporting is separate from `onError`: browser-only rendering is intentional, its reason is never serialized, and a throwing reporter is ignored.

## Prerender

`prerender(node, { document? })` waits for every server task before it emits HTML. Completed Suspense content therefore appears in its logical position and no reveal runtime is needed.

It returns `{ html, head, data }` and is Fig's static-generation primitive.

- The head is sealed only after content settles, so it describes the final visible tree.
- A failed boundary writes the same client-render marker and fallback shape that streaming would produce.
- A browser-only boundary writes its intentional browser marker and fallback.
- Aborting after the shell produces static fallbacks. Aborting before the shell rejects.
- A source that never settles will keep prerender pending, so callers should pass a signal.

## Error Contract

HTML and Payload server errors use one callback:

```ts
onError(error, info) => ({ digest, message })
```

The returned object is the only error information sent to the client. Production sends nothing by default; development includes the message. A recoverable boundary writes a client-render marker, while a fatal shell error rejects the readiness promises.

When a Suspense primary branch fails, Fig discards all work in that branch, including pending tasks and queued output from nested boundaries. The failed boundary retains its fallback; suspended work in that fallback continues until it settles.

`@bgub/fig-server/html` exports `escapeText`, `escapeAttribute`, `escapeScriptText`, and `escapeScriptJson` for framework-owned companion markup. Text and attribute escaping covers carriage returns too, because HTML parsers turn a raw one into a line feed and hydration would then find different text. Script escaping replaces `<` and JavaScript line separators so data cannot end a `<script>` block or change executable source parsing.

## Inline scripts and styles

HTML `script` and `style` children must render to trusted source text. Fig waits for the complete text before writing the element, so separators and streaming markers never become part of the source. HTML entities would change operators like `>` and `&&`. Instead, Fig escapes the first letter of `</style` in CSS and of both `<script` and `</script` in JavaScript, matching ASCII case-insensitively. Hydration recognizes this spelling, and carriage returns that the parser turned into line feeds, and restores the original text on commit. This protection prevents HTML breakout and does not sanitize executable code. Explicit `unsafeHTML` bypasses it.

## Adjacent Text

The browser merges neighboring HTML text into one DOM node, but Fig may have separate text fibers on either side of a component or promise slot. The server inserts `<!--,-->` only where two separate text writes would otherwise touch:

```tsx
<div>
  {"Hi "}
  <Name />
</div>
```

Hydration skips comments whose content is exactly `,`. It never skips Suspense markers. A resumed segment that ends in text also writes a trailing separator because it cannot know what will later touch that splice point.

## How Streaming Works

Suspense writes a fallback first when needed. Completed content arrives later in hidden staging nodes, and nonce-bearing inline operations move it into place. See [Suspense streaming](./suspense-streaming.md) for the marker format.

The shell head describes the visible fallback branch. When primary content changes title or metadata, its completion operation carries the complete new visible snapshot. Fallback removal, content reveal, and metadata update happen together. Partial segments never publish metadata.

Each flush pass becomes one encoded stream chunk, and every chunk ends on complete HTML markup. Frameworks may safely interleave bootstrap or Payload frames between chunks.

Suspended work has its own task and render scope. A task retains provider values, id path, host ancestors, select state, and component stack. When it resumes, it writes into a child segment at the original cursor. Siblings continue rendering while it waits.

This guarantees that resumed output—including ids and context values—matches a render where the promise had already been settled.

`<pre>` and `<textarea>` preserve their parser-sensitive leading newline according to logical flush order, not the order async work happened to finish.

## Flow Control

Streams honor consumer backpressure through a byte-sized `highWaterMark`, which defaults to 65,536 and is clamped to at least 1.

When the queue reaches that mark, Fig pauses writing between boundary flushes. It never splits one complete-markup chunk. Rendering itself continues, and `shellReady`, `headReady`, and `allReady` settle independently of whether the consumer is reading.

If work settles while output is blocked, the next flush sees the newer state. A boundary that would have needed several partial operations may therefore collapse into one staged completion. With a completely stalled consumer, output naturally approaches the prerender shape while producing the same final DOM.

Cancelling the stream aborts rendering and drops unsent output. Calling `abort(reason)` while a consumer remains active instead writes client-render operations for boundaries that are still pending.

## Content Security Policy

Streaming uses inline scripts for the reveal runtime, boundary operations, and early event capture. Pass a per-request `nonce` to the renderer and include the same nonce in the response's CSP header. Registry-generated scripts and links receive it too.

Nonce is the one supported CSP mechanism. Fig does not maintain a second external streaming runtime, and static hashes cannot cover per-render operation scripts.

Fragment `prerender` is completely script-free. Document output always includes early event capture, even when prerendered. A streaming render whose tree settles before the shell needs no reveal runtime.

Frameworks that interleave their own scripts must use the same nonce and the escaping helpers above.

## Render-Tree Collection

Passing `renderTree: createRenderTreeCollector()` records the component structure as the server renders. Suspended tasks retain their collector parent, so resumed content appears under the correct boundary.

The caller owns the collector and may read it before rendering finishes. This lets a later DevTools panel inspect everything rendered earlier without a second pass.

The server records component names, kinds, keys, and props without children. It does not invent client-only hook state, lanes, or fiber ids. After the client commits, consumers replace the server snapshot with the live DevTools data.

Without a collector, normal renders pay only for copying a null pointer into forked tasks.
