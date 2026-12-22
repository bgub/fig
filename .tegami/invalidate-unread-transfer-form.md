---
packages:
  "@bgub/fig":
    type: patch
---

## Reload hydrated data invalidated before its first read

- Invalidating a hydrated or awaited transfer form before a resource consumes it now discards the form, so the next load fetches a live value instead of rebuilding the old one and marking it fresh.
