---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Items slide away from an inserted item

- `ViewTransition` items now slide to their new place when a sibling is inserted next to them, as they already did for removals and reorders. Before, they jumped.
- Fix the whole page fading when a sibling was removed and no `ViewTransition` moved.
- Start transitions in long lists much sooner. Items more than a screen away from the viewport no longer take part, unless their own content changed.
