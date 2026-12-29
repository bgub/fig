# Hydration

Status: stable core; hydration-environment exploring

Hydration attaches Fig fibers to server-rendered DOM. Suspense boundaries can hydrate independently, events wait for the boundary they need, and recoverable mismatches fall back to client rendering.

## Selective Hydration

Server Suspense markers let a boundary stay dehydrated after the outer shell becomes interactive. `hydrateRoot` requires the renderer's hydration hooks up front; Fig DOM parses those markers into `DehydratedSuspenseBoundary` objects.

Until the shell commits, every render includes an update of the root itself. Other work can become pending first, for example when a component of an unfinished attempt calls its state setter. Rendering that work alone would find an empty root and replace the server HTML with nothing. This also holds after a mismatch, or an early `root.render` with another element, switches the shell to client rendering: the server HTML stays until that render commits.

A boundary that is still streaming gets its retry when it commits, not while it renders. If it completes earlier, its marker already says so when the commit looks for boundaries to hydrate.

A hydrating root claims the streamed data rows queued for its `identifierPrefix` and receives later rows as the parser runs each `d` operation. Rows fill only entries the client store has no value for; a value the client loaded, refreshed, or published keeps precedence. The rows for a boundary precede its reveal, so the retry that reveal wakes finds its data.

If hydration inside a boundary suspends, Fig leaves its server DOM untouched. The promise wakes another hydration attempt when it settles. Fig never replaces preserved server content with the boundary's fallback.

After a fallback has committed on the client, later Suspense retries use low-priority retry lanes. A retry that suspends again reuses the boundary's retry lane.

The hydration cursor skips only Fig's `<!--,-->` adjacent-text separators. It never skips Suspense markers.

Portals have no server HTML, because the server skips them. While hydrating, Fig renders a portal's content as a new tree: it claims no server nodes, `useId` gives it client ids, `useSyncExternalStore` reads the client snapshot, `useDeferredValue` starts from its initial value, and it is inserted into the target when the surrounding tree commits. Suspending or throwing inside a boundary in the portal does not affect hydration of the page around it.

When an `ErrorBoundary` catches an error while hydrating, the content it discards may already have claimed server nodes. Fig returns the cursor to where the boundary began, so the fallback either matches the server HTML or is a mismatch. A `Suspense` boundary normally claims its server marker and hydrates separately. One that suspends without a marker to claim is a mismatch, because the server marks every `Suspense` boundary it renders.

`hydrateRoot` may adopt a data store prepared before rendering by a router. The renderer attaches scheduling to that same store, so route loaders and component `readData` calls share one cache. Hydration renders hydrated data values even when a resource's live source has moved on: watches start only after the hydration commit, then publish or refresh the current value, and any difference renders as a normal update after hydration (see [Watches and hydration](./data.md#watches-and-hydration)). Fig DOM also accepts a `Document` container for full-document hydration. Recovery preserves its doctype and reuses the existing `html`, `head`, and `body` singletons; loaded stylesheets, style elements, and scripts remain connected while mismatched content is rebuilt.

Dehydrated Suspense and Activity boundaries capture their canonical `useId` path when they claim a server marker. Later hydration restores that path instead of using a live fiber index that intervening updates may have shifted. Suspense's private Activity fiber is transparent because it has no server counterpart, and purely client-mounted components use the separate `fig-C-*` namespace.

Server HTML that has not hydrated moves as a unit. When an update moves a dehydrated boundary, the commit moves everything from the Suspense start marker through its end marker, or the Activity `<template>`. If the same commit also hydrates the boundary, it does that after the move, in the new place. A dehydrated boundary that stays is an insertion point: new siblings before it go before its first marker or its `<template>`.

A host whose children are only text hydrates without a text fiber, the same as when it mounts on the client. The exceptions are a document's `html`, `head`, and `body`, and a host whose element also has other nodes, such as a skipped script or what an extension added. Their text gets a fiber, so that updates leave those nodes alone. The text is checked against the server's text node when the host claims its element. The commit writes the text to that node in place, which changes nothing when it is equal, so a view transition does not see a fake mutation.

## Event Replay

Clicks, key events, and pointer events targeting a dehydrated boundary are queued and replayed after that boundary hydrates. Capture listeners also let an interaction request hydration at the event's priority. If a native event fires during a commit (including mutation, binding, or layout callbacks), its hydration request is queued until that commit finishes; Fig never re-enters an active commit candidate. Synchronous hydration requests use the post-commit flush and preserve queued click/key/pointer replay. Events fired outside a commit still request synchronous hydration immediately. Deferred view-transition commits retain their existing capture scheduling rules.

Once a root has no dehydrated Suspense boundaries, Fig removes those capture listeners while keeping the selective-hydration callback registered on the root. If revealing a dehydrated Activity later exposes new dehydrated Suspense boundaries, Fig reactivates those listeners before binding callbacks and effects run so interactions on the newly revealed content still queue and replay cleanly.

To find the blocked boundary, Fig DOM walks outward from the event target and matches surrounding marker comments. A per-root map resolves a start marker to its live boundary.

If the marker belongs to a boundary nested inside another dehydrated boundary, the search continues outward. This keeps lookup local to the target instead of scanning the application tree.

Renderers without this host lookup can fall back to searching the fiber tree.

## Mismatch Recovery

Fig handles mismatch types differently:

- An attribute whose server value equals the client value is left alone. Writing even the same value would load an `iframe`, `object`, `embed`, image or video again, and call `attributeChangedCallback` on custom elements. A different value is replaced with the client's. Form control state and `style` are always applied; they load nothing.
- Extra server attributes and styles remain in place, with a development warning. Browser extensions and edge middleware may have added them.
- Server-synthesized form attributes count as expected when they agree with client form state. In particular, `selected` on an `<option>` encodes its parent `<select>`'s `value` or `defaultValue`; uncontrolled hydration still preserves a live selection changed by the user before hydration.
- Text mismatches recover by client-rendering the root and report through `onRecoverableError`. Without a root handler, Fig reports the error to the console.
- Structural mismatches inside a dehydrated Suspense boundary normally recover only that boundary.
- If that boundary contains a `Document`'s `<html>` element, recovery escalates to the root because a document cannot temporarily contain two document elements.
- Mismatches inside a dehydrated `<Activity>` boundary recover by removing its stale template and client-rendering only that Activity boundary (preserving already-hydrated root and ancestor DOM) while reporting `recovery: "root"` in `RecoverableErrorInfo`.

`unsafeHTML` is an opaque trusted subtree. Fig validates the client prop but does not compare or rewrite `innerHTML` during hydration because browser serialization is not stable across equivalent HTML.

`suppressHydrationWarning` is a narrow compatibility escape hatch. It suppresses direct text and attribute warnings on one host element, but not structural mismatches, component output, or deeper descendants. It never becomes a DOM attribute.

Request-known document state belongs in the server shell. For example, a cookie-backed theme should render on `<html>` rather than be patched by a hydration script.

## Exploring: A Stable Hydration Environment

Time, locale, time zone, and viewport are harder: the server and browser may legitimately compute different first renders.

The likely solution is a hydration-stable environment snapshot:

1. The server captures the environment values that affected its HTML.
2. The framework serializes that snapshot with the document.
3. The first client render reads the same values.
4. After hydration, browser-backed stores publish live values normally.

This is the `useSyncExternalStore` server-snapshot pattern made easier to use.

```ts
createRequestHandler({
  hydrationEnv(request) {
    return {
      locale: request.headers.get("accept-language") ?? "en-US",
      now: Date.now(),
    };
  },
});
```

Values already known from the request should not use this mechanism. A color preference can come from a cookie, while `system` color mode can remain a CSS media query.

Open decisions include who owns the API, whether snapshots may be nested, how the client switches to live values, and whether bare `hydrateRoot` needs an option.

The provisional direction is to prototype this in TanStack Start while keeping `suppressHydrationWarning` narrow. Add another escape hatch only if a real mismatch cannot be represented as a snapshot followed by a normal client update.
