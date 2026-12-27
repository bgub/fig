---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Suspended updates with a deferred value

- Fix rendering forever when an urgent and a normal update both suspended without a `Suspense` boundary and a component used `useDeferredValue`.
