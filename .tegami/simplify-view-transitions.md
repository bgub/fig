---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Speed up View Transition commits

Commits that animate many `ViewTransition` boundaries are several times faster, because every surface is measured before any transition name is written. The planner also uses less code.

An element keeps its own `view-transition-name` and `view-transition-class` when a commit changes them and stops animating that element. Previously the old values were restored.
