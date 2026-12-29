---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Faster first renders

- Open large pages about 15 to 20% faster. New elements without events or binds are no longer visited a second time, and Fig looks at the clock and the document less often while it creates elements.
