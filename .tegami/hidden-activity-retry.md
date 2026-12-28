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
