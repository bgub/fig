---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Bound runaway synchronous work in `act()`

`act()` now rejects with a diagnostic when synchronous work repeatedly refills its queue and prevents it from settling.
