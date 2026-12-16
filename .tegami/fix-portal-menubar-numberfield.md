---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-headless":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Fix shared portal targets and headless widget updates

- Nested portals can share a target such as `document.body`. Events follow each child's logical ancestors once in each phase.
- Menubar triggers can read the bar and menu from separate context providers without causing a render loop.
- Controlled Number Field edits snap and clamp before blur validation even when input and blur occur in the same task.
