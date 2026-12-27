---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Hidden Activity inside a visible one

- Fix the hydration mismatch when a hidden `Activity` came first inside a visible one, or right after a visible one that rendered nothing. The visible `Activity` took the hidden one's server HTML.
