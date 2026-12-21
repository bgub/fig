---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Prevent infinite updates from uncached external store snapshots

Fig now throws during development rendering when consecutive `getSnapshot` calls disagree. In all builds, repeated store changes between render and subscription hit the maximum update depth instead of hanging the tab.
