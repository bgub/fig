---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Block JavaScript URLs in host attributes

Fig now replaces `javascript:` URLs in `href`, `src`, `action`, `formaction`, and `xlink:href` with a URL that throws when used. This applies to client mounts, updates, and server-rendered HTML.
