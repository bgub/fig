// The Suspense streaming wire format shared by the server renderer (which
// emits these markers as HTML comments and interpolates them into the inline
// reveal script) and fig-dom (which parses them into dehydrated boundaries).
// Changing any value is a protocol change: server output and client parsing
// must move together.
import type { DataResourceKey } from "./data.ts";

/** The suspense marker prefix. */
export const SUSPENSE_MARKER_PREFIX = "fig:suspense:";
/** The suspense completed marker. */
export const SUSPENSE_COMPLETED_MARKER = "fig:suspense:completed";
/** The suspense browser-rendered marker. */
export const SUSPENSE_BROWSER_MARKER = "fig:suspense:browser";
/** The suspense client marker. */
export const SUSPENSE_CLIENT_MARKER = "fig:suspense:client";
/** The suspense pending prefix. */
export const SUSPENSE_PENDING_PREFIX = "fig:suspense:pending:";
/** The suspense end marker. */
export const SUSPENSE_END_MARKER = "/fig:suspense";

// The server emits a comment with exactly this data between adjacent text
// writes that come from different normalized text children: the HTML parser
// would otherwise merge them into one DOM text node while the client keeps
// one text fiber each. fig-dom's hydration cursor skips only comments whose
// data matches this value (fig:suspense markers use their own prefixes).
/** The text separator data. */
export const TEXT_SEPARATOR_DATA = ",";

// Hidden Activity content streams inside an inert template carrying this
// attribute; the client treats such templates as dehydrated boundaries. The value
// is the owner's id path from the nearest host element or boundary, or empty if no
// other Activity can reach the template first.
/** The activity template attribute. */
export const ACTIVITY_TEMPLATE_ATTRIBUTE = "data-fig-activity";

/** The view transition name attribute. */
export const VIEW_TRANSITION_NAME_ATTRIBUTE = "data-fig-vt-name";
/** The view transition class attribute. */
export const VIEW_TRANSITION_CLASS_ATTRIBUTE = "data-fig-vt-class";

// Per-document mutex holding the currently running view transition. Client
// commits and inline streaming reveals both wait on it before proceeding.
/** The view transition pending property. */
export const VIEW_TRANSITION_PENDING_PROPERTY = "__figViewTransition";
// React's maximum suspended-commit wait, shared with streaming reveals so a
// non-settling transition cannot hold either path indefinitely.
/** The view transition timeout ms. */
export const VIEW_TRANSITION_TIMEOUT_MS = 60_000;

// Early-event capture: a tiny inline script at the top of a server-rendered
// document queues replayable events that fire before the client bundle
// executes. The first hydration root drains the queue, removes the capture
// listeners, and replays claimed events through the standard replay path.
// The event list must stay in sync with fig-dom's replayable set — a
// discrete replay forces synchronous hydration of its target, which is what
// makes pre-bundle clicks safe to honor.
/** The hydration skip attribute. */
export const HYDRATION_SKIP_ATTRIBUTE = "data-fig-hydration-skip";
/** The early event queue property. */
export const EARLY_EVENT_QUEUE_PROPERTY = "__figEarlyEvents";
/** The early event handler property. */
export const EARLY_EVENT_HANDLER_PROPERTY = "__figEarlyEventHandler";
// Streamed data rows: the `d` operation queues encoded rows on this document
// property, keyed by the render's identifierPrefix, until the hydrating root
// that owns the prefix drains it and replaces it with a live receiver.
/** The streamed data property. */
export const STREAMED_DATA_PROPERTY = "__figStreamedData";
// A `d` row with this shape carries no value: it promises that key's transfer
// form in a later `d` operation, after the reveal. The browser holds that
// key's load until the form arrives or the document finishes loading.
/** Describes a streamed data marker. */
export interface StreamedDataMarker {
  key: DataResourceKey;
  pending: true;
}
/** The replayable event types. */
export const REPLAYABLE_EVENT_TYPES = [
  "click",
  "keydown",
  "keyup",
  "pointerdown",
  "pointerup",
] as const;
