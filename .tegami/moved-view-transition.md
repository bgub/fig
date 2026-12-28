---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## ViewTransition inside a moved element

- Fix a `ViewTransition` that played its enter animation instead of moving, when an element around it was reordered and the content between them did not change.
