---
packages:
  "@bgub/fig-tanstack-router":
    type: patch
---

## Keep route swaps inside the navigation transition and forward view-transition types

- `RouterProvider` now owns the rendered match snapshot in lane-aware Fig state instead of reading live per-match external stores during render. `Matches`, `Outlet`, `Match`, `HeadContent`, `Scripts`, `useMatches`, and route-match hooks (including cross-route `{ from }` reads) all read from that snapshot, while `Transitioner` syncs non-navigation store updates (such as background reloads) only when no transition commit is pending. Urgent updates (such as Router Core's `isFetching` updates during `beforeLoad`) can no longer commit the next route synchronously and skip `<ViewTransition>` morphs or Suspense semantics on cached, preloaded, param-only, or back/forward navigations.
- Pending UI offered by Router Core after `pendingMs` now commits urgently so routes sharing a `Suspense` boundary reveal their fallback.
- `viewTransition: { types }` on `navigate`, `<Link>`, and `defaultViewTransition` now resolves transition types and forwards them to Fig's `transition(..., { types })`.
