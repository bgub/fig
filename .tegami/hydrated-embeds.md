---
packages:
  "@bgub/fig-dom":
    type: patch
---

## Embedded content loading twice

- Fix `iframe`, `object`, `embed`, `img` and `video` elements in server HTML loading a second time when they hydrated. Hydration no longer writes attributes that already have the right value.
