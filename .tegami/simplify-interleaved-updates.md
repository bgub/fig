---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Smaller reconciler

- Simplify how the reconciler tracks updates that arrive during a yielded render, reducing bundle size.
- Fix a component inside a Suspense boundary briefly showing older state than the rest of the page, when an interrupted render had been about to show that boundary's fallback.
- Check that a custom renderer implements the host methods a feature needs only in development, and name the missing method in the error. Production builds no longer run these checks.
