---
packages:
  "@bgub/fig-tanstack-router":
    type: patch
---

## Remove stale development CSS after hydration

TanStack Start now hands stylesheet updates over to Vite after hydration, so deleting a CSS declaration during hot reload takes effect without a page refresh.
