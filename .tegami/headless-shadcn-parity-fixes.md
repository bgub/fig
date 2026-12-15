---
packages:
  "@bgub/fig-headless":
    type: minor
---

## Menubars and more predictable widget interactions

The menu entry now exports `useMenubar` and `Menubar`. Menus support item-level `onSelect` and pointer highlighting. Context menus skip disabled actions during navigation.

Number Field clamps and snaps edits on commit by default, adds Page Up, Page Down, Home and End, and repeats held steps. Use `allowOutOfRange: true` and `snapOnStep: false` to keep raw edits for validation.

Popover adds title and description parts, initial focus and focus return. Popover and Select close when focus leaves. Select restores the selected highlight, exposes placeholder state and excludes disabled values from submission. List navigation handles rapid keys, Command skips filtered items and supports Home and End, Field preserves authored invalid state, and popup positioning respects authored overflow.
