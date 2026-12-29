---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Less memory for new elements

- Open large pages about 5 to 10% faster, with about 12% less memory to clean up afterwards. Elements with event handlers gain the most.
