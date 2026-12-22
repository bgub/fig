---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Fix out-of-sync state after a Suspense boundary falls back

- Components inside a Suspense boundary no longer reveal one update behind the rest of the page. This happened when the boundary suspended before rendering them and another update of the same priority arrived during that render.
