---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Large pages under constant updates

- Fix a transition that could take 5 seconds or more to show a large page, because urgent updates interrupted it more often than Fig could rebuild what had already rendered.
