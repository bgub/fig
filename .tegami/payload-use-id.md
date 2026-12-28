---
packages:
  "@bgub/fig":
    type: minor
  "@bgub/fig-server":
    type: minor
  "@bgub/fig-reconciler":
    type: minor
  "@bgub/fig-dom":
    type: minor
---

## Ids in styled server payloads

- Fix `useId` returning different ids on the server and in the browser when a payload part or a client component declares a stylesheet or another delivery asset.
- Keep content mounted when a payload refresh adds or drops a stylesheet.
- Keep the state of a client component with assets when its payload refreshes and `resolveClientReference` is a plain function that returns the component directly.
- `decodePayloadStream` now always resolves to an element that holds the payload's assets, with the rendered content as its children. Render the result instead of reading its `type` or `props`.
- The same applies to a promise in a prop that resolves to an element. Other promised data keeps its shape. Before, server rendering replaced it with an assets element if an element inside it was styled.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding has changed. Fig DOM now expects `codec=json3` and rejects responses labeled `codec=json2` before decoding.
