---
packages:
  "@bgub/fig-tanstack-router":
    type: patch
---

## Speed up links and head tags in the router adapter

`Link` mounts faster, route head tags render faster, and apps that do not use `useBlocker` no longer bundle its navigation bookkeeping.
