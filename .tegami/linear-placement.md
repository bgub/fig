---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Content that appears in many empty components

- Fix an update that got much slower the more neighboring components went from rendering nothing to rendering an element. With 8,000 of them, it takes 7 ms instead of 168.
