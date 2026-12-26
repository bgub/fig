---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Keep content that replaces hydrated text

- Fix elements that were hydrated with only text and lost their content on a later update, after that text was replaced with elements or removed.
