## @bgub/fig-headless@0.1.0-alpha.4 (alpha)

### Preserve native focus moves before Popover open commits

`usePopover` no longer re-focuses `[autofocus]` on commit when native `showPopover()` already handled initial autofocus, preventing focus from being stolen back from controls focused before the open render commits. `usePopupParts` also observes document `focusin` during pending native opens so tabbing out before commit still dismisses the popup.

## @bgub/fig-headless@0.1.0-alpha.3 (alpha)

### Fix shared portal targets and headless widget updates

- Nested portals can share a target such as `document.body`. Events follow each child's logical ancestors once in each phase.
- Menubar triggers can read the bar and menu from separate context providers without causing a render loop.
- Controlled Number Field edits snap and clamp before blur validation even when input and blur occur in the same task.

### Keep context menus open after right-click

Wait for the matching pointer release when the browser sends `contextmenu` early, so the same click cannot immediately dismiss the menu.

### Multiple selection, validation and numeric inputs

Select and Combobox accept `multiple: true` for array values and removable selections. Field supports native and asynchronous checks. The new Form and Number Field entries coordinate validated submission and native numeric editing.

### Menubars and more predictable widget interactions

The menu entry now exports `useMenubar` and `Menubar`. Menus support item-level `onSelect` and expose `data-highlighted` on the focused enabled item. Context menus skip disabled actions during navigation.

Number Field preserves untouched values and uses the native step base. It clamps and snaps edits on commit by default, adds Page Up, Page Down, Home and End, and repeats held steps. Use `allowOutOfRange: true` and `snapOnStep: false` to keep raw edits for validation.

Popover adds title and description parts and returns focus to the trigger when dismissed from inside. Native autofocus in a portaled child keeps its parent popover open. Popover and Select close when focus leaves, including when focus moves out of a portaled child popup. Select restores the selected highlight, exposes placeholder state and excludes disabled values from submission. List navigation handles rapid keys, Command skips filtered items and supports Home and End, Field preserves authored invalid state, and popup positioning respects authored overflow.

## @bgub/fig-headless@0.1.0-alpha.2 (alpha)

### Trim defensive guards and simplify package internals

- Remove unreachable runtime guards, duplicate bookkeeping, dead branches, and hot-path throwaway allocations across core, reconciler, DOM, server, router/start, refresh, vite, and headless packages.
- Gate `@bgub/fig-headless` development diagnostic call sites behind `__FIG_DEV__` so production builds strip diagnostics completely, and consolidate DOM registration and listbox option behavior across widgets.

## @bgub/fig-headless@0.1.0-alpha.1 (alpha)

### Preserve popup scrolling and reveal active options

Reveal Select's active option on opening and keyboard navigation without moving
focus away from the trigger or scrolling pointer highlights. Defer Select and
Combobox scrolling until layout and optional positioning have applied their size
constraints, and cancel stale scroll work. Preserve popup scroll offsets during
positioning measurements so constrained content does not snap back while scrolling.

### Add optional popup positioning

Add optional `usePopupPosition` under `@bgub/fig-headless/popup/position` for
viewport-bounded native popups. Support physical and logical sides, alignment,
offsets, configurable viewport padding, flipping, and narrow-screen stacking.
Track layout shifts, clipping, scrolling, resizing, and optional anchor animations.
Preserve authored size constraints and expose placement attributes, anchor
visibility, available dimensions, and transform origins for styling. No positioning
dependency or added code in existing widget entries.

### Preserve submenu activation and focus behavior

Keep keyboard focus separate from submenu activation. Enter hover-opened submenus
on activation, preserve mouse entry, and allow repeated touch, virtual, and
keyboard activation to close a submenu. Restore menu focus when native dismissal
clears it before reconciliation, without stealing caller-directed focus.

Ignore delayed popover toggle confirmations after synchronous beforetoggle
notifications so older native events cannot undo newer open or close requests.

Share cancellable hover intent between tooltips and submenus, preserve diagonal
pointer travel across submenu gaps, and isolate menu initial/return focus policy
in a private helper. Keep travel geometry out of flat-menu and tooltip bundles.

## @bgub/fig-headless@0.1.0-alpha.0 (alpha)

### Introduce Fig Headless as an npm alpha

Publish accessible, unstyled widget hooks and render-callback components through
individual package entries, including optional popup positioning and tabs
indicator helpers. Include production builds, development diagnostics, and
TypeScript declarations.

The first public release is `0.1.0-alpha.0` under the `alpha` tag and requires
Fig and Fig DOM 2.x. Alpha releases may change APIs and behavior. Automated
interaction and hydration tests cover the widgets; full cross-browser widget
coverage and manual screen-reader verification remain gates for stable releases.
