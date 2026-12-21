---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

`act()` now rejects with a diagnostic when synchronous work repeatedly refills its queue and prevents it from settling.
