---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-tanstack-router":
    type: patch
---

## Fix protocol edge cases in data store, view transitions, and router blockers

- `@bgub/fig-reconciler`: preserve pre-install `hydrate`, `hydrateMissing`, `awaitTransferForms`, `releaseTransferForms`, `invalidateDataKey`, and `invalidateDataPrefix` ordering in `createRootDataStore` instead of dropping pre-install invalidations.
- `@bgub/fig-dom`: re-check the document view-transition lock inside `commitViewTransition`'s `run()` so multiple commits chained behind the same active transition serialize instead of running concurrently.
- `@bgub/fig`: stop a watch after `watch.fail()` rejects a value-less entry (including push-only watches held by a render read or subscriber) instead of leaving the watch controller live.
- `@bgub/fig`: keep preload retention timers armed across speculative `readData` until commit and evict orphaned pending loads when speculative retainers are released after expiry.
- `@bgub/fig-tanstack-router`: skip navigation blockers that were unregistered while an earlier async blocker was awaiting.
