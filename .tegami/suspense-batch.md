---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Keep Suspense updates together

- Prevent a Suspense boundary from revealing part of a discarded batch while a sibling is still suspended.
