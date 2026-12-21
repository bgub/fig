---
packages:
  "@bgub/fig-dom":
    type: patch
---

## Preserve input values when constraints change

Fig now sets the input type and constraints before applying form state on mount and update. A range input can receive a larger value and maximum together without clipping the value to the old maximum.
