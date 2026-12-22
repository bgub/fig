---
packages:
  "@bgub/fig-reconciler":
    type: patch
---

## Retry Suspense fallbacks when pending pre-fallback batches resolve

When a Suspense boundary falls back while its primary still holds pending updates from another batch (such as an Idle or Transition batch queued while visible or inside a hidden Activity), those lanes are now retained on the Suspense boundary so it retries and reveals atomically once that batch resolves.
