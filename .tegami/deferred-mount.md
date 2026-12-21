---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Retry suspended initial values in useDeferredValue

When a mount suspends without a Suspense boundary, Fig can now show the initial value as soon as its data resolves while the final value is still loading. This also prevents `act()` from looping on the suspended mount.
