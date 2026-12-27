---
packages:
  "@bgub/fig-server":
    type: patch
---

## Late content in a hidden Activity

- Fix streamed content that never reached its place in a hidden `Activity`. A nested hidden `Activity` stayed on its fallback after a reveal, and content that suspended without its own `Suspense` boundary went missing.
