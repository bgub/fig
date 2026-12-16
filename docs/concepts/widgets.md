# Headless Widgets

Status: exploring; independently versioned npm alpha

`packages/fig-headless` contains Fig's canonical source for accessible, unstyled DOM widgets: [tabs](#tabs), a [radio group](#radio-group), an [accordion](#accordion), a [dialog](#dialog), a [popover](#popover), a [tooltip](#tooltip), a [listbox](#listbox), a [select](#select), a [combobox](#combobox), a [menu](#menu), a [menubar](#menubar), a [toolbar](#toolbar), a [toast region](#toast-region), a [checkbox](#checkbox-and-switch), a [switch](#checkbox-and-switch), a [field](#field), a [form](#form), and a [number field](#number-field). The package publishes independently to npm under the `alpha` tag, beginning at `0.1.0-alpha.0`, and requires Fig and Fig DOM 2.x. Alpha releases may change APIs and behavior. Applications may also copy and adapt the source from a pinned commit. A widget divides its interface at the same boundary as Fig: components own state and relationships; host mixins attach the resulting behavior to application-owned elements.

## Stateful Roots And Host Parts

A widget hook owns the state and returns descriptors for its host parts:

```tsx
import { useTabs } from "@bgub/fig-headless/tabs";

function Settings() {
  const tabs = useTabs({ defaultValue: "account" });

  return (
    <>
      <div aria-label="Settings" mix={tabs.list()}>
        <button mix={tabs.tab("account")}>Account</button>
        <button mix={tabs.tab("security")}>Security</button>
      </div>
      <section mix={tabs.panel("account")}>...</section>
      <section mix={tabs.panel("security")}>...</section>
    </>
  );
}
```

The hook owns state, stable event lifetimes, generated ids, and coordination across parts. It inserts no host element. The caller owns element types, children, layout, styling, and the placement of each part, and may pass the parts object to descendant components.

Every widget also ships the hook as a component taking a render callback, for a widget that is not already a component of its own:

```tsx
<Tabs defaultValue="account">{(tabs) => <>...</>}</Tabs>
```

The two are the same widget — the component is the hook plus `props.children(parts)`. Choose by what should re-render: the hook re-renders the component that calls it, so a widget sharing a component with unrelated markup re-renders that markup on every selection, while the component form confines the update to the callback's output.

All controlled values and uncontrolled selections share one internal value owner. Render computes a snapshot; only commit publishes controlled props to active handlers. Accepted uncontrolled requests update pending intent immediately, so requests compose before a render and across suspended lanes and unrelated urgent commits. Notifications run once in the request path, never inside a state updater that rendering may replay. Cancellation leaves pending intent unchanged. Reentrant requests supersede older proposals. Combobox selection and query updates are proposed together: every callback observes the previous state, and rejection or supersession prevents the remaining proposal from being applied. Form resets restore the initial default without notification; Tabs' automatic repairs remain non-cancelable and notify after accepting the repaired value.

A controlled owner may synchronously accept a requested value with `flushSync` inside its change callback. Committing the proposed value acknowledges that request, so compound notifications and subsequent popup dismissal continue. A different committed value, a mode switch, or a newer request supersedes the active request instead.

Controlled roots treat `setOpen()` and `setChecked()` as requests. Every request that differs from the rendered prop invokes the change callback; if the owner keeps its prop unchanged, the widget reconciles back to that prop without leaving an optimistic value that suppresses a later retry. User-agent changes follow the same rule: a refused or canceled native toggle is restored before paint.

A separate native popup adapter owns requested visibility and observed platform transitions; generic value ownership contains no popover-specific state. Opening one native auto popover can dismiss another during before-paint synchronization. Popup widgets honor accepted native transitions until their state commits, rather than reopening a dismissed peer from a stale render snapshot. Pending uncontrolled requests survive unrelated commits so native dismissal can supersede them; imperative opens still wait for their render to commit. Replacement popup hosts reconcile their native visibility, and controlled owners reassert committed props on the following reconciliation. Suspended renders cannot publish controlled open state to active handlers.

Native `disabled` authored on any trigger, including a submenu trigger, remains effective. Field, Checkbox, Switch, Radio, and Combobox control mixins preserve native `disabled` and `required` constraints supplied by the host or an earlier mixin; a false widget option does not erase an existing constraint. Removing all sources of a constraint on a later render clears it. Composite items that deliberately remain focusable while disabled continue to use their widget-specific ARIA behavior.

DOM focus movement and typeahead skip hosts matching native `:disabled`, including inherited fieldset disability, while ARIA-disabled items remain reachable where the widget pattern permits them. Menu entry chooses the first or last native-enabled item, falling back to the menu container when none exists. Tabs keep their roving tab stop on a native-enabled host even when the owner explicitly selects a native-disabled tab; selection and focus remain independent.

Part descriptors remain ordinary Fig mixins. They run whenever their intrinsic element is created, compose in authored `mix` order, and cannot call hooks, read context, or restructure children. A widget must resolve component state before constructing a descriptor rather than making the descriptor discover that state itself.

Automatically managed label and description references follow the committed part IDs on every update, including caller-supplied IDs that change. Explicitly authored references retain ownership; mixins capture that choice before adding defaults, and binding callbacks use `context.owns()` to honor overrides in the final composed host props. Removing a referenced part clears its automatic reference. A shared reference owner applies these rules to Field, Dialog, Popover, Menu, Select, and Combobox; a later `aria-label` removes a generated `aria-labelledby` so the generated reference does not override the authored name. Explicit references are preserved even when their text equals the generated default.

Each widget owns a dedicated source entry with direct named exports for its hook and component, with no root barrel, namespace object, or module side effects. The npm package exports those entries directly, with production artifacts, development diagnostics under the `fig-development` condition, and TypeScript declarations. It has no JSR distribution.

Presentation stays outside the accessibility primitives. Tabs indicator measurement lives on an optional nested subpath, while applications animate controlled tabs and accordions with Fig's ordinary transition APIs.

## The Composite Primitive

Widgets whose items live in one container share an internal composite: registration by object identity, ordering and membership read from the live DOM, ownership checks that survive nesting, pointer tracking, and arrow, Home, and End movement. Each widget supplies the container and item selectors and the movement rules its pattern calls for.

Widget click activation and keyboard handlers (including menu triggers and submenu opening/Tab dismissal) honor `defaultPrevented` when they begin, allowing an earlier caller handler to cancel the widget action while preserving event propagation. Pointer movement from touch contact does not change Listbox, Select, or Combobox highlighting.

Composite keyboard movement ignores an event whose default was already prevented, so an embedded widget can consume its own navigation keys without moving focus in its parent.

Those rules are where the patterns genuinely differ, and the primitive makes the differences explicit rather than uniform:

- tabs land on disabled tabs, because a disabled tab's label and state should stay discoverable, while radios pass over them, because arrow movement also selects;
- radios accept either axis the way a native group does, tabs and accordions accept one; and
- radios have no edge keys, because Home and End would change the value.

Parts use committed host bindings keyed by the widget owner and mixin slot. Configuration updates preserve the host signal and update registration metadata; cleanup is installed once per lifetime and runs synchronously on actual removal. Typeahead and toast timers therefore need no microtask to guess whether a host will be rebound. Registration tracks lifetime identity, not just host identity: aborting an older binding cannot clear a newer binding to the same element. Queued form resets survive synchronous listener replacement while the widget still has inputs in that form; unmounting the last input cancels pending reset work.

Registration reports back to the root on every committed configuration update, attach, and detach, even when registration metadata is equal: host props such as `id` and `form` may have changed. A descendant component may own part of the markup, so without that report a root would never reconcile against the committed DOM, and a selected item that unmounted from a descendant's own state would strand both the selection and the roving tab stop.

## Tabs

The behavior follows the [WAI-ARIA Tabs Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/).

`Tabs` accepts arbitrary tab identities. A defined `value` creates controlled selection, `defaultValue` creates uncontrolled selection, `undefined` on either root prop means it is absent, and `null` represents no active tab. When neither is supplied, the root selects the first enabled mounted tab before paint. An explicit `defaultValue` of `null` means the opposite — the application asked for no selection — and is left alone.

Uncontrolled roots repair their selection when tabs change:

- a selected tab that becomes disabled falls back to the first enabled tab;
- a selected tab that unmounts falls back the same way; and
- no enabled fallback selects `null`.

A tabs root repairs where a radio group would not, because a tabs widget with nothing selected shows no panel at all, while an unanswered radio group is an ordinary state.

A root with no registered tabs at all keeps its selection: the subtree may be unmounting, or an `Activity` may have hidden it, and either way the value is worth restoring when tabs return.

Repairs do not depend on the root rendering. Parts may be authored by a descendant component that mounts or unmounts tabs from its own state, so registration reports back and the root reconciles against the committed DOM before paint. Without that report a removed selected tab would strand both the selection and the roving tab stop, leaving a list no keyboard user can enter.

Explicit disabled defaults and controlled values remain selected because the application owns that choice. Automatic repairs cannot be canceled.

`onValueChange(value, details, signal)` observes both requested and automatic changes. Details contain the native event, trigger, cancellation state, and `cancel()` control. A `null` event marks a change the root made for itself, which is the only distinction a caller needs: a repair reports the value it settled on, and a caller that wants more reads the tabs it rendered. Canceling a user request leaves uncontrolled state unchanged. Activation events retain native propagation; a target handler may call `stopPropagation()` to suppress both widget activation and ancestors. The signal follows the ordinary stable-event lifetime.

`useTabs(options)` and the `Tabs` child callback both provide `value` and these factories:

- `list({ activateOnFocus?, loopFocus? })` applies `tablist`, orientation, and composite keyboard navigation;
- `tab(value, { disabled? })` applies relationships, roving focus, button defaults, and activation;
- `panel(value)` applies a labelled, focusable, hidden/inert panel while the caller keeps the host mounted.

Matching tab and panel values receive generated ids. Mounted hosts with explicit ids are registered after commit, and their `aria-controls`/`aria-labelledby` relationships are synchronized before paint. Values must be unique within each part kind.

### Tab Focus And Keyboard Behavior

The list owns every tab interaction. Tabs are plain hosts carrying attributes, so a root keeps a fixed number of listeners no matter how many tabs it has, and a tab's own `mix={on(...)}` handlers run first in the target phase. A tab handler that calls `stopPropagation()` therefore suppresses widget activation, which is the native way to opt one tab out.

Manual activation is the default. Arrow, Home, and End keys move the roving tab stop without changing selection; Enter or Space activates it. `activateOnFocus` makes focus select enabled tabs. Horizontal lists follow LTR or RTL Left/Right movement, vertical lists use Up/Down, looping defaults on, and modified key chords retain their native behavior.

Focus and selection are independent. A controlled selection change moves the roving tab stop when focus is outside the list, but never steals it while a user is navigating inside. When focus leaves a manually activated list, its roving tab stop returns to the selected tab. Disabled tabs remain focusable from the composite keyboard sequence and expose `aria-disabled`; they never activate and widget disability does not add native `disabled`, while caller-authored native constraints remain effective.

### Panel Transitions And Indicator Behavior

`panel()` is the ordinary zero-structure option: the caller authors every panel and inactive hosts remain mounted with `hidden`, `inert`, and `tabindex="-1"`. For presence, the caller branches on the controlled `tabs.value`; rendering policy is ordinary Fig state rather than another widget API. Presence composes directly with Fig's wrapperless `ViewTransition`. The application controls selection and wraps its state update in a transition; one boundary around the panel frame then animates both the content and the frame's height:

```tsx
import { useState, useTransition, ViewTransition } from "@bgub/fig";
import { enableViewTransitions } from "@bgub/fig-dom/view-transitions";
import { useTabs } from "@bgub/fig-headless/tabs";

enableViewTransitions();

const [value, setValue] = useState<string | null>("account");
const [, startTransition] = useTransition();
const tabs = useTabs({
  value,
  onValueChange: (next) =>
    startTransition(() => setValue(next), {
      types: ["settings-tabs"],
      viewTransition: "interrupt",
    }),
});

<ViewTransition name="settings-panel">
  <div class="frame">
    {tabs.value === "account" ? (
      <section mix={tabs.panel("account")}>...</section>
    ) : null}
    {tabs.value === "security" ? (
      <section mix={tabs.panel("security")}>...</section>
    ) : null}
  </div>
</ViewTransition>;
```

```css
/* The group morphs; the old and new images animate inside it. */
::view-transition-group(settings-panel) {
  animation-duration: 320ms;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-sizing: border-box;
  overflow: clip;
}

:root:active-view-transition-type(settings-tabs)::view-transition-old(
    settings-panel
  ) {
  animation-name: slide-out-left;
}

/* The frame's own chrome would slide with the snapshots, so hand it to the
   group for the duration of the transition. */
:root:active-view-transition-type(settings-tabs) .frame {
  background: transparent;
  border-color: transparent;
}
```

The frame's group interpolates the old and new box, so the frame's height morphs while its old and new images carry the outgoing and incoming panel.

Decide deliberately which of the two paints the frame: an image is a flat snapshot that moves with its animation, so a border or background left on the captured element slides away with the outgoing panel and arrives with the incoming one. Chrome that should stay put and resize belongs on the group, and the live element gives up that chrome while the application's transition type is active. Keep the border off an ancestor of the frame as well — an uncaptured ancestor resizes immediately.

The controlled state update runs through `useTransition()` with `viewTransition: "interrupt"`. A newer intent aborts the hook's previous run, skips the active native animation, waits for restoration, and commits the latest rendered state. Native old/new snapshots retain the outgoing panel, so the live tree never needs two active panels. Transition type names, directional measurement, and choreography belong to the application; the tabs module performs no layout measurement.

Keep the list and tabs outside named transition surfaces. Browsers remove captured elements and their descendants from pointer hit testing while their snapshots animate, so naming an ancestor that contains the tab controls prevents click interruption. Interruptible Fig DOM commits cancel the implicit document-root snapshot, leaving controls outside the panel frame live even when panels have different heights.

Naming individual panels also works, but a boundary that only contains other boundaries has no change of its own to animate: a `ViewTransition` wrapped around a frame whose panels are each named is not captured, and the frame height snaps.

`useTabsIndicator()` from `@bgub/fig-headless/tabs/indicator` returns `list()` and `indicator()` descriptors. The former composes with the core `tabs.list()` descriptor; the latter observes the list and tabs only while its host is mounted. It accounts for transforms and scrolling, includes scrollbar gutters when calculating scale, and writes active-tab top, right, bottom, left, width, and height CSS variables. Its host stays `hidden` until a measurement resolves a box, and Fig binds DOM behavior before paint during hydration, so a server-rendered indicator appears in place on the first painted frame after hydration rather than in the wrong place before it. Selection itself is server-rendered through `aria-selected` and `data-active`, so a design that must show the selected tab without client JavaScript should not depend on the indicator alone.

## Radio Group

The behavior follows the [WAI-ARIA Radio Group Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/), which native radios already implement. `useRadioGroup(options)` and the `RadioGroup` child callback provide `value` and `name` plus `root()` and `radio(value, { disabled? })`.

```tsx
const group = useRadioGroup({ defaultValue: "medium", name: "size" });

<div aria-label="Size" mix={group.root()}>
  <label>
    <input mix={group.radio("small")} /> Small
  </label>
  <label>
    <input mix={group.radio("medium")} /> Medium
  </label>
</div>;
```

`radio()` applies to a real `<input type="radio">`. Radios sharing a name are already a group to the browser, so the platform owns the single tab stop, arrow movement on either axis, wrapping, skipping disabled radios, Space, form submission, and validity. The widget adds no keyboard handling at all: it names the group, drives `checked` from its value, and reports what the platform decided through the `change` event. `appearance: none` styles a native radio as freely as any element, and wrapping each input in its own `<label>` gives it a name and a click target.

The generated `name` is exposed on the parts object, `required` marks the group for validation, and a caller's own `name` or `value` prop wins over the generated one, so the submitted value can differ from the identity the widget tracks. Disabled radios take the native `disabled` attribute rather than `aria-disabled`, which is what removes them from both arrow movement and submission.

State still follows the element. The browser moves the checked radio before the widget hears about it, so a controlled owner that keeps its value — or a handler calling `details.cancel()` — reconciles, and the committed props re-assert on the next pass.

`readOnly` prevents pointer and keyboard changes without applying native `disabled`: radios remain focusable, retain their form value, and expose `aria-readonly` on the group plus `data-readonly` styling hooks. A native form reset restores an uncontrolled group to its initial `defaultValue`; a controlled group reasserts `value`. Reset does not invoke `onValueChange` because it restores state rather than requesting a user change.

## Accordion

The behavior follows the [WAI-ARIA Accordion Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/). `useAccordion(options)` and the `Accordion` child callback provide `values` and `isOpen(value)` plus `root()`, `trigger(value, { disabled? })`, and `panel(value)`.

```tsx
const accordion = useAccordion({ defaultValue: ["shipping"] });

<div mix={accordion.root()}>
  <h3>
    <button mix={accordion.trigger("shipping")}>Shipping</button>
  </h3>
  {accordion.isOpen("shipping") ? (
    <section mix={accordion.panel("shipping")}>...</section>
  ) : null}
</div>;
```

Uncontrolled accordion toggles compose against the latest accepted change even when multiple activations arrive before a render. Canceled and controlled requests do not optimistically update that set.

Open panels are a set: `value` and `defaultValue` are arrays in every mode, so a caller reads one shape whether or not `multiple` is on. A single-open root collapses the open panel by default; `collapsible: false` keeps the last one open. Headers wrap in the caller's own heading element, expose `aria-expanded` and `aria-controls`, and each region is labelled by the header that controls it.

Headers stay in the tab order, which is what the pattern calls for, so the accordion uses only the movement half of the composite. Arrow, Home, and End movement is the optional part of the pattern and does not wrap; it lands on disabled headers so a locked section stays discoverable. Enter and Space reach a native button as an ordinary click.

A controlled accordion composes with `useTransition()` the same way as controlled tabs: `onValueChange` starts a transition that updates the application's `value`, and the application chooses any expansion or collapse types its design needs. The panel-frame boundary described above applies unchanged: name the frame that holds the panel, and its group interpolates the height while its images carry the content. The accordion module imports no animation behavior.

## Dialog

The behavior follows the [WAI-ARIA Dialog Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), and the caller renders a real `<dialog>`. `useDialog(options)` and the `Dialog` child callback provide `open` and `setOpen(open)` plus `trigger()`, `dialog()`, `title()`, `description()`, and `dismiss()`.

```tsx
const dialog = useDialog();

<>
  <button mix={dialog.trigger()}>Delete</button>
  <dialog mix={dialog.dialog()}>
    <h2 mix={dialog.title()}>Delete this file?</h2>
    <p mix={dialog.description()}>This cannot be undone.</p>
    <button mix={dialog.dismiss()}>Cancel</button>
  </dialog>
</>;
```

The platform owns the hard parts. `showModal()` provides the top layer, focus containment, focus restoration to the trigger, the inert background, the `::backdrop` pseudo-element, and Escape, so the widget contributes no focus trap and no `aria-hidden` sweep over sibling DOM. It owns open state, labelling, and dismissal policy: `closeOnEscape` and `closeOnBackdrop` both default to `true`, and a backdrop click is distinguished from a click on the dialog's own padding by testing the point against the element's box. A press that begins inside the dialog cannot become a backdrop dismissal when released outside, so dragging text or controls across the edge leaves it open.

A closed dialog shell may defer rendering its title, description, and content until `open` is true. Naming diagnostics run before opening; generated relationships are removed when lazy parts unmount and restored when they remount. Explicit caller labels remain caller-owned.

State follows the element rather than the other way around. Escape arrives as a cancelable `cancel` event, so an earlier native handler calling `preventDefault()` or a change handler calling `details.cancel()` keeps the dialog open; a form submitted with `method="dialog"` closes it directly and the root reports that as an ordinary change. When the element moved but state did not — a controlled owner that kept `open`, or a handler that refused — the root reconciles and restores modality on the next pass.

One reset to watch for: the user agent centres a modal dialog with `margin: auto`, so a stylesheet that zeroes every margin — Tailwind's preflight, for one — leaves the dialog in the corner. Restoring `margin: auto` on the element is the fix, and it is worth an assertion, since nothing about the markup looks wrong.

Animate with the platform too, rather than with a view transition: a dialog enters and leaves the top layer, where `@starting-style` and `transition-behavior: allow-discrete` animate both the element and its `::backdrop` with no widget involvement. Scroll locking is CSS as well — `html:has(dialog[open]) { overflow: clip }` — which is why neither is an option on the root. Pair it with `scrollbar-gutter: stable` on the same element: hiding the scrollbar otherwise widens the page behind the dialog, and the whole layout shifts as it opens.

## Popover

`usePopover(options)` and the `Popover` child callback provide `open` and `setOpen(open)` plus `trigger()`, `popover()`, `title()`, and `description()`. The caller renders its own element for each. The generated anchor name is an implementation detail expressed directly on those hosts, not application state.

```tsx
const popover = usePopover({ id: "filters-popover" });

<>
  <button mix={popover.trigger()}>Filters</button>
  <div mix={popover.popover()}>
    <h2 mix={popover.title()}>Filters</h2>
    <p mix={popover.description()}>Choose what to show.</p>
    <label>
      <input autofocus type="checkbox" /> In stock
    </label>
  </div>
</>;
```

```css
[popover] {
  position-area: block-end span-inline-end;
  margin-block-start: 0.5rem;
}
```

Two platform features do the work. The popover attribute owns the top layer, light dismiss, and Escape, so the widget adds no outside-click listener; CSS anchor positioning owns placement, so the widget measures nothing and installs no scroll or resize listener. It connects the native popover source to its trigger so separately mounted child popups preserve their native parent relationship. Synchronous `beforetoggle` notifications establish native open state; once a host reports them, its queued `toggle` notifications are confirmations and cannot override newer requests. It also names the pair: a generated `anchor-name` goes on the trigger and the matching `position-anchor` on the popover, both as inline styles, leaving the caller free to write `position-area` and `position-try-fallbacks` in ordinary CSS.

The trigger also carries `popovertarget` in server HTML, so it opens and closes before hydration. A custom id belongs on the root option rather than the host: one root-owned value drives the popover's `id`, the trigger's `aria-controls`, and `popovertarget`. State follows the element afterwards: opening `beforetoggle` events are cancelable, and Popover, Combobox, and Tooltip do not adopt an opening already prevented by an earlier native handler. Closing `beforetoggle` events are not cancelable; refused closes are restored through reconciliation. `toggle` reports what actually happened.

CSS anchor support and nested top-layer positioning vary by browser. A `@supports not (anchor-name: --a)` block can provide static placement, but feature detection alone does not catch native positioning bugs. The demo's real geometry tests run in Chromium, Firefox, and WebKit. Where the popover API itself is missing, widgets fall back to toggling `hidden`, without the top layer or native light dismiss.

Popover is a non-modal dialog by default. Its popup receives `role="dialog"` and `tabindex="-1"` unless authored explicitly. Mounted title and description parts supply `aria-labelledby` and `aria-describedby` using their committed ids. Explicit accessible names and references win. Supply an accessible name if you omit the title.

Opening focuses an authored `autofocus` target. Without one, focus stays where the platform placed it, normally on the trigger for keyboard activation. Focus can move between the popup, its trigger, and open child popups. Focus ownership follows the child's registered source even when a portal mounts the child outside the parent. The relationship lasts while both hosts are bound and connected, so native autofocus can enter the child before Fig commits its open state. Moving focus to another control, including by Tab or Shift+Tab, requests dismissal without taking focus back. Dismissal while focus belongs to the popup returns focus to the trigger. Menu owns its own item focus policy. Select and Combobox keep DOM focus on their controls.

Native anchored popups reconcile against the current element’s `:popover-open` state, so replacing a popup host while its widget remains open shows the replacement as well.

## Optional popup positioning

`usePopupPosition(options)` lives at `@bgub/fig-headless/popup/position`. It is an opt-in alternative when native CSS placement is insufficient; widget entries do not import it. The Popover, Tooltip, Select, Combobox, Menu, and Submenu demos compose it explicitly. WebKit's nested fixed-popover anchors subtract page scrolling twice, while switching every popup to absolute positioning causes different viewport-overflow failures in other engines. There is no browser sniffing or positioning dependency.

```tsx
import { usePopupPosition } from "@bgub/fig-headless/popup/position";

const menu = useMenu();
const position = usePopupPosition({ open: menu.open });

<button mix={[menu.trigger(), position.anchor()]}>Actions</button>;
<div mix={[menu.menu(), position.popup()]}>{/* items */}</div>;
```

The options use Base UI's placement vocabulary, with menu-oriented defaults:

| Option | Default | Meaning |
| --- | --- | --- |
| `open` | Required | The widget's committed open state. |
| `side` | `"bottom"` | `top`, `bottom`, `left`, `right`, `inline-start`, or `inline-end`. |
| `align` | `"start"` | `start`, `center`, or `end` along the side. |
| `sideOffset` | `4` | Distance from the anchor in CSS pixels; negative values allow overlap. Replaces the unpublished `gap` option. |
| `alignOffset` | `0` | Cross-axis offset in CSS pixels. Positive values move start alignment inward; end alignment reverses the sign. Center follows the positive cross axis. Horizontal offsets follow text direction. |
| `collisionPadding` | `4` | Nonnegative viewport gutter in CSS pixels, capped at half each viewport dimension. |
| `trackAnchorAnimation` | `false` | Check anchor bounds every animation frame, for continuous transform animations. |

Logical sides and horizontal start/end alignment follow the anchor's text direction in horizontal writing modes. Placement flips to the opposite side if the requested side cannot fit and the opposite has more room. A horizontal popup stacks below or above if neither horizontal side can fit its width. The helper shifts within the viewport and limits the popup box to the available space. These collision policies are fixed; they are not a configurable middleware system.

The popup exposes `data-side` and `data-align` for the resolved placement. When a logical side was requested, horizontal results remain logical (`inline-start`/`inline-end`); a vertical fallback reports `top`/`bottom`. Alignment describes the selected alignment before collision shifting. `data-anchor-hidden` is present when the anchor is fully outside the visible viewport, fully clipped by an ancestor, or has no area. This state does not itself hide or dismiss the popup; consumers can style it with `visibility: hidden`.

The helper publishes pixel-valued `--anchor-width`, `--anchor-height`, `--available-width`, and `--available-height`. Available dimensions describe the space for the resolved side inside the viewport gutter, before authored size constraints. `--transform-origin` points toward the anchor: aligned arrowless popups grow from their aligned edge; collision-shifted and centered popups aim toward the anchor's center. For example:

```css
.popup {
  width: var(--anchor-width);
  max-height: min(20rem, var(--available-height));
  transform-origin: var(--transform-origin);
}
.popup[data-anchor-hidden] {
  visibility: hidden;
}
```

Compose the two descriptors after the widget's corresponding parts. After hydration the popup binding owns fixed positioning, insets, margins, and box sizing. CSS owns overflow. Native popovers normally scroll oversized content. To keep shadows visible on an outer positioner, set its `overflow: visible` and place `max-height: var(--available-height)` and `overflow: auto` on the inner scrolling surface. It combines computed authored `max-width`/`max-height` with the available space rather than replacing narrower authored limits. Author width/height and cosmetic styles separately; CSS minimum sizes still take precedence over maximum sizes, so they must permit shrinking if viewport containment is required. Inline author updates and stylesheet constraints are read again on positioning updates. On detach, the helper restores inline styles and placement attributes; newer inline author edits are preserved. Server markup retains authored CSS placement. Native popovers continue to own the top layer, relationships, focus/dismissal semantics, and Escape.

While open, the helper observes popup/anchor/ancestor sizes, listens for document capture scroll, window resize, and visual viewport changes, and uses intersection observers to detect anchor movement without a resize and report clipping. Scroll/resize measurements coalesce per animation frame. Measurements preserve popup scroll offsets while temporarily relaxing size constraints. The popup's own scrolling does not reposition itself; nested popup anchors still track their ancestor popup's scrolling. Fully visible stationary anchors do not need continuous polling. Partially clipped anchors use frame-by-frame bounds checks because their visible intersection can remain unchanged while they move; explicit `trackAnchorAnimation` enables these checks regardless of clipping. Only changed bounds cause repositioning during those checks. Closing, hiding the owner, replacing hosts, or unmounting releases observers, listeners, and pending animation frames.

The scope remains native top-layer popups in horizontal writing modes. Custom collision boundaries, absolute positioning, virtual anchors, arrow positioning, and transformed popup hosts are outside this helper's contract. Animate an inner element when a popup needs a scale/translate effect; the positioning host must retain its measured geometry.

## Tooltip

`useTooltip(options)` and `Tooltip` coordinate one non-interactive description through `trigger()` and `tooltip()`. Keyboard focus opens immediately, mouse hover uses `delay` (500ms by default), pointer exit uses `closeDelay`, and Escape closes unless an earlier handler canceled the key event. Pointer entry and exit do not override keyboard focus on the trigger. Disabling a tooltip cancels pending opening timers while preserving a pending close and its original deadline. Delayed opening belongs to the trigger host that started it: removing or replacing that host invalidates the opening, while rerendering the same host preserves it. A pending close still completes after trigger removal. Touch does not synthesize hover behavior.

```tsx
const tooltip = useTooltip({ id: "save-help" });

<>
  <button mix={tooltip.trigger()}>Save</button>
  <div mix={tooltip.tooltip()}>Save this document</div>
</>;
```

The trigger preserves authored `aria-describedby` references and adds the tooltip id. The popover API owns the top layer and Escape while CSS anchor positioning owns placement; the component measures nothing. Content must remain descriptive and non-interactive. Keep pointer events enabled on the tooltip so readers can hover its content; `closeDelay` can bridge a small placement gap (the demo uses 150ms). A disclosure containing buttons or links is a popover, not a tooltip. The tooltip is a hook/component rather than a single mixin because delay, dismissal, controlled state, and the relationship between two hosts need one shared lifetime.

## Listbox

The behavior follows the [WAI-ARIA Listbox Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/). `useListbox(options)` and `Listbox` provide `values` plus `root()` and `option(value, { disabled?, textValue? })`.

```tsx
const listbox = useListbox({ defaultValue: ["apple"] });

<div aria-label="Fruit" mix={listbox.root()}>
  <div mix={listbox.option("apple")}>Apple</div>
  <div mix={listbox.option("banana")}>Banana</div>
</div>;
```

Selection is array-shaped in both modes: a single-select listbox accepts zero or one value, while `multiple: true` accepts any number. A defined `value` is controlled and `defaultValue` initializes uncontrolled state. Selecting an option reports the next array through `onValueChange(values, details, signal)`; cancellation leaves uncontrolled state unchanged and asks a controlled root to reconcile to its rendered value.

DOM focus stays on the root and options are active descendants. Arrow keys wrap through enabled options, Home and End reach the edges, and typeahead uses either `textValue` or the host's text content. Rerendering the same listbox preserves the current typing session. Listbox, Select, and Combobox apply consecutive key events to the latest requested highlight, even before the next render. In single-select mode those movements also select; in multiple mode they only move the highlight, while Enter or Space toggles the highlighted option. Pointer selection follows the same rules. `readOnly` preserves navigation while preventing selection, and `disabled` removes the root from sequential focus.

The application owns option structure, scrolling, grouping, virtualization, and data lifetime. Selection is therefore not pruned merely because an option is currently unmounted; an offscreen virtualized value remains selected until the application changes it. Every active descendant, however, is always a mounted enabled option. Listbox does not submit a form value—an application that needs one can serialize `listbox.values` into its own native input.

## Select

Use a native `<select>` when its rendering is acceptable. `useSelect(options)` and `Select` exist for the custom-popup case and return `trigger()`, `popup()`, `option(value)`, and an optional `hiddenInput()` for form submission.

```tsx
const select = useSelect({ defaultValue: "apple", name: "fruit" });

<>
  <button mix={select.trigger()}>{select.value}</button>
  <div mix={select.popup()}>
    <div mix={select.option("apple")}>Apple</div>
    <div mix={select.option("banana")}>Banana</div>
  </div>
  <input mix={select.hiddenInput()} />
</>;
```

The trigger keeps DOM focus and exposes a listbox active descendant. An explicit popup `aria-label` or `aria-labelledby` overrides its automatic trigger-derived name. Arrow, Home, and End movement wraps and skips disabled options; Enter and Space accept the highlighted option; typeahead works both open and closed and retains its search across selection rerenders. With no explicit default, an uncontrolled single select adopts the first enabled mounted option before paint and repairs a removed selection. If remaining options are all disabled, a removed selection becomes `null`. `readOnly` permits inspection without selection. The hidden input serializes through `getFormValue` and restores the initial uncontrolled selection on form reset. It intentionally does not emulate native constraint validation; applications needing `required` should use native `<select>`.

An explicit `defaultValue: null` leaves an uncontrolled single select empty. The trigger exposes `data-placeholder` for an empty selection in either mode. Root disability and live trigger disability, including a disabled fieldset, disable every associated hidden input. An authored disabled input remains disabled when the trigger is enabled.

Moving focus outside both trigger and popup dismisses Select. Reopening starts at the selected value (the first selection in multiple mode) or the first enabled option. An opening navigation key still moves from that starting selection. Select reveals its current highlighted option when opening, and reveals keyboard/typeahead highlights while open, without moving DOM focus off the trigger. Pointer highlighting does not scroll. Select and Combobox defer keyboard scrolling until the current commit's layout hooks, including optional positioning constraints, have finished. Pending work follows committed highlights and is canceled on close, replacement commits, or unmount, so stale work cannot scroll a hidden popup.

## Combobox

`useCombobox(options)` and `Combobox` coordinate an editable native input with a caller-filtered listbox. They own input, open, highlight, and selected-value state; they do not own filtering, remote loading, option markup, or placement.

```tsx
const combobox = useCombobox({ name: "fruit" });
const matches = fruits.filter((fruit) =>
  fruit.startsWith(combobox.inputValue.toLowerCase()),
);

<>
  <input mix={combobox.input()} />
  <div mix={combobox.popup()}>
    {matches.map((fruit) => (
      <div mix={combobox.option(fruit)}>{fruit}</div>
    ))}
  </div>
  <input mix={combobox.hiddenInput()} />
</>;
```

In single-selection mode, typing reports `onInputValueChange`, clears any selected identity, and opens the popup. Home and End retain native caret movement unless `navigateEdges: true` enables list navigation. Arrow keys highlight enabled options without moving DOM focus; Enter selects one, writes its `textValue` or text content to uncontrolled input state, and closes. Pointer selection prevents the popup from stealing input focus. The optional hidden input submits the selected identity through `getFormValue`; uncommitted text has no submitted selected value. Native form reset restores both initial states, including when only the visible input is mounted. The popup inherits the input’s label sources unless explicitly named; it must not derive its name from the input’s current typed value. `readOnly` preserves inspection but refuses edits and selection.

### Multiple selection in Select and Combobox

With `multiple: true`, both widgets take readonly arrays for `value`, `defaultValue`, and `onValueChange`. Uncontrolled selection defaults to an empty array. The popup exposes `aria-multiselectable`. Navigation moves the highlight. Accepting an option toggles membership and leaves the popup open. Typing in a Combobox preserves selections, including items filtered out of the popup. Accepting a choice clears the query.

Applications render their own selected items and can call `remove(item)`. Render one input with `hiddenInput(item)` per selection to submit repeated values under the same name in selection order. An empty selection contributes no entries.

## Menu

The behavior follows the [WAI-ARIA Menu Button Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/). `useMenu(options)` and the `Menu` child callback provide `open` and `setOpen(open)` plus `trigger()`, `menu()`, `item()`, `checkboxItem()`, and `radioItem()`. Submenu tree coordination is private to the optional submenu module rather than part of every flat menu's public contract.

```tsx
const menu = useMenu({ onSelect: (value) => run(value) });

<>
  <button mix={menu.trigger()}>Actions</button>
  <div mix={menu.menu()}>
    <button mix={menu.item("rename")}>Rename</button>
    <button mix={menu.item("remove")}>Remove</button>
  </div>
</>;
```

This is the first widget assembled from another. `menu()` and `trigger()` layer menu semantics over the popover's own parts by returning both descriptors, which compose exactly as two authored mixins would, so the popover keeps supplying the top layer, light dismiss, Escape, and anchor positioning while the menu adds roles, keys, and focus.

Focus is what the menu genuinely owns. `showPopover()` deliberately leaves focus where it was, unlike `showModal()`, so the menu moves it to the first item when opened with Enter or ArrowDown, to the last with ArrowUp, and returns it to the trigger when the menu closes with focus still inside. Initially open menus also focus their first item. Empty menus focus their container; when asynchronous items arrive, navigation can enter the list without reopening it. IME composition keys, including the legacy key code 229 used by some browsers, do not open or activate menus. Items are never tab stops: focus moves between them directly, and Tab closes the whole menu tree rather than walking it.

Arrow keys move and wrap, Home and End jump, and printable keys without Alt, Control, or Meta are offered to typeahead (outside IME composition): successive keystrokes extend the search until a pause resets it, while a repeated single character steps through the items starting with it. Typeahead only handles items owned by that menu, so a nested menu cannot move focus into its ancestor. By default, ARIA-disabled items remain keyboard-focusable for discovery and refuse activation. With `skipDisabled: true`, entry, arrows, Home, End, and typeahead skip them. Context Menu uses this policy.

The focused enabled item exposes `data-highlighted`. Hovering another item leaves DOM focus and keyboard activation on the focused item, even when hover opens a submenu. Applications can style `:hover` independently or opt into moving focus on hover in a wrapper.

Each of `item`, `checkboxItem`, and `radioItem` accepts an optional `onSelect(value, details, signal)`. The committed item binding supplies the current handler and its lifetime signal, which aborts on removal. The item handler runs first. Unless it calls `details.cancel()`, the root receives the same value and details with its own stable event signal. Cancellation at either level keeps the menu open and prevents ancestor dismissal.

Action items close by default and accept `closeOnSelect: false`. Checkbox and radio items expose `menuitemcheckbox` or `menuitemradio` with `aria-checked`, stay open by default, and accept controlled `checked` state. `details.kind` distinguishes the three selectable kinds. Selecting an already checked radio is a no-op.

Nested behavior is optional so a flat menu does not bundle timers or directional logic. `useMenuSubmenu(parent, value, options)` and `MenuSubmenu` live at `@bgub/fig-headless/menu/submenu`; their `trigger()` composes a submenu's popover trigger with an item in its parent menu:

```tsx
import { useMenu } from "@bgub/fig-headless/menu";
import { useMenuSubmenu } from "@bgub/fig-headless/menu/submenu";

const actions = useMenu();
const share = useMenuSubmenu(actions, "share", { delay: 100 });

<div mix={actions.menu()}>
  <button mix={share.trigger()}>Share</button>
  <div mix={share.menu()}>
    <button mix={share.item("email")}>Email</button>
  </div>
</div>;
```

Keyboard focus alone does not open a submenu. The inline-end arrow opens and focuses the first child, including when hover has already opened the submenu; the inline-start arrow closes only the innermost submenu and returns focus to its parent item, with direction taken from the trigger’s computed CSS, including overrides inside an RTL ancestor. Escape dismisses the innermost open native popover. Menus remember whether native dismissal began with focus inside, restoring it to the trigger if the browser clears it to the document body; focus moved to another control is preserved. Mouse entry and exit use the configurable delay and open without stealing focus. Moving focus from the trigger to a sibling closes its submenu; moving into the child keeps it open. Pending hover work is canceled when keyboard input takes over, the parent closes, or the trigger becomes disabled or is removed. Rerendering the same trigger preserves its pending intent. Enter, Space, and virtual or touch activation open a closed submenu and enter a hover-opened child on the first activation; subsequent activation of the trigger toggles the child closed. Mouse clicks enter the child without toggling it closed. An accepted child action closes its submenu and every parent menu, while canceled selections and checked items that opt out of closing leave the tree open. A disabled submenu trigger remains focusable unless its native host is disabled, and cannot open through hover, directional keys, or activation. Authored host constraints are preserved. Selecting from a sibling-mounted submenu returns focus to the root trigger unless the action already moved focus elsewhere.

Hover timers are shared privately with Tooltip. Cancellation releases both the timer and its abort listener; disabling cancels opening intent without restarting or discarding a pending tooltip close. Submenu pointer travel has a separate private helper so flat menus and tooltips do not bundle corridor geometry. While crossing between a submenu trigger and popup, mouse movement inside the triangle toward the destination keeps the child open. The triangle uses the destination's actual bounding box, including CSS placement flips and either axis. Leaving the corridor resumes the configured close delay; stopping in the gap closes after at least 300ms of inactivity. The document pointer listener exists only during travel and is removed on arrival, cancellation, or expiry. This measures intent, not placement: CSS still owns positioning and no scroll or resize observer is installed.

Menu focus ownership is a private helper shared by flat, nested, and context menus. It runs initial focus once per committed opening and returns focus only while the menu owns it, including focus lost to the body during native dismissal and a focused item in a separately mounted child. The widget supplies the initial target; the helper does not enumerate tabbables or trap focus. Native dialogs retain platform focus handling, and active-descendant widgets retain focus on their controls.

## Menubar

`useMenubar()` and `Menubar` are exported from `@bgub/fig-headless/menu`. Place the menu triggers and their menus under the named `root()`. Each `bar.trigger(menu)` includes that menu's trigger behavior. A descendant trigger can read the bar and menu from separate contexts. The component calling `useMenu` need not subscribe to the bar. The menu keeps its usual items, submenus and selection callbacks.

```tsx
const bar = useMenubar();
const file = useMenu();
const edit = useMenu();

<div aria-label="Editor" mix={bar.root()}>
  <button mix={bar.trigger(file)}>File</button>
  <div mix={file.menu()}>
    <button mix={file.item("new")}>New</button>
  </div>
  <button mix={bar.trigger(edit)}>Edit</button>
  <div mix={edit.menu()}>
    <button mix={edit.item("undo")}>Undo</button>
  </div>
</div>;
```

The root has role `menubar`. Its `menuitem` buttons advertise `aria-haspopup="menu"` and `aria-expanded`. One enabled trigger participates in sequential focus after hydration. Left and Right wrap in the bar's text direction. While a menu is open, moving horizontally from a trigger or menu item switches the open menu and enters its first item. Submenu keys take precedence, so the inline-start arrow closes a child first. Hover switches an open menu and leaves a closed bar closed. Escape and outside presses use native popover dismissal. Tab dismisses the menu tree and continues sequential focus.

## Toolbar

The behavior follows the [WAI-ARIA Toolbar Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/). `useToolbar(options)` and `Toolbar` provide `root()` and keyed `item(value, { disabled? })` descriptors without adding a selection model.

```tsx
const toolbar = useToolbar();

<div aria-label="Formatting" mix={toolbar.root()}>
  <button mix={toolbar.item("bold")}>Bold</button>
  <button mix={toolbar.item("italic")}>Italic</button>
</div>;
```

After hydration, exactly one enabled item is in the tab sequence. Server-rendered native controls retain their ordinary focusability until that roving focus behavior hydrates, so a toolbar remains usable without JavaScript. Horizontal toolbars use Left and Right with RTL-aware direction, vertical toolbars use Up and Down, Home and End reach the edges, and `loopFocus` defaults to true. Focus—not selection—is the entire state: clicking or programmatically focusing an item makes it the next tab stop, and removing or disabling it falls back to the first enabled item. Disabled native buttons receive `disabled`; disabled generic hosts expose `aria-disabled` and their clicks are canceled.

Every item remains a caller-owned control. Toolbar does not invent button groups, separators, overflow menus, labels, or command state, and it does not intercept keys from descendants outside a registered item. Controls whose own interaction depends on the toolbar's navigation keys should use a design-specific wrapper or key policy rather than asking the primitive to guess which behavior wins.

## Toast Region

`useToastRegion(options)` and `ToastRegion` coordinate caller-owned notifications through `region()`, `toast(value, { duration? })`, and `dismiss(value)`. The application owns the toast array and removes an item when `onDismiss(value, details, signal)` requests it:

```tsx
const region = useToastRegion({
  onDismiss: (value) =>
    setToasts((items) => items.filter((item) => item.id !== value)),
});

<div mix={region.region()}>
  {toasts.map((toast) => (
    <div mix={region.toast(toast.id)}>
      {toast.message}
      <button mix={region.dismiss(toast.id)}>Dismiss</button>
    </div>
  ))}
</div>;
```

The region is a named `region` landmark and persistent live container, defaulting to “Notifications” and polite announcements. Each added toast is atomic; the region announces additions and text changes rather than removals. `priority: "assertive"` belongs to the region, not an individual toast, so applications that genuinely need both urgency levels render two separately labelled regions instead of nesting competing live semantics. Keep the empty region mounted before adding a toast so assistive technology observes the later insertion.

A finite lifetime defaults to 5000ms, while `duration: null` keeps a toast until the application removes it. Timers preserve their remaining duration across root renders and pause while focus or a pointer is inside the region or the document is hidden. `details.reason` distinguishes `"dismiss"` from `"timeout"`, and canceling a request leaves the caller-owned toast mounted.

There is deliberately no provider, global queue, portal, fixed position, swipe gesture, or stacking policy. Those choices depend on application shell and presentation; the primitive owns only announcement semantics, pauseable lifetimes, and dismissal intent. The dismiss descriptor applies to a native button so every notification can remain reachable without gesture-specific behavior.

## Checkbox And Switch

Both apply to a native `<input type="checkbox">`, which owns toggling, focus, Space, form submission, and validity. `useCheckbox(options)` and `useSwitch(options)` provide `checked` and `setChecked(checked)` plus `control()`.

```tsx
const checkbox = useCheckbox({ name: "terms", value: "accepted" });

<label>
  <input mix={checkbox.control()} /> Accept the terms
</label>;
```

A switch is the same control carrying `role="switch"`, so assistive technology announces it as on or off rather than checked, and it has no indeterminate state.

What the widget adds beyond reporting is one thing the platform cannot express in markup: `indeterminate` exists only as a property, so the widget writes it before paint and mirrors it as `data-indeterminate` for styling. The rest is the pattern the other native-hosted widgets use — the browser ticks the box first, so a controlled owner that keeps its value or a handler calling `details.cancel()` reconciles and the committed props re-assert.

`readOnly` prevents user toggles while preserving focus, validation, and form submission; it emits `aria-readonly` and `data-readonly` rather than disabling the input. A form reset returns uncontrolled state to the initial `defaultChecked` and makes controlled state reassert `checked`, without invoking `onCheckedChange`.

## Field

`useField(options)` ties one control to the text around it and provides `label()`, `control()`, `description()`, and `error()`. Its relationships need no behaviorless root part.

```tsx
const field = useField({ invalid: errors.length > 0 });

<div>
  <label mix={field.label()}>Email</label>
  <input mix={field.control()} />
  <p mix={field.description()}>We only use it to sign you in.</p>
  {invalid ? <p mix={field.error()}>Enter an email address.</p> : null}
</div>;
```

Only the committed DOM knows which parts a caller actually rendered. A description that is not there is not referenced, and mounted errors join `aria-describedby` only while `invalid` is true. Caller-authored references stay first, followed by every description and then every active error in render order. Pass a stable key to `description(key)` or `error(key)` when rendering more than one so each message receives a stable unique id. `aria-invalid`, `required`, and `disabled` reach the control from one place, and `control()` applies to whatever the caller uses as the control, including another widget's part.

Field checks native constraints on a participating native control (`input`, `textarea`, or `select`) before calling `validate(value, control, signal)`. Custom controls such as multi-Select or Combobox triggers validate through form-wide `validate(data, signal)` or caller-supplied `invalid`. Return a message or `null`, synchronously or asynchronously. The default `validationMode` is `"onSubmit"`. Use `"onChange"` for input events or `"onBlur"` for focus loss. An edit supersedes pending validation; a validation superseded by a newer validation (such as blurring during submit) resolves to the newer check's result rather than failing. Starting an async re-check keeps any existing error message and `aria-describedby` reference visible until the new check settles; passing sync checks, reset, and `clearValidation()` clear immediately. Caller-supplied `invalid` remains authoritative. An invalid field forces `aria-invalid="true"`. A valid field preserves any `aria-invalid` supplied by the host or an earlier mixin. The application renders `validationMessage` and can observe `validating`.

## Form

`useForm` and `Form` attach `root()` to a native form. The root disables automatic submit-time validation so it can snapshot FormData with the submitter, run the supplied `fields` in parallel, and focus the first failure in array order. It then calls native `reportValidity()` and the optional form-wide `validate(data, signal)`. A returned message blocks submission and becomes `validationMessage`. Otherwise the form calls `onSubmit(data, signal)`. The `submitting` flag covers validation and submission. A subsequent submission, uncanceled reset, or unmount supersedes validation and in-flight submission; uncanceled resets cancel in-flight validation before queued continuations can invoke `onSubmit`. Descendant input events and associated Select or Combobox selection changes cancel only the validation phase (and clear idle form validation messages) without aborting an already-running `onSubmit`; programmatic `NumberField` `setValue` calls and controlled value updates on native inputs do not emit input events and do not cancel form validation.

A Select or Combobox control's parts (`trigger`/`input` and `hiddenInput`) should belong to one form: `reset()` coordinates pending form resets across currently bound forms and does not retain historical form ownership for hidden inputs that unmounted from a separate form.

## Number Field

`useNumberField` and `NumberField` expose a controlled or uncontrolled `number | null` value. Empty input maps to `null`. The `input()` part uses a native `<input type="number">` for parsing, arrow keys, constraint validation, and serialization. Host `name`, `min`, `max`, and `step` props take precedence over root options. During typing the field reports numeric edits immediately and preserves incomplete native `badInput` text for correction or validation.

Focusing and leaving an unedited input preserves its value and native validity without calling `onValueChange`. On native change or blur, numeric edits round to the nearest step (default 1), with ties toward the larger value. The HTML step base is the finite minimum, then the finite default from the input’s `value` attribute, then zero. The result clamps to the bounds. `step: "any"` or `snapOnStep: false` disables rounding. `allowOutOfRange: true` disables clamping. Set both opt-outs to keep out-of-range and off-step edits for native validation. Normalization that changes the number follows the usual cancelable input path. It uses the latest edit even if the controlled prop has yet to commit, so Field blur validation sees the normalized value. Blur also canonicalizes equivalent text such as `1.00` without emitting another input.

Page Up and Page Down add or subtract `largeStep` (default ten steps) within bounds. Home and End move to the corresponding finite bound. The `increment()` and `decrement()` buttons use native stepping. Holding a primary pointer repeats after 400 ms and every 60 ms thereafter. Release, pointer cancellation, leaving the button, blur, disability, or removal stops repetition. At a bound, the corresponding button exposes `aria-disabled="true"` and retains focus. Locked or `step="any"` inputs disable stepping buttons natively. Uncontrolled values return to their initial value on form reset. Compose `field.control()` with `input()` for labels and validation.

## Development Diagnostics

Accessibility depends on a few host facts that a mixin type cannot express. Development builds therefore reject these mistakes while resolving or binding parts:

- checkbox, switch, radio, combobox input, and hidden form parts on anything other than `<input>`;
- accordion, dialog, popover, and menu triggers or toast dismiss controls on anything other than `<button>`;
- `dialog()` on anything other than `<dialog>` and `field.label()` on anything other than `<label>`;
- tab lists, radio groups, and listboxes without `aria-label` or a live `aria-labelledby` target;
- dialogs and field controls without their naming part or an explicit ARIA name;
- duplicate singleton parts, message ids, item values, toast values, or panel values within one root; and
- a mounted panel without the matching tab or accordion trigger.

These checks describe the supported interface rather than adding fallback semantics to arbitrary hosts. They use the same compile-time `__FIG_DEV__` gate as Fig and are absent from production artifacts. npm's `fig-development` condition selects the diagnostic build during development.

## Accessibility Verification Matrix

The semantic DOM and interaction tests are necessary but cannot establish what assistive technology announces. Fig Headless uses this matrix as a release record; an unchecked manual row must not be described as verified in release notes.

| Environment | Coverage | Current alpha status | Stable release gate |
| --- | --- | --- | --- |
| Chromium, Firefox and WebKit | The [accessibility suite](../../apps/demo-tanstack-start/e2e/accessibility.spec.ts) exercises all 19 widgets in the TanStack Start demo, including full-page axe scans, keyboard interaction, active descendants, focus, pointer input and native forms | Automated in all three engines | Required in CI on ordinary and release-only changes |
| Firefox + NVDA on Windows | Names, roles, selection changes and browse/focus modes | Not yet manually recorded | Required before each stable minor |
| Chrome or Edge + NVDA on Windows | Names, roles, state announcements, browse/focus modes, and focus return | Not yet manually recorded | Required before each stable minor |
| Safari + VoiceOver on macOS | Names, roles, rotor order, keyboard interaction, dialog/popover focus, and dynamic descriptions | Not yet manually recorded | Required before each stable minor |
| Safari + VoiceOver on iOS | Touch exploration, activation, modal containment, and dismissal | Not yet manually recorded | Required before each stable minor |
| Chrome + TalkBack on Android | Touch exploration, activation, modal containment, and dismissal | Not yet manually recorded | Required before each stable minor |

Run `pnpm test:a11y` for the focused browser checks. Follow the [screen-reader checklist and evidence template](../headless-accessibility.md) for significant changes and stable releases. Manual runs record the browser, operating-system and assistive-technology versions plus any exceptions in this section before a stable release.

### Input and lifetime invariants

Controlled Accordion, Listbox, Combobox, Checkbox, and Switch derive each request from the last committed prop. Accordion ignores values from suspended renders; only accepted uncontrolled toggles accumulate before commit. Repeated requests in one batch remain observable when the owner has not accepted them; multi-selection does not accumulate refused values. Uncontrolled widgets continue to accumulate accepted changes immediately. Native controls respect earlier canceled change events and live disability, including dispatched integration events. A disabled Select trigger cannot be bypassed by selecting from its already-open popup. Nested Listbox key events belong to the nearest Listbox, even when that inner Listbox is disabled.

Listbox, Select, and Combobox ignore keyboard events during IME composition. Their native button options default to `type="button"` and stay outside sequential focus (`tabindex="-1"`); keyboard focus remains on the controlling root, trigger, or input.

Toast lifetimes and focus/pointer pauses survive rebinding the same DOM hosts during a render. Actual removal cancels the timer; a replacement host starts its own lifetime. Replacing the region clears hover and focus pauses owned by the removed region, while preserving pauses established on the new region.

The optional tabs indicator measures border boxes, including padding and borders, when calculating its CSS properties. Resize notifications update measurements without replacing unchanged observer subscriptions.

## Inline Combobox and Command

`useCombobox({ inline: true })` keeps the listbox in document flow instead of using the native top layer. Open state still controls visibility: use `open: true` for an always-visible list. Closed inline lists are hidden in server HTML as well as after hydration. Changing between inline and popup layout clears the previous layout's visibility and anchor positioning. Inline lists leave Escape available to an enclosing Dialog or Popover; popup mode consumes Escape to close its list. Keyboard navigation, active descendants, labels, controlled values, cancellation, and form resets use the same Combobox behavior in both modes. Keyboard navigation scrolls the highlighted option into view after the list opens, while DOM focus stays on the input. Pointer highlighting does not initiate scrolling.

Authored native `readonly` and inherited fieldset disability block edits and selection through an open list. A read-only input consumes Enter on an active option without selecting it or accidentally submitting its form. Earlier handlers can cancel input events and preserve the current query.

`useCommand(options)` and `Command` compose an always-open inline Combobox into searchable actions. Import them from `@bgub/fig-headless/command`. Items are explicit data, not discovered by walking rendered children:

```tsx
const commands = [
  { value: "copy", label: "Copy", keywords: ["duplicate"], group: "Edit" },
  { value: "paste", label: "Paste", group: "Edit", disabled: true },
];
const command = useCommand({
  items: commands,
  onAction: (item, details, signal) => runCommand(item.value, signal),
});

<>
  <input aria-label="Commands" mix={command.input()} />
  <div mix={command.list()}>
    <div mix={command.group("Edit")}>
      {command.items.map((item) => (
        <button key={item.value} mix={command.item(item)}>
          {item.label}
        </button>
      ))}
    </div>
  </div>
  <p mix={command.emptyMessage()}>No matching commands</p>
</>;
```

Item values must be unique and non-null. Stable values preserve highlighted identity when callers replace item data. Default filtering is case-insensitive substring matching over labels and keywords; it trims the search query and preserves caller order. `filter: false` accepts externally filtered results; a predicate provides custom matching. Keep item arrays stable between edits to reuse the search index and avoid refiltering on highlight-only renders. This is not a virtualized collection.

`inputValue`/`defaultInputValue` and `onInputValueChange` control the search query. Canceled edits restore the prior query. Form reset restores `defaultInputValue` for an uncontrolled query or reasserts the controlled query. `items`, `inputValue`, and `empty` are readable state. `group(label)` labels groups and hides groups with no matches; `emptyMessage()` exposes an empty-results status. Render the returned items or keep static rows mounted with `item(item)`. Nonmatching static rows are hidden and unregistered, so pointer movement, keyboard navigation, and activation ignore them. Home and End move to the first and last enabled visible matches. Place empty results outside the listbox. Disabled results remain visible but cannot invoke actions. Commands never store a selection or replace the query with an action label, so invoking the same command repeatedly works. Applications own action effects and whether a surrounding Dialog closes. `onAction` receives the selected item, native-event details, and an abort signal.

## Context Menu

`useContextMenu(options)` and `ContextMenu` live in the optional `@bgub/fig-headless/menu/context-menu` module. They return Menu parts, including checkbox, radio, and submenu composition, with a context-aware `trigger()`:

```tsx
const menu = useContextMenu({ onSelect: (value) => runCommand(value) });

<>
  <div mix={menu.trigger()}>Right-click or press Shift+F10 here</div>
  <div mix={menu.menu()}>
    <button mix={menu.item("copy")}>Copy</button>
  </div>
</>;
```

The trigger is keyboard reachable by default. Right-click opens at the pointer. When a browser fires `contextmenu` during a secondary or Control-click mouse or pen press, the widget prevents the native menu immediately and opens after the matching release settles. Pointer cancellation or window blur discards the request. This prevents the opening gesture from light-dismissing the popup, including when repositioning an already-open menu. ContextMenu and Shift+F10 open at the trigger edge. Normal clicks retain their native behavior. Root `disabled`, live native host disability (including a disabled fieldset), and an earlier event handler's `preventDefault()` suppress opening. Open-change callbacks receive the invoking native event and may cancel. Opening focuses the first enabled menu item. Context Menu skips disabled items during keyboard navigation. Menu semantics handle selection, submenus, closing, and focus return. Touch uses the browser's native context-menu event; no custom long-press gesture or drag recognizer is installed.

Point positioning respects text direction and visual viewport bounds, including resize and scrolling. The popup gets viewport-constrained size and scrolling while open. Layout listeners and observers exist only while open, scheduled measurements coalesce per animation frame, and replacing an open host transfers positioning to the new host. The trigger also supplies the native popover source without becoming a CSS anchor, preserving the parent popup when the context menu is mounted elsewhere. Ordinary menus do not import this positioning code.

## Slider

`useSlider(options)` and `Slider` live in `@bgub/fig-headless/slider` and coordinate one native `<input type="range">`. The API takes a single numeric value; it does not imply multi-thumb support:

```tsx
const volume = useSlider({ defaultValue: 0.5, min: 0, max: 1, step: 0.1 });

<label>
  Volume
  <input name="volume" mix={volume.control()} />
</label>;
```

Options are `value`, `defaultValue`, `min`, `max`, `step`, `disabled`, `readOnly`, `name`, `onValueChange`, and `onValueCommit`. Parts expose `value`, `control()`, and `setValue(number)`. The browser owns dragging, keyboard steps, focus, and form submission. Label the native input with a label or an explicit accessible name. Vertical presentation uses native CSS writing mode rather than a separate custom pointer implementation.

Defaults are min 0, max 100, step 1, and the midpoint snapped to step. An explicit minimum makes the step base unambiguous. Non-finite bounds fall back to defaults; non-positive or non-finite steps fall back to 1. `step: "any"` disables snapping. Values clamp to bounds and snap to valid steps, with ties toward the higher value; a maximum at or below the minimum yields the minimum. Changing bounds normalizes the exposed value without reporting a user action.

`onValueChange` receives cancelable change details and an abort signal. Native `input` requests changes; native `change` reports completion through `onValueCommit`, whose details are a notification, not an undo operation. Controlled refusals and canceled requests restore the DOM value. `setValue()` requests a value change with no native event and never emits a commit. Slider uses the shared committed value owner: suspended renders cannot change active input handlers, and a newer request inside a change callback supersedes the older request. A canceled or unchanged imperative request preserves any pending user commit. An accepted controlled change still commits when input and change arrive in the same batch. Form reset restores the initial uncontrolled value or the current controlled value without calling change/commit callbacks. Read-only sliders remain focusable and submitted, but pointer and value-changing keyboard actions cannot alter them; Tab remains native. Disabled state uses the native attribute and preserves existing host, Field, and inherited fieldset constraints, including the native first-legend exception.

## Reference behavior and performance

Dialog drag dismissal follows [Base UI’s inside-press protection](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/floating-ui-react/hooks/useDismiss.ts). Initial menu focus and focus return across sibling popups were checked against [MenuPopup](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/menu/popup/MenuPopup.tsx) and FloatingFocusManager; native host constraints were checked against MenuSubmenuTrigger and ComboboxInput.

The inline Combobox dismissal policy follows [Base UI's inline dismissal behavior](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/combobox/root/AriaCombobox.tsx). Command uses explicit item data and cached filtering rather than inspecting rendered children. Context Menu follows [Base UI's pointer and keyboard trigger model](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/context-menu/trigger/ContextMenuTrigger.tsx), while delegating touch context menus to the browser. Slider separates cancelable value changes from commit notifications, as does [Base UI Slider](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/slider/root/SliderRoot.tsx). Controlled inputs restore refused edits, consistent with [React DOM input restoration](https://github.com/facebook/react/blob/278794d7dee9cd2a3a2aaf9f0b2a4b8b747d74ee/packages/react-dom-bindings/src/client/ReactDOMInput.js). These are behavioral references, not API or browser-support parity claims; Fig uses native host events, range inputs, dialogs, and popovers.

Composite registration performs eager uniqueness scans only in development. Production registration does not repeatedly query the full list for each bound item. Explicit navigation/reconciliation reads still inspect live DOM order so reordered and independently mounted descendants remain correct. Combobox scrolls only for pending keyboard navigation, following [Base UI list navigation](https://github.com/mui/base-ui/blob/33a72a48394096c4c91c5dc8cd5c0888701edb3b/packages/react/src/floating-ui-react/hooks/useListNavigation.ts). Command search indexes and filtered results are memoized by input data/query, and Combobox before-paint reconciliation shares one ordered option snapshot. Slider value normalization is constant-time, with no layout reads or custom drag listeners.
