---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Suspense fallbacks stay mounted while waiting

- Fix a `Suspense` that rebuilt its fallback whenever its first content suspended again, such as when the first of two slow components was ready or the parent re-rendered. Spinners restarted, and inputs in the fallback lost their text and focus.
