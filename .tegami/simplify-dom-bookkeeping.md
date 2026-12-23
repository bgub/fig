---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Reduce DOM renderer code

Event listeners, metadata claims, and hydration bookkeeping use less code, which shrinks client bundles.

If outside code removes a Fig-owned `<title>` or `<meta>` from the document head, the next update to one of its claims inserts it again.

Custom renderers no longer need `isTargetWithinSuspenseBoundary`; it has been removed from `HostConfig`. Use `getEnclosingSuspenseBoundaryStart` to support event-driven hydration.
