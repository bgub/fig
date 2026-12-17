---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-refresh":
    type: minor
  "@bgub/fig-vite":
    type: patch
---

## Harden Fast Refresh lifecycle, boundary validation, and cross-file custom hooks

- **Reconciler (`@bgub/fig-reconciler`):** Track all dev roots via `WeakRef` so lazy/code-split roots created before `virtual:fig-refresh` loads still refresh without retaining un-unmounted test roots; replace transient global `staleFamilies` tracking with persistent per-family epochs to avoid post-commit double-remount loops and delayed Suspense/Activity hook mismatches; recover tripped `ErrorBoundary` instances and crashed roots on the next refresh; invalidate `useMemo`, `useCallback`, and effect hooks once on in-place refreshes; and keep suspended `Suspense` fallbacks intact when hidden primaries refresh.
- **Refresh runtime (`@bgub/fig-refresh`):** Export `isRefreshBoundary` for validating updated module namespaces and add optional runtime `getCustomHooks` signature resolution on `setSignature` so components calling imported library or cross-file custom hooks preserve state across compatible edits.
- **Vite plugin (`@bgub/fig-vite`):** Require exported components before self-accepting (preventing zero-export entry points from re-running `createRoot`), validate updated exports in `import.meta.hot.accept` and call `import.meta.hot.invalidate` on incompatible export changes, emit signatures for custom-hook modules and `getCustomHooks` for module-scoped external hooks, scope signature binding keys to stateful hooks, preserve query strings in family IDs, normalize `/@fs/` imports and respect Vite aliases, support anonymous default-exported components and ES decorators, and pre-filter non-component/non-hook modules before invoking Babel.
