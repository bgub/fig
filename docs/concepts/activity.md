# Activity

Status: stable

`<Activity mode="visible" | "hidden">` hides a subtree without throwing away its fibers, hooks, or state. Think of it as putting an existing UI to sleep and waking it later.

```tsx
<Activity mode={tab === "settings" ? "visible" : "hidden"}>
  <Settings />
</Activity>
```

Switching away preserves the Settings state, but its effects and subscriptions stop until the tab becomes visible again. Fig also clears [optimistic updates](./hooks.md#optimistic-state) in the hidden subtree, even when their transition continues elsewhere.

## Hiding A Tree

When an Activity becomes hidden, Fig:

- hides its host nodes through the renderer's `hideInstance` hooks;
- aborts effects, binds, stable events, transitions, and actions;
- pauses external-store subscriptions; and
- moves future updates onto the offscreen lane.

The aborted signals are the visibility notification. There is no separate visibility API.

Portals are included because Activity follows the logical Fig tree. A nested hidden Activity is its own boundary, so an outer hide does not walk through it.

## Revealing A Tree

Revealing makes the existing nodes visible again and re-arms deferred effects in their normal phase order. External-store subscriptions also start at reveal. A tree that first mounts while hidden does not run effects until it becomes visible.

Hidden updates can prerender at idle priority. Fig keeps the committed visibility in an `ActivityState` shared by the permanent fiber and its work fibers, so even an old setter knows that its tree is hidden. The state records the Activity's own mode, not that of an Activity around it. Only a commit changes it. An Activity left hidden by an attempt that suspended is therefore hidden for the first time when its content is revealed. Newly placed or updated host nodes are hidden as they commit.

On reveal, Fig includes pending offscreen work in the render and commits it with the visibility change. If a later or lower-priority batch updates the hidden tree while its visible siblings are still pending, a reveal before that batch commits shows only the earlier batch. This holds even when both batches use the same lane. Pending transition and action slots are retired when the tree hides, so `isPending` cannot remain stuck after reveal.

## Server Rendering And Hydration

When an already committed Activity hides before a Suspense boundary inside it hydrates, Fig hides the elements and text between the boundary's markers in place. Revealing before hydration finishes restores the server content. Siblings outside the Activity keep their visibility and node identity.

The server places hidden Activity content inside an inert `<template data-fig-activity>`. Its elements and text do not appear on screen before hydration.

A visible Activity has no markup. If one may have started since the server's last output, hydration could reach that one first and claim a template that belongs to a later Activity. The server then sets the attribute's value to the owner's id path, counted from the nearest host element or boundary, or from the root if there is none. A visible Activity on the client claims the template only if that is its own path. A hidden one always claims the template it reaches, because the server gave it one. In every other case the value stays empty, and the first Activity to reach the template claims it.

As for `useId`, the server and client must render the same components. A wrapper that only one side has does not matter above the point the path is counted from, but below it the paths differ. A visible Activity can then claim a template that is not its own, or fail to claim its own if the server hid it, and hydration may mismatch.

The client leaves that template dehydrated: no fibers, hooks, or hydration work are created until the Activity reveals. At reveal, Fig hydrates against the template contents and moves the same nodes into the live DOM. Node identity is preserved. If the server hid content that the client renders visible, the render that claims the template leaves it dehydrated and leaves work for another render after it commits. A discarded attempt therefore schedules nothing.

If an error or suspension leaves the Activity during hydration, Fig abandons the attempt and leaves the template untouched so a later reveal can retry cleanly. One that a boundary inside the Activity catches does not end hydration: what the boundary shows instead has to match the server HTML, and a mismatch client-renders that Activity (see [Mismatch Recovery](./hydration.md#mismatch-recovery)).

Suspense may continue streaming inside a hidden Activity. Its segments stage in hidden light-DOM containers.

The streaming operations then find their target in the template, or in the live DOM if the Activity revealed early. This works for nested hidden Activities, and for one inside a boundary that is still streaming. Either way, the completed boundary hydrates normally when the Activity becomes visible.
