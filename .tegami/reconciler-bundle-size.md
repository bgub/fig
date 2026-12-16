---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Reduce reconciler bundle size and commit overhead

Reuse render bookkeeping across commits, skip coordination work on ordinary
renders, and prune deletion walks for host subtrees without portals or asset
resources. Production builds also shorten private reconciler field names.
