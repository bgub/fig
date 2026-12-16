---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
  "@bgub/fig-tanstack-start":
    type: patch
---

## Speed up Payload rendering and refreshes

Encode elements and special values as compact JSON tuples and decode fresh props in place. Preserve sparse data arrays and own `__proto__` properties through Payload, cache keys, and document hydration.

Failed promise props no longer break siblings that share an object. Decoding now stops at malformed rows, including duplicate object definitions and invalid element types or props.

Deploy the server and browser packages together and invalidate cached Payload responses. The internal wire encoding and generated Payload cache keys have changed. Fig DOM now expects `codec=json2` and rejects responses labeled `codec=json` before decoding.
