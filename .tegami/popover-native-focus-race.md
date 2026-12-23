---
packages:
  "@bgub/fig-headless":
    replay:
      - exit-prerelease(npm:@bgub/fig-headless)
---

## Preserve native focus moves before Popover open commits

`usePopover` no longer re-focuses `[autofocus]` on commit when native `showPopover()` already handled initial autofocus, preventing focus from being stolen back from controls focused before the open render commits. `usePopupParts` also observes document `focusin` during pending native opens so tabbing out before commit still dismisses the popup.
