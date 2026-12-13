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
  "@bgub/fig-tanstack-router":
    type: patch
  "@bgub/fig-tanstack-start":
    type: patch
  "@bgub/fig-tanstack-db":
    type: patch
---

## Improve runtime performance and shrink TanStack adapter bundles

- **`@bgub/fig-tanstack-router`**: Replace the runtime `@tanstack/store` dependency with a lightweight internal reactive store (`batch`, `createMutableStore`, `createReadonlyStore`), shrinking `Fig TanStack Router Start surface` by ~874 B brotli. Bail out unchanged `<Link>` components on navigation via `useReadableStore` target equality, memoize `<Link>` event mixins, omit undefined optional anchor attributes, eliminate `delete`-induced dictionary-mode transitions in `route-assets`, and cut redundant hooks/closures in `useMatchValue`, `Match`, and `Transitioner`.
- **`@bgub/fig-tanstack-start`**: Optimize `injectPayloadDocument` with native `Uint8Array.prototype.indexOf` marker scanning, single-copy marker injection, reused wake promises, and zero-collector fast-path stream completion.
- **`@bgub/fig-tanstack-db`**: Avoid array allocations in `sameData` structural comparisons, avoid `Promise.all`/`.map` overhead for single-source live queries, and eliminate rest-argument slicing in `liveQuery`.
- **`@bgub/fig`**, **`@bgub/fig-reconciler`**, **`@bgub/fig-dom`**, **`@bgub/fig-server`**: Avoid `delete props.key` slow-mode transitions in `createElement`, remove `Object.entries` tuple allocations and redundant element prop cloning during Payload decoding, fast-path plain `useState` hook cloning and commit acknowledgment in `fig-reconciler`, eliminate key-array allocations in `fig-dom` prop updates, and optimize HTML escaping, attribute serialization, and style/tag/attribute caching in `fig-server`.
