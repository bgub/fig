---
packages:
  "@bgub/fig":
    type: patch
---

## Fix data retention and hydration edge cases

- Cap finite retention at the longest delay `setTimeout` supports (about 24.8 days) instead of evicting almost immediately.
- Keep inactive cleanup scheduled when `refreshData` is called on a resource with no loader.
- Validate every key passed to `hydrate` before writing any entry.
