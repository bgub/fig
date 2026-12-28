---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Reordering content that has not hydrated

- Fix a new item landing after a `Suspense` boundary that was still waiting to hydrate, when it was inserted before it.
- Fix a `Suspense` boundary that kept its old place when it was moved while waiting to hydrate.
- Fix server-rendered content of a hidden `Activity` that got lost, repeated or left in its `<template>` when the `Activity` was shown and moved in the same update.
- Custom renderers that hydrate `Suspense` can add `insertDehydratedSuspenseBoundary` to support these moves.
