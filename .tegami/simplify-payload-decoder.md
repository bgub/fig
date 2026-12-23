---
packages:
  "@bgub/fig":
    type: patch
---

## Shrink and speed up the Payload decoder

The Payload decoder uses less code, and large payloads that arrive in several chunks decode faster.

`decodePayloadStream` now throws when its stream is already locked by another reader. Previously the returned promise never settled.
