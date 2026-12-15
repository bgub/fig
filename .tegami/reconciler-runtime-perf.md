---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Optimize reconciler and element creation runtime performance

- Replace linked-list hook storage in `@bgub/fig-reconciler` with copy-on-write hook arrays, track dirty queued hooks directly on `RenderAttempt`, and gate live-hook commit/teardown walks with `LiveHookStaticFlag`.
- Add zero-allocation empty and single-child reconciliation paths, avoid redundant `reconcileCurrentChildren` calls on text-content host leaves, reuse unchanged `TextTag` props, and prune `lazilyPropagateParentContextChanges` when `contextMask === 0`.
- Thread `root` through commit mutation walks, gate portal scans with `PortalStaticFlag`, fold transient flag clearing into preassembled host subtree commitment, hoist the render-loop `try/catch`, move `dataDependenciesDirty` into `DataDependencyFlag`, and skip unused data-dependency bookkeeping when a renderer has no data reads.
- Optimize `createElement`, `jsx`, brand checks, and `collectArrayChildren` in `@bgub/fig` to avoid rest-array allocations, prototype-chain `"$$typeof" in value` checks, and redundant `mix` lookups.
