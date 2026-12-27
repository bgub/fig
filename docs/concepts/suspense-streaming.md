# Suspense Streaming Protocol

Status: stable

Suspense lets the server send a fallback now and the completed content later. A small marker format tells the browser where that later content belongs.

## Boundary Markers

A pending boundary looks like this:

```html
<!--fig:suspense:pending:N--><template id="b-N"></template>
...fallback...
<!--/fig:suspense-->
```

The start comment records the boundary state. The template marks the insertion point and may carry `data-dgst` and `data-msg` for a client-rendered boundary. Directly inside `<table>`, Fig precedes boundary markers and partial-segment placeholders with `</tbody></colgroup>` so implicit containers opened by bare `<tr>` or `<col>` children cannot swallow the markers or placeholders (the HTML parser ignores those end tags when no such container is open).

If the content finishes before its parent flushes, Fig writes it inline and needs no staging machinery:

```html
<!--fig:suspense:completed-->...content...<!--/fig:suspense-->
```

Prerendered boundaries use this completed-inline form unless they fail or are left intentionally for browser rendering. Those cases use `fig:suspense:client` and `fig:suspense:browser` respectively, followed by the fallback.

## Staged Segments

Content that finishes after its slot has flushed arrives in a hidden staging container matching the slot's WHATWG HTML parser insertion context: `<div hidden id="s-N">` for ordinary HTML, `<table hidden id="s-N">` for `<table>`, `<table hidden><tbody|tr|colgroup id="s-N">` for table sections/rows/colgroups, `<svg aria-hidden="true" style="display:none" id="s-N">` for SVG, `<math aria-hidden="true" style="display:none" id="s-N">` for MathML, and `<math aria-hidden="true" style="display:none"><mtext id="s-N">` for MathML text integration points (`<mi>`, `<mo>`, `<mn>`, `<ms>`, `<mtext>`). SVG HTML integration points (`<foreignObject>`, `<desc>`, `<title>`) and HTML-encoded `<annotation-xml>` return to HTML staging. An inline operation moves the staged nodes into place and removes the staging container (including its outer `<table hidden>` or `<math>` wrapper). If the target boundary or partial placeholder has already been removed from the document before the operation runs (or while waiting on a view transition), the operation removes the orphaned staging container and skips view transitions, metadata updates, and retries. The runtime is written lazily once per document, uses the render's `identifierPrefix`, and carries the configured CSP nonce.

The operations are:

- `c(boundaryId, segmentId, metadata?)` completes a boundary. It replaces the fallback, marks the boundary completed, and applies an optional title/meta snapshot in the same operation.
- `s(placeholderId, segmentId)` fills a partial segment inside content that is still streaming.
- `x(boundaryId, digest, message, stagedIds?, browser?)` removes any listed staging containers, marks a boundary for client rendering, and wakes its hydration retry. The browser flag records an intentional browser-only render instead of a recoverable server error. Cleanup runs even if the boundary placeholder has already disappeared.
- `r(ids, fn)` waits for blocking stylesheets before revealing content.
- `d(identifierPrefix, rows)` delivers the data the flushed segments read, encoded with the Payload value codec. It queues rows on `document.__figStreamedData[identifierPrefix]` until a hydrating root with that prefix claims them by replacing the queue with a receiver, so later rows reach that root directly.

`c`, `s`, and `x` look for their target in the document first, and then in the content of hidden Activity templates at any depth, which `getElementById` cannot reach.

## Streamed Data

Each segment records the canonical keys its own render read. When a segment flushes, its keys join the request's pending set; the next `s` or `c` is preceded by one `d` carrying the pending keys' settled values. Scripts run in document order, so a boundary's rows are in the client store before its reveal can wake that boundary's hydration retry. This is the ordering selective hydration depends on.

Each key is delivered at most once per request. Shell reads are not streamed: the shell has no reveal to precede, and the client bootstrap may run before anything after the shell parses. The document delivers them through `takeData()` (see [Server Rendering](./server-rendering.md)), which also marks its keys delivered. Their opted-in `transfer` dependencies are the exception: a `d` operation right after the shell carries their forms, behind markers the renderer writes ahead of the shell, first in `<head>` for a document ([data.md](./data.md#transfer-rules)). Rows for a failed boundary are not sent; `x` renders it in the browser from scratch, and any pending keys ride the next reveal.

A key's row brings the dependencies ensured through `data` whose resource declares a `transfer` function. In a `d` operation they wait on the boundary that read them and follow its reveal (`c`, or `x` if it falls back to the browser) in an operation of their own, even when partial flushes of that boundary sent the read earlier. A dependency shared by several boundaries follows the first of their reveals; a nested boundary discarded by an ancestor's `x` hands its forms to that `x`. A direct read in another boundary promotes an already-queued form ahead of its reveal; the whole encoded batch moves together to preserve shared references and is not sent again by its original boundary. `takeData()` can consume queued forms as well. A `{ key, pending: true }` marker sent with the read tells the browser to hold that key's load for the form until the document finishes loading ([data.md](./data.md#transfer-rules)); in Payload data rows they precede the key's row. Traversal continues through plain dependencies, but their values are sent only when read directly. This also applies to Payload data rows. Entries whose resource sets `transfer: false` are left out; values the Payload codec cannot encode are skipped and load in the browser. Prerendering streams no rows because its boundaries complete inline.

Failure cleanup includes staged segments from nested boundaries in discarded primary content, but preserves fallback staging. IDs of containers already moved or removed are harmless. Delayed reveals must not publish content or metadata from a removed staging container.

If hydration already owns a boundary, `c` leaves metadata to the renderer commit and calls the attached `__figRetry` hook instead.

## View Transitions

Staged and fallback surfaces may carry `data-fig-vt-name` and `data-fig-vt-class`. When the browser supports native view transitions, the `s` and `c` DOM moves run inside `document.startViewTransition`.

Streaming reveals share the document's `__figViewTransition` mutex with client commits. A reveal waits for an active transition instead of skipping animation. Without annotations or browser support, the same operations take the normal non-animated path.

## Hydration

Fig DOM parses the comments into `DehydratedSuspenseBoundary` objects and exposes them through the reconciler's hydration hooks. A boundary may remain dehydrated until background work or user interaction asks for it. Retries use the boundary's `__figRetry` hook.

Server errors recover through the `x` client-render marker. Browser-only boundaries use the same retry path with a distinct marker so hydration does not report a recoverable error. Reasons remain server-only and never enter the document.
