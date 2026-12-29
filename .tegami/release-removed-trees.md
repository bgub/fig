---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Release removed trees

- Code that still holds a state setter of a removed component no longer keeps the whole removed tree, its DOM and its data in memory. Neither does a promise that a removed `Suspense` still waits for.
