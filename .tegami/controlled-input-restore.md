---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Restore controlled inputs after ignored edits

Text inputs, textareas, checkboxes, and radio groups now return to their committed values when an event handler leaves state unchanged. Accepted text edits keep the caret in place.
