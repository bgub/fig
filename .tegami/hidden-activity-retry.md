---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Hidden Activity next to suspended content

- Fix a hidden `Activity` that behaved as if it were visible after its `Suspense` boundary waited on first load. Its components subscribed to external stores, and their stable events received a live signal.
- Fix the development crash that emptied the page the next time such an `Activity` rendered.
- Fix an element that lost its children when it was first shown, if an earlier attempt that suspended had rendered it with `unsafeHTML`.
- Fix urgent updates that arrived late in an `Activity` that became visible while another one around it was still hidden.
