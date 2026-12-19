---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-tanstack-router":
    type: patch
---

## Fix lifecycle and cancellation edge cases found by formal verification

- Release pending payload asset gates when `decodePayloadStream` aborts after stream EOF, and detach the abort listener once all pending gates settle.
- Retire `watchController` when a value-less data resource's `watch` callback throws synchronously so push-only resources restart cleanly after invalidation without looping when a value is visible, and clear stale `parkedLoad` callbacks whenever an entry's pending load is replaced or settled.
- Continue draining remaining queued tasks in the reconciler scheduler if a task callback throws.
- Preserve outer navigation attempt state across reentrant `runNavigationAttempt` calls in the TanStack Router navigation broker.
