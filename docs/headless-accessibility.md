# Verify Fig Headless accessibility

## Run the browser checks

From the repository root with Node 24 and pnpm installed, run

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm test:a11y
```

The command builds the TanStack Start demo, starts a preview on port 4185, runs the [accessibility suite](../apps/demo-tanstack-start/e2e/accessibility.spec.ts) in all three engines, then stops the preview. On Linux, use `playwright install --with-deps` if the system libraries are missing. To investigate one case, run e.g. `pnpm test:a11y --project=webkit -g "context menu" --trace on`.

The suite uses role and accessible name queries, an ARIA snapshot, native keyboard and pointer input, and full-page axe scans after hydration. It opens overlays before scanning them and exercises selected, disabled, invalid, read-only and empty states. Every axe violation fails the test and includes the rule, help link and affected selectors. Inspect uncertain results separately. A clean scan cannot establish speech, reading order or usability.

Ordinary CI includes these tests in `pnpm test:e2e`. Version-only changes run `pnpm test:a11y` in the same job. When adding a widget, add a working example, assert an interaction and its accessibility state in all three engines, scan the exposed state, and add a manual case below.

## Run a screen-reader pass

Run `pnpm --filter @bgub/fig-demo-tanstack-start dev` after the initial build. Open [Components](https://fig-demo-tanstack-start.localhost/#components) on the host, or use a trusted preview of the same commit on another device. A localhost URL on a phone points to the phone. Reload before each pass.

Repeat affected cases after changes to focus, semantics or keyboard handling. Before each stable minor, run the full [environment matrix](./concepts/widgets.md#accessibility-verification-matrix). Start with Safari and VoiceOver on macOS, then NVDA with Chrome and Firefox on Windows. Include iOS Safari with VoiceOver and Android Chrome with TalkBack.

- On desktop, first navigate by headings and controls. Then work through the page in Tab order and reverse with Shift+Tab. Use NVDA browse and focus modes, or the VoiceOver rotor and interaction commands. Enable keyboard navigation and pass navigation keys through to the widget when necessary.
- On mobile, explore by touch and swipe in both directions. Use the reader's activate, adjust and dismiss gestures. Check whether focus escapes an open modal or becomes stranded after dismissal. Record unavailable actions, including a missing context-menu gesture.
- Listen for the meaning in the table. Exact phrasing varies. Record unexpected repeats, stale announcements, missing controls and incorrect focus order. Confirm visible focus as well as speech.

| Widget | Action | Expected result |
| --- | --- | --- |
| Tabs | From Composition press Right, then Tab | Keyboard becomes selected and its named panel is reachable. The old panel disappears from reading order. |
| Accordion | From shipping press Down, then Enter twice | The returns header announces expanded then collapsed. Only expanded content is readable. |
| Radio Group | Arrow from standard to express | Shipping speed identifies the group. Express is checked and standard clears. |
| Dialog | Activate Delete file, cycle focus, then Escape | Hear Delete this file? and its description. Focus starts on Cancel, stays inside, then returns to Delete file. |
| Popover | Open Filters, then Escape. Reopen and Tab through the controls | The checkbox receives focus. Escape returns to Filters. Tab can leave this non-modal popup. |
| Tooltip | Focus Save, then Escape | Save this document is available as a description. Dismissal leaves focus on Save. |
| Listbox | From apple press Down, then Space | Banana is announced before selection. Both apple and banana are then selected. |
| Select | Open Fruit, press Down and Enter | Hear the active option, then the committed banana value. Focus remains on the collapsed control. |
| Combobox | Type blu in Find a fruit, press Down and Enter | Blueberry is announced and accepted. Editing focus stays in the input. |
| Menu | Open Actions, toggle Show hidden, inspect sort options and remove | Checked and radio states are distinguishable. Remove is discoverable and unavailable. |
| Submenu | On Share press Right, then Left. Reopen and choose Email | Focus enters the child and returns to Share. Choosing Email closes both menus and returns to Actions. |
| Toolbar | From Bold press Right | Link receives focus and disabled Italic is skipped. Tab exits the toolbar. |
| Toast Region | Activate Add notification, wait, then dismiss the new notification | Notification 2 is announced politely once without moving focus. Dismissal removes it. |
| Field | Submit with Email blank, return to Email, then enter a valid address | Hear the label, required state, hint and invalid message. The error clears after editing. |
| Checkbox | Toggle Accept the terms and try Pro plan | Checked state changes for terms. Pro plan stays checked and read-only. |
| Switch | Toggle Email notifications and reset the form | Hear on/off state. Reset restores on. |
| Slider | Adjust Volume, then try Home and End | The name and changing value are available, bounded by 0 and 100. |
| Context Menu | On Draft use Shift+F10 or right-click. Choose Pin draft, reopen and dismiss | Pin draft takes focus. Reopening offers Unpin draft. Dismissal returns focus to Draft. |
| Command | Search for und, activate Undo edit, then search for xyz | The action runs without replacing the query. No matching commands is announced. |

## Record evidence

Add a dated entry under the [verification matrix](./concepts/widgets.md#accessibility-verification-matrix) for each browser and reader pair. Copy this template. Use a separate row for each failed or blocked interaction. Leave untested cases marked unverified.

```md
### YYYY-MM-DD — platform and screen reader

- Tester, commit and Fig Headless version
- Device, OS version, browser version, reader version, settings and input method
- Cases passed
- Cases untested or blocked and reason

| Widget | Steps | Expected | Actual speech and focus | Issue or retest |
| ------ | ----- | -------- | ----------------------- | --------------- |
```
