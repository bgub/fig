let reason: unknown;

/**
 * Aborts a signal that Fig passed to a callback. The abort errors that Chrome
 * makes when there is no reason each record a stack trace, which takes longer
 * than everything else about running an effect again. This shares one of them.
 */
export function abort(controller: AbortController): void {
  if (reason === undefined && typeof DOMException === "function")
    reason = new DOMException("This operation was aborted", "AbortError");
  controller.abort(reason);
}
