---
packages:
  "@bgub/fig-server":
    type: patch
---

## Faster server rendering

- Rendering to HTML takes about 30% less time. Tags are looked up once, and neighboring markup is joined as it is written. `renderToHtml`, `renderToDocumentHtml` and `prerender` build their string directly instead of encoding it to bytes and decoding it again.
