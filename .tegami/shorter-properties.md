---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Smaller production build

- Internal properties of fibers and roots have short names in the production build. This makes an app's Fig code about 3.5% smaller after gzip.
