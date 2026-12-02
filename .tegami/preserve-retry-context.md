---
packages:
  "@bgub/fig":
    type: patch
  "@bgub/fig-reconciler":
    type: patch
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Preserve async context across Suspense retries

Keep HTML and Payload retries in their originating request context when custom
thenables settle inside a different request. Client root pings and committed
boundary retries also preserve the context where their listeners were attached,
so scheduling retains the originating interaction attribution.

Retry notifications now pass through a native promise reaction, including for
synchronously notifying thenables. Fulfillment and rejection each wake a listener
at most once without adopting the settlement value.
