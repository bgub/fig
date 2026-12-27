---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-server":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
---

## Ids in styled server payloads

- Fix `useId` returning different ids on the server and in the browser below a payload part, or in a client component, that declares a stylesheet or another delivery asset.
- Keep the state of a client component with assets when its payload refreshes and `resolveClientReference` is a plain function that returns the component directly.
