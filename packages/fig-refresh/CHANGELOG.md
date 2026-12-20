## @bgub/fig-refresh@2.1.0

### Harden Fast Refresh lifecycle, boundary validation, and cross-file custom hooks

- **Reconciler (`@bgub/fig-reconciler`):** Track all dev roots via `WeakRef` so lazy/code-split roots created before `virtual:fig-refresh` loads still refresh without retaining un-unmounted test roots; replace transient global `staleFamilies` tracking with persistent per-family epochs to avoid post-commit double-remount loops and delayed Suspense/Activity hook mismatches; recover tripped `ErrorBoundary` instances and crashed roots on the next refresh; invalidate `useMemo`, `useCallback`, and effect hooks once on in-place refreshes; and keep suspended `Suspense` fallbacks intact when hidden primaries refresh.
- **Refresh runtime (`@bgub/fig-refresh`):** Export `isRefreshBoundary` for validating updated module namespaces and add optional runtime `getCustomHooks` signature resolution on `setSignature` so components calling imported library or cross-file custom hooks preserve state across compatible edits.
- **Vite plugin (`@bgub/fig-vite`):** Require exported components before self-accepting (preventing zero-export entry points from re-running `createRoot`), validate updated exports in `import.meta.hot.accept` and call `import.meta.hot.invalidate` on incompatible export changes, emit signatures for custom-hook modules and `getCustomHooks` for module-scoped external hooks, scope signature binding keys to stateful hooks, preserve query strings in family IDs, normalize `/@fs/` imports across platforms, support anonymous default-exported components and ES decorators, and pre-filter non-component/non-hook modules before invoking Babel.

## @bgub/fig-refresh@2.0.2

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-refresh@0.1.1

### Document every JSR entrypoint and exported symbol

All Fig packages now publish module documentation for every JSR entrypoint and
API documentation for their exported symbols. This makes the generated JSR
reference complete and improves package discovery and quality scores.

## @bgub/fig-refresh@0.1.0

### Let tooling and adapters follow independent release trains

Fast Refresh and Vite now accept compatible runtime releases instead of
requiring the same exact Fig version. The TanStack Router and Start adapters do
the same while remaining pinned to matching versions within each adapter pair.

### Publish stable pre-1.0 releases

Fig's runtime, tooling, and TanStack adapter packages now publish without an
`alpha` prerelease suffix. Patch releases preserve compatibility within their
current `0.x` minor line; minor releases may make breaking changes before 1.0.

### Renderers now install their reconciler implementation

Fig DOM and Fast Refresh now depend on their exact reconciler version directly.
Applications no longer need to install `@bgub/fig-reconciler` alongside Fig DOM;
the reconciler remains a direct dependency only for custom-renderer authors.

Fast Refresh connects to Fig DOM through a renderer-owned adapter, ensuring its
family resolver and scheduled updates always reach the same reconciler instance
even when development tooling resolves through a separate package graph.

## @bgub/fig-refresh@0.1.0-alpha.3

### Renderers now install their reconciler implementation

Fig DOM and Fast Refresh now depend on their exact reconciler version directly.
Applications no longer need to install `@bgub/fig-reconciler` alongside Fig DOM;
the reconciler remains a direct dependency only for custom-renderer authors.

Fast Refresh connects to Fig DOM through a renderer-owned adapter, ensuring its
family resolver and scheduled updates always reach the same reconciler instance
even when development tooling resolves through a separate package graph.

## @bgub/fig-refresh@0.1.0-alpha.0 (alpha)

### Initial alpha release

First public alpha release of Fig.
