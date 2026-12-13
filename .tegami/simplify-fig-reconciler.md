---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Simplify reconciler, data-store, and hydration internals

- Simplify Suspense capture, commit-phase flag gating, hydration scope ownership, lane selection, and root-scoped hidden-boundary tracking in `@bgub/fig-reconciler`.
- Preserve already-hydrated root DOM when recovering from an Activity hydration mismatch, reactivate selective hydration listeners before bindings run on Activity reveal, and track suspended data holds per lane.
- Centralize data-resource settlement transitions and single-pass subscription diffs in `@bgub/fig`, harden reentrant `equals` and aborted dependent-lookup edge cases, and unify transition settlement observation.
- Support selective hydration listener reactivation in `@bgub/fig-dom`.
