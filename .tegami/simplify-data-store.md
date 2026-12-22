---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Simplify data store internals and reduce bundle size

- Unify data store entry settlement, failure, retention timers, and parked transfer-form resumption while eliminating boxed state wrappers, eager error `WeakSet`s, and redundant key-encoding allocations.
- Pass lanes directly into `publish()` instead of retaining `entry.lane`, preventing stale transition lanes from leaking into later watch failures.
- Share `withDataStore` and move controller attachment helpers into `data.ts` to keep renderer store stubs decoupled from `data-store.ts`.
