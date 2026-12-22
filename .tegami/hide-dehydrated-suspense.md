---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Hide server content while Suspense hydrates

Hiding an Activity now immediately hides server-rendered Suspense content inside it. Siblings outside the boundary stay visible and keep their DOM nodes.
