---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Revert suspended optimistic updates when the action settles

Suspense restores the committed value without waiting for the discarded optimistic value's data to load.
