---
packages:
  "@bgub/fig-dom":
    type: patch
---

## Make controlled input events cheaper

Restoring a controlled input after an edit no longer costs as much as running a second event handler.
