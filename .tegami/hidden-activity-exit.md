---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Skip exits for hidden ViewTransition boundaries

When an Activity reveals and replaces a keyed ViewTransition in the same commit, only the new boundary enters. The previously hidden boundary no longer fires an exit callback.
