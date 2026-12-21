---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Align SSR style serialization with DOM rendering

Server rendering now ignores numeric and bigint style values and warns in development, just like the DOM renderer. Server rendering and hydration agree on CSS names for `cssFloat` and vendor-prefixed properties.
