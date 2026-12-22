---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Smaller update queue handling

- Simplify how the reconciler tracks updates that arrive during a yielded render, reducing bundle size without changing behavior.
