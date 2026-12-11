---
packages:
  "@bgub/fig-tanstack-router":
    type: patch
---

## Keep `Link` state `bind` slots stable and preserve `store.subscribe` receiver

- Keep `Link` base `bind` and `activeProps`/`inactiveProps` `bind` (and server `mix`) in fixed array slots instead of collapsing through `combinePropPair`, so toggling a conditional base `bind` does not abort and re-run state `bind` callbacks.
- Invoke `store.subscribe!(onChange)` directly with `[store]` as the `useCallback` dependency in `useReadableStore` so prototype-based stores retain `this` binding and resubscribe when instances change.
