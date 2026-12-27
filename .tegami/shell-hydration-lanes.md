---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Hydration that waits

- Fix the server HTML disappearing while the root waited to hydrate, or to recover from a mismatch, and other work arrived: a streamed `Suspense` boundary completed, an `Activity` that the server hid was visible on the client, a component called its state setter early, or `root.render` received another element.
- Fix rendering forever when such an `Activity` hydrated while an update without a `Suspense` boundary was suspended.
