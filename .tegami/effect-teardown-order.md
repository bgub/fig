---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Run effect aborts children-first and before setups

Effect phases (`useBeforeLayout`, `useBeforePaint`, and `useReactive`) now execute children-first and run every abort in a phase before any setup begins, matching React so sibling resource handoffs cannot be clobbered. Subtree deletions, root unmounts, and Activity/Suspense hides also abort children before their parents.
