---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Preserve inline CSS and JavaScript during server rendering

Keep operators such as `>` and `&&` intact in HTML script and style text, protect against premature closing tags, and recognize the escaped source during hydration.
