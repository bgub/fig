---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Hydration that waits

- Fix the server HTML disappearing while the root was still hydrating in `flushSync` or a transition, when a streamed `Suspense` boundary completed or an `Activity` that the server hid was visible on the client.
- Fix rendering forever when such an `Activity` hydrated while an update without a `Suspense` boundary was suspended.
