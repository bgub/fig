---
packages:
  "@bgub/fig-headless":
    replay:
      - exit-prerelease(npm:@bgub/fig-headless)
---

## Menubars and more predictable widget interactions

The menu entry now exports `useMenubar` and `Menubar`. Menus support item-level `onSelect` and expose `data-highlighted` on the focused enabled item. Context menus skip disabled actions during navigation.

Number Field preserves untouched values and uses the native step base. It clamps and snaps edits on commit by default, adds Page Up, Page Down, Home and End, and repeats held steps. Use `allowOutOfRange: true` and `snapOnStep: false` to keep raw edits for validation.

Popover adds title and description parts and returns focus to the trigger when dismissed from inside. Native autofocus in a portaled child keeps its parent popover open. Popover and Select close when focus leaves, including when focus moves out of a portaled child popup. Select restores the selected highlight, exposes placeholder state and excludes disabled values from submission. List navigation handles rapid keys, Command skips filtered items and supports Home and End, Field preserves authored invalid state, and popup positioning respects authored overflow.
