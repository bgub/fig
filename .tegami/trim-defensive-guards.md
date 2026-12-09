---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
  "@bgub/fig-headless":
    type: patch
  "@bgub/fig-tanstack-router":
    type: patch
  "@bgub/fig-tanstack-start":
    type: patch
  "@bgub/fig-refresh":
    type: patch
  "@bgub/fig-vite":
    type: patch
---

## Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.
