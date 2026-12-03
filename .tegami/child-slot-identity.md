---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Keep sibling state when a conditional child appears

An unkeyed child now keeps its identity when an earlier sibling switches
between rendering nothing and rendering something. `{open && <Panel />}<Counter />`
no longer remounts `Counter`, and an unkeyed sibling after a growing array
keeps its state. This matches React.
