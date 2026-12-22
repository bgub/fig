---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Smaller reconciler

- Simplify how the reconciler tracks updates that arrive during a yielded render, reducing bundle size without changing behavior.
- Check that a custom renderer implements the host methods a feature needs only in development, and name the missing method in the error. Production builds no longer run these checks.
