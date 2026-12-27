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

- Fix `useId` returning different ids on the server and in the browser when a payload part or a client component declares a stylesheet or another delivery asset.
- Keep content mounted when a payload refresh adds or drops a stylesheet.
- Keep the state of a client component with assets when its payload refreshes and `resolveClientReference` is a plain function that returns the component directly.
- `decodePayloadStream` now always resolves to an element that holds the payload's assets, with the rendered content as its children. Render the result instead of reading its `type` or `props`.
- Payload model rows have a new `node` field. Deploy matching versions of the server and the browser code, and discard cached payload responses.
