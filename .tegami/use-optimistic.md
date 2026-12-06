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
---

## Add `useOptimistic` hook

- Add `useOptimistic(value)` to `@bgub/fig` using Fig's `StateSetter<S>` contract for transition- and action-scoped optimistic UI overlays.
- Optimistic updates render immediately at sync priority, rebase updater functions onto newer committed values while in flight, stay visible across preserved Suspense retries, and commit or revert atomically when their owning transition settles, fails, is superseded, or hides.
- Report `"optimistic"` hooks in DevTools snapshots, render passthrough values during HTML SSR, and reject `useOptimistic` during Payload rendering in development.
