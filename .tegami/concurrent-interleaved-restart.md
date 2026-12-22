---
packages:
  "@bgub/fig-reconciler": patch
---

### Bug Fixes

- Buffer hook updates dispatched while a concurrent render is yielded in an interleaved queue until the render finishes or resets, preventing torn commits when a same-lane batch arrives between time slices.
