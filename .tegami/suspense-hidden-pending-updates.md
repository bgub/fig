---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Track pending hook updates when a Suspense primary hides

Pending hook updates queued while a Suspense primary was visible are now tracked when the boundary switches to its fallback, so they are released once their batch commits on the visible tree instead of causing torn frames or dropped updates on reveal.
