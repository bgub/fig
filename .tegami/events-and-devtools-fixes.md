---
packages:
  "@bgub/fig-dom":
    type: patch
---

## Fix ancestor-portal event deduplication and delegated handler error isolation

- DOM events are no longer dispatched twice when a portal target contains its own Fig root.
- Delegated event handler errors now report globally via `reportError` (matching native listener semantics) without interrupting remaining listeners or aborting event replay.
