---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Typing next to a page that is opening

- Fix a transition that could take 5 seconds or more to show a page while someone types into a field in the same component. Fig now recognizes equal elements after an interruption and keeps what they had already rendered.
