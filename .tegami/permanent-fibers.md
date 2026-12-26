---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Permanent fibers and partial children

- Keep one permanent fiber per mounted node and use temporary fibers only for the nodes a render visits, instead of keeping two fiber trees.
- Leave out children without work when a parent bails out or re-renders the same list. Wide lists remember which children have work.
- Fix view transitions that captured an untouched boundary under the name, class, and surfaces of an older render.
