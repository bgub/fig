---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Items slide away from an inserted item

- `ViewTransition` items now slide to their new place when a sibling is inserted next to them, as they already did for removals and reorders. Before, they jumped.
- Fix the whole page fading, and the next transition waiting for it, when a sibling was removed and no `ViewTransition` moved.
- Start transitions in long lists much sooner. Items that move from more than a screen away no longer slide; if they land in view, they fade in there.
