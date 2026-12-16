## @bgub/fig-tanstack-db@0.1.1

### Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Structure server-only branches (`ServerLink`, `ServerTransitioner`, server route-asset caching, scroll-restoration script injection, and server error rendering) so browser production bundles tree-shake them cleanly while keeping full `@tanstack/store` reactivity interop, trimming `Fig TanStack Router Start surface` brotli size. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, avoid per-render prop cloning and `delete`-induced dictionary transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, a single cancellable pull waiter (avoiding `Promise.race` reaction accumulation), and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement` via spec-identical object rest, remove `Object.entries` tuple allocations and redundant unshared element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and hidden-state/commit tracking in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.

### Update TanStack dependencies to latest releases

- Update `@bgub/fig-tanstack-router` dependencies to `@tanstack/router-core@1.172.0` and `@tanstack/store@0.11.3` (retaining `@tanstack/history@1.162.5`).
- Update `@bgub/fig-tanstack-start` dependencies to `@tanstack/router-core@1.172.0`, `@tanstack/start-client-core@1.170.40`, `@tanstack/start-plugin-core@1.173.1`, and `@tanstack/start-server-core@1.169.46`.
- Update `@bgub/fig-tanstack-db` dependency to `@tanstack/db@1.0.0-rc.1.8`.

## @bgub/fig-tanstack-db@0.1.0

### Publish the TanStack DB adapter

Publish the Fig TanStack DB adapter with per-store client ownership, watched live queries, Suspense and hydration support, capability dependencies, and optional collection row and sync-metadata transfer. Release independently under npm's latest tag.
