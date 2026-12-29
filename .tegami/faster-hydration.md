---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Faster hydration

- Hydration reads each server element fewer times, and handles an element whose children are only text the same way as one that mounts on the client. Hydration takes about 7% less time, and later updates to a hydrated page about 20% less.
- Custom renderers receive the element's `type` as the third argument to `commitHydratedInstance`, and can add `hasOnlyText(instance)` to hydrate text without a text fiber.
- Show the text of a `body` whose only child is text when it mounts on the client.
