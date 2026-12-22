---
packages:
  "@bgub/fig":
    type: patch
---

## Reload hydrated data invalidated before its first read

- Invalidating a hydrated or awaited transfer form before a resource consumes it now discards the form, so the next load fetches a live value instead of rebuilding the old one and marking it fresh.
- Invalidating a key whose streamed transfer form is still on its way now drops that form when it arrives, even if nothing had read the key yet. An explicit `hydrate` after the invalidation still applies.
- A streamed transfer form that arrives after its key got a value another way is always dropped, so it can no longer replace newer data after an invalidation or eviction.
