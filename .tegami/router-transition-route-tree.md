---
packages:
  "@bgub/fig-tanstack-router":
    type: patch
---

## Keep route swaps inside the navigation transition

While a navigation is pending, `Matches`, `Outlet`, and each route's match no longer read the live Router Core stores. The navigation's transition render uses its own matches, and urgent re-renders keep the matches that were on screen when it started. Previously, store updates that land outside the transition (such as a parent route's context after `beforeLoad`) re-rendered the tree urgently and committed the next route synchronously. That skipped shared-element `<ViewTransition>` morphs and other transition semantics on cached, preloaded, param-only, and back/forward navigations.
