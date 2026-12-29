---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
---

## Faster mounting, updates, events, and removals

- Keep event-only `mix={on(...)}` descriptors lazy instead of resolving them into a new props object for every element, and store each element's listeners in an exact-sized array.
- Pass host element types from the reconciler to `finalizeInitialInstance` and `commitUpdate` instead of reading `localName` and `namespaceURI` from the DOM, and cache lower-cased tag/attribute names (bounded to 512 entries).
- Apply initial props directly instead of diffing against empty props, look up each prop once during updates, and check for a `key` prop faster in `createElement`.
- Collect newly mounted hosts that need attachment during commit (`finalizeInitialInstance` returning `true` + optional `attachNewTree` hook on `HostConfig`) and walk only element children when attaching or detaching live subtrees.
