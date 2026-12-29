---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Faster effect updates

- Aborting the signal of an effect, event, transition, action, or `bind` callback no longer records a new stack trace. In Chrome, running 1,000 effects again takes about 40% less time.
