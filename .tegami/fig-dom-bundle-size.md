---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Shrink `@bgub/fig-dom` bundle size and improve tree-shaking

- **`@bgub/fig-dom`**: Mark `@bgub/fig-dom` `"sideEffects": false`, lazily initialize `domRenderer` and `on()`'s mixin, and split hydration-only host hooks, early-event adoption, suspense markers, and streamed-data wiring into an internal `hydration.ts` module so `createRoot`-only bundles tree-shake hydration and Payload code cleanly (cutting `Fig DOM createRoot without View Transitions` by ~2.0 kB br and `createRoot` standalone by ~20.6% br).
- **`@bgub/fig-dom`**: Deduplicate `payload-key.ts` against `@bgub/fig/internal`'s `encodePayloadValueWithGraph`, unify persistent-resource lookup/registration and collapse `MetadataClaims` into lean helpers in `asset-resources.ts` / `metadata-claims.ts`, compact event classification tables and flatten `event-propagation.ts` (eliminating per-event restore closures and skipping `currentTarget` patching for direct listeners), replace `focus.ts` boundary closure factories with plain boundary descriptors, simplify `bind.ts` reconciliation (single `Map`, numeric callback keys, fast path for single callbacks), deduplicate `form-controls.ts`/`props.ts`/`styles.ts`/`suspense-markers.ts`, and omit dev-only nesting validators from production `hostConfig`.
- **`@bgub/fig`**: Add optional `sortKeys` mode to `PayloadGraphEncodeContext` and deduplicate payload graph registration helpers in `payload-format.ts` so `@bgub/fig-dom` can reuse the shared encoder for canonical Payload component keys.
