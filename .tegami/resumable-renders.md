---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Resumable renders

- When a render is interrupted, suspends, or read a value that changed, keep the components that already finished and only run the others again.
- Fix hot refresh bringing back the old version of a new component whose render or view transition was not finished.
