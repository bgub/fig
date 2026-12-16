---
packages:
  "@bgub/fig":
    type: minor
  "@bgub/fig-reconciler":
    type: minor
  "@bgub/fig-server":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-vite":
    type: patch
---

## Add `useOptimistic`

- Use `useOptimistic(value)` to show a temporary value during a transition or action. Its setter accepts a value or an updater, just like `useState`.
- Fig replays optimistic updates over new values, keeps them visible during preserved Suspense retries, and removes them when the owning transition commits or is cancelled.
- HTML rendering returns the supplied value. Payload rendering rejects the hook in development. DevTools reports the displayed value and Fig Refresh recognizes the hook.
