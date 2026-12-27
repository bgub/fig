---
packages:
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Portals during hydration

- Fix portals that render while the page hydrates. Their content tried to match the page's server HTML, so Fig threw that HTML away and rendered on the client. A hidden `Activity` in a portal could also take the server HTML of one in the page.
- Fix a blank page or leftover server HTML when a component in a hidden `Activity` threw or suspended as the `Activity` was first revealed, and a boundary inside it caught that.
