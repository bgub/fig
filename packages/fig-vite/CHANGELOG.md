## @bgub/fig-vite@2.1.0

### Harden Fast Refresh lifecycle, boundary validation, and cross-file custom hooks

- **Reconciler (`@bgub/fig-reconciler`):** Track all dev roots via `WeakRef` so lazy/code-split roots created before `virtual:fig-refresh` loads still refresh without retaining un-unmounted test roots; replace transient global `staleFamilies` tracking with persistent per-family epochs to avoid post-commit double-remount loops and delayed Suspense/Activity hook mismatches; recover tripped `ErrorBoundary` instances and crashed roots on the next refresh; invalidate `useMemo`, `useCallback`, and effect hooks once on in-place refreshes; and keep suspended `Suspense` fallbacks intact when hidden primaries refresh.
- **Refresh runtime (`@bgub/fig-refresh`):** Export `isRefreshBoundary` for validating updated module namespaces and add optional runtime `getCustomHooks` signature resolution on `setSignature` so components calling imported library or cross-file custom hooks preserve state across compatible edits.
- **Vite plugin (`@bgub/fig-vite`):** Require exported components before self-accepting (preventing zero-export entry points from re-running `createRoot`), validate updated exports in `import.meta.hot.accept` and call `import.meta.hot.invalidate` on incompatible export changes, emit signatures for custom-hook modules and `getCustomHooks` for module-scoped external hooks, scope signature binding keys to stateful hooks, preserve query strings in family IDs, normalize `/@fs/` imports across platforms, support anonymous default-exported components and ES decorators, and pre-filter non-component/non-hook modules before invoking Babel.

## @bgub/fig-vite@2.0.3

### Add `useOptimistic`

- Use `useOptimistic(value)` to show a temporary value during a transition or action. Its setter accepts a value or an updater, just like `useState`.
- Fig replays optimistic updates over new values, keeps them visible during preserved Suspense retries, and removes them when the owning transition commits or is cancelled.
- HTML rendering returns the supplied value. Payload rendering rejects the hook in development. DevTools reports the displayed value and Fig Refresh recognizes the hook.

## @bgub/fig-vite@2.0.2

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-vite@2.0.1

### Support patched Vite source-map types

Copy Babel source-map ignore lists into mutable arrays so the refresh plugin remains compatible with the source-map types used by patched Vite 8.2.4.

## @bgub/fig-vite@0.1.0

### Let tooling and adapters follow independent release trains

Fast Refresh and Vite now accept compatible runtime releases instead of
requiring the same exact Fig version. The TanStack Router and Start adapters do
the same while remaining pinned to matching versions within each adapter pair.

### Publish stable pre-1.0 releases

Fig's runtime, tooling, and TanStack adapter packages now publish without an
`alpha` prerelease suffix. Patch releases preserve compatibility within their
current `0.x` minor line; minor releases may make breaking changes before 1.0.

### Refresh resolves the app's renderer runtime

`figRefresh` now imports `@bgub/fig-dom/refresh` through its bare specifier
rather than a resolved `/@fs/` path, so app-level aliases, dedupe, and
prebundling apply and the refresh scheduler cannot be instantiated twice.

### TanStack Start's client graph is prebundled

The TanStack Start adapter now prebundles `@tanstack/start-client-core` in
development while leaving its application-bound router and Start imports as
external Vite modules. This reduces the module-request waterfall without
freezing generated app entries or the linked Fig adapter packages. Production
continues to use Vite's normal application bundling.

### Avoid redundant Vite transforms

Production builds now rely on Vite's scope-aware `__FIG_DEV__` replacement
instead of running an additional Babel pass. Development loads the refresh
transformer only when a matching application module needs it.

### Use one data-resource API in every environment

`dataResource` now covers shared, browser, and server-only loaders without a
second API. Server-only loaders belong behind the framework's server module
boundary; browser code uses an explicit key-only resource when it needs the
same hydrated value.

The pass-through `serverDataResource` API, `@bgub/fig/server` entry point,
`figData` Vite transform, and generated browser resource stubs are removed.

### TanStack Start gains state-preserving Fast Refresh

The TanStack Start Vite adapter now installs Fig Fast Refresh automatically.
Component edits update in place and preserve hook state in accepted modules.

`@bgub/fig-vite` is now a public package containing the reusable Fast Refresh
and server data-resource transforms.

### Let Fig's Vite integration own runtime configuration

The new `fig()` Vite integration defines Fig's development gate and installs
Fast Refresh. TanStack Start composes it automatically, so applications no
longer need to configure Fig's compile-time mode or SSR package bundling
themselves.

`@bgub/fig-vite` now uses the application's Fig DOM renderer as a peer instead
of installing a private renderer copy.

The development gate follows Vite's command rather than its mode: serving
enables development behavior, while builds—including `--mode development`—strip
it from production output.

Published npm packages now expose development artifacts through a Fig-owned
condition, allowing the Vite integration to enable diagnostics and Fast Refresh
for ordinary installs while explicit static overrides remain authoritative and
default production imports retain their previous dead-code elimination. A
static `false` override also disables Fast Refresh instrumentation.

## @bgub/fig-vite@0.1.0-alpha.6

### Avoid redundant Vite transforms

Production builds now rely on Vite's scope-aware `__FIG_DEV__` replacement
instead of running an additional Babel pass. Development loads the refresh
transformer only when a matching application module needs it.

## @bgub/fig-vite@0.1.0-alpha.3

### Let Fig's Vite integration own runtime configuration

The new `fig()` Vite integration defines Fig's development gate and installs
Fast Refresh. TanStack Start composes it automatically, so applications no
longer need to configure Fig's compile-time mode or SSR package bundling
themselves.

`@bgub/fig-vite` now uses the application's Fig DOM renderer as a peer instead
of installing a private renderer copy.

The development gate follows Vite's command rather than its mode: serving
enables development behavior, while builds—including `--mode development`—strip
it from production output.

Published npm packages now expose development artifacts through a Fig-owned
condition, allowing the Vite integration to enable diagnostics and Fast Refresh
for ordinary installs while explicit static overrides remain authoritative and
default production imports retain their previous dead-code elimination. A
static `false` override also disables Fast Refresh instrumentation.

## @bgub/fig-vite@0.1.0-alpha.1

### Refresh resolves the app's renderer runtime

`figRefresh` now imports `@bgub/fig-dom/refresh` through its bare specifier
rather than a resolved `/@fs/` path, so app-level aliases, dedupe, and
prebundling apply and the refresh scheduler cannot be instantiated twice.

### TanStack Start's client graph is prebundled

The TanStack Start adapter now prebundles `@tanstack/start-client-core` in
development while leaving its application-bound router and Start imports as
external Vite modules. This reduces the module-request waterfall without
freezing generated app entries or the linked Fig adapter packages. Production
continues to use Vite's normal application bundling.

### Use one data-resource API in every environment

`dataResource` now covers shared, browser, and server-only loaders without a
second API. Server-only loaders belong behind the framework's server module
boundary; browser code uses an explicit key-only resource when it needs the
same hydrated value.

The pass-through `serverDataResource` API, `@bgub/fig/server` entry point,
`figData` Vite transform, and generated browser resource stubs are removed.

### TanStack Start gains state-preserving Fast Refresh

The TanStack Start Vite adapter now installs Fig Fast Refresh automatically.
Component edits update in place and preserve hook state in accepted modules.

`@bgub/fig-vite` is now a public package containing the reusable Fast Refresh
and server data-resource transforms.

## @bgub/fig-vite@0.1.0-alpha.0 (alpha)

### Initial alpha release

Fig Fast Refresh and server data-resource transforms for Vite.

# Changelog
