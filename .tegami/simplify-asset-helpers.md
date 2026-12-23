---
packages:
  "@bgub/fig":
    type: patch
---

## Shrink asset helpers and built-in components

Stylesheet, preload, module preload, and preconnect assets share one code path, and bundlers can drop built-in components such as `Activity` when an app does not use them.
