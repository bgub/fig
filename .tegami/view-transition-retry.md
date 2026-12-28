---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## ViewTransition next to suspended content

- Fix a crash that emptied the page when a `ViewTransition` came after a component or promise that suspended in the same `Suspense` boundary.
- A `ViewTransition` that was waiting with the rest of its boundary now enters when the content is revealed. It was treated as an update, or as an exit if the same render removed it.
- A `ViewTransition` in an `Activity` that became hidden before the content was revealed no longer animates, or takes the name of one that leaves.
