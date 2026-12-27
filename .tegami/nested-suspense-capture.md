---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Nested Suspense in content that was never shown

- Fix a development crash that emptied the page when a nested `Suspense` suspended in the update that first revealed its outer boundary.
- Fix a transition that kept the outer fallback on screen in that case. The content now appears, with the nested boundary's fallback.
