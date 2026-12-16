---
packages:
  "@bgub/fig-headless":
    replay:
      - exit-prerelease(npm:@bgub/fig-headless)
---

## Keep context menus open after right-click

Wait for the matching pointer release when the browser sends `contextmenu` early, so the same click cannot immediately dismiss the menu.
