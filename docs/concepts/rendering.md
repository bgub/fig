# Rendering

Status: stable

Rendering turns Fig elements into host nodes. It may pause, restart, or reuse existing work, but commit is the only phase allowed to change the host environment.

For a gentler introduction to fibers and lanes, read [Fiber architecture](../2-fiber-architecture.md).

## Elements And Children

Elements are plain objects branded with a string-keyed `$$typeof` symbol. `FigNode` is the one public children type: elements, portals, promises, text, booleans, empty values, and arrays. `AwaitedFigNode` exists only for APIs whose outer promise must assimilate a root thenable; it is not another children type.

`Fragment` is a symbol. `Suspense`, `Activity`, `ErrorBoundary`, `Assets`, and `ViewTransition` are branded callable values so TypeScript treats them like components.

`lazy(load)` is a component built over `readPromise`. Its loader returns the component itself—there is no `{ default }` unwrapping—and preserves that component's props.

Portals render into another host container but remain children in the logical Fig tree. Context, effects, errors, and event bubbling follow that logical position.

## Child Normalization

Client and server rendering share the same normalization code. It:

- flattens arrays;
- removes booleans, `null`, `undefined`, and empty strings;
- converts numbers to text;
- merges adjacent text from one children array; and
- keeps each promise as its own child slot.

The internal union is `element | portal | thenable | string`.

Removing empty children does not shift identity. An unkeyed child keeps the slot it had in its children array, counting `null`, booleans, `undefined`, and empty strings, so `{open && <Panel />}<Counter />` keeps `Counter`'s state when `Panel` appears. A nested array gives its children their own slots, like a Fragment in React, so an unkeyed sibling after a list keeps its state as the list grows. Merged text takes the slot of its first piece. Slots only affect matching: hydration, placement, and `useId` still use positions among the normalized children.

A promise child gets its own fiber but adds no DOM wrapper. Pending promises suspend, fulfilled values render in that slot, and rejected or invalid values reach `ErrorBoundary`. Even an empty result keeps the slot so reconciliation and hydration agree about where it was.

Promise identity is the slot's async identity. Server renderers retain the exact promise in their task, and Payload decoding produces stable promises. Client code must also preserve identity across retries:

```tsx
const child = useMemo(() => loadPanel(id), [id]);
return <Suspense fallback={<Spinner />}>{child}</Suspense>;
```

Creating a new promise on every render continually replaces the pending work. Direct async client components have the same problem and are unsupported. Promise slots have no key, so wrap one in a keyed Fragment when promises can reorder.

## Bailouts

Fig skips a fiber when its props are identical, it has no work in the current lanes, and none of its context reads changed.

There are two cases:

1. If descendants are also clean, Fig adopts the committed children without cloning them. Render and commit walks skip the whole subtree.
2. If a descendant has work, Fig descends into the children that have work and leaves out the others.

This is why Fig has no `memo()`. Stable child identity already skips unchanged siblings; `useMemo(() => <Panel />, deps)` can deliberately pin a larger subtree.

Context invalidation is lazy. Providers do not eagerly walk their entire subtree. Each consumer records the value it read, and a would-be skip point checks changed providers before adopting the subtree. Per-fiber context summaries prune that search and nested providers stop it. Each summary is a conservative 32-bit mask of the context reads in that subtree, including the fiber itself. Contexts may share a bit; collisions only broaden the search, while exact context identity and value comparisons determine which consumers update.

Suspense boundaries always run their begin phase because hidden primary content may need a retry.

## Permanent And Work Fibers

Each mounted node has one permanent fiber for as long as it is mounted, and `root.current` stays the same fiber from commit to commit. A render creates a work fiber for each mounted node it visits; `alternate` links the two until commit. A new node renders straight into its permanent fiber. Commit applies host mutations, moves the finished work into the permanent fibers, and only then runs callbacks and effects, so user code never observes a half-moved tree. Nothing outside a render may keep a work fiber: subscriptions, effect owners, queues, and retries refer to the permanent one.

A parent may leave out children that a render does not need to visit. Its work fiber then links only the visited children, and the full list is the permanent list with the visited children in place of their permanent fibers. This applies when a parent bails out, and also when it renders and every child keeps its position, type, key, and existence. A child is left out when its props are identical, it has no work in the current lanes, and it reads no context that changed. The first difference in the list starts it over with all children.

All children are visited where something reads the whole finished list: hydration, visibility changes, error boundaries, host instances that are still being assembled, and view transitions.

## Interrupted Renders

Higher-priority work, a suspension that keeps the committed content, and a store or data resource that changed after it was read all make Fig discard an unfinished tree and start over. It keeps the results of the components that finished: their hooks, effects, reads, and returned children. The next attempt is an ordinary render from the committed tree, except that a component whose inputs are the same takes its earlier result instead of running again.

A result is found by the component's permanent fiber or, for one that is mounting, by its props object, which is the same again when the parent keeps its own result. The attempt that reaches the component compares everything it read:

- its props, its type (which hot refresh replaces), and its committed props and hooks;
- the position of its state queues;
- the values of its contexts, external stores, and data resources, which it reads through the store again; and
- whether the effects it left running still run.

Nothing invalidates a result from outside, so features that change the tree, such as hydration, visibility, and view transitions, need no knowledge of it. A hook with a new kind of input must add a comparison.

A component that has to run again returns new elements, even where nothing changed. Fig compares them with the ones it returned before the interruption. Where the type, key, and props of a component are equal, it takes its earlier result. It gets the new props object, but its hooks and children keep the earlier one. So its next own update can run an effect again that depends on `props` or `children` as a whole, once, as if its parent had rendered again. Children are compared recursively and matched by key, everything else by identity. So typing into a field does not start over the page that is opening next to it. This happens only between attempts of an unfinished render; an ordinary update still renders every child whose element is new. A new inline callback makes an element differ, but the elements its component returns can still match.

An object that is changed in place looks the same. A mounting component that already read it during an interrupted render keeps what it read until it renders again. Replace the object, or read it through `useSyncExternalStore`.

Some components always render again: those that skipped an update or scheduled more work, that suspended or threw, that showed an optimistic update, or that hydrate. Urgent and offscreen renders keep no results. Within one attempt a result is used once, because an element that appears twice needs separate state. Results belong to the lanes of their attempt; another attempt can use them if it renders the same lanes or adds transitions to them, and a commit of any of the lanes drops them. Keeping results is an optimization: starting without them must produce the same tree, state, and effects, except for that one run.

Rebuilding the tree from kept results still takes time. If something interrupts Fig more often than that, no attempt would finish. So after an attempt that began no more fibers than an earlier one for the same lanes, the next one catches up: the time that rebuilding takes up to that point does not count towards yielding, and as much again may go to new work. Only what a kept result leads to counts as rebuilding: a component that takes one and the elements that it returned. Everything else is new work, because it can take any amount of time again, and so is what a boundary shows instead of its content. Fig does not know which of the returned elements it had reached before. If a component before them now returns less, the time may include as many new elements, once. A requested paint always comes first and ends the extra time. Hydration keeps no results and gets no extra time. An attempt that suspends does not make the next one catch up, nor does one that caught up without getting further.

Rebuilding the tree from kept results still takes time. If something interrupts Fig more often than that, no attempt would finish. So after an attempt that began no more fibers than an earlier one for the same lanes, the next one catches up: the time that rebuilding takes up to that point does not count towards yielding, and as much again may go to new work. Only what a kept result leads to counts as rebuilding: a component that takes one and the elements that it returned. Everything else is new work, because it can take any amount of time again, and so is what a boundary shows instead of its content. Fig does not know which of the returned elements it had reached before. If a component before them now returns less, the time may include as many new elements, once. A requested paint always comes first and ends the extra time. Hydration keeps no results and gets no extra time. An attempt that suspends does not make the next one catch up, nor does one that caught up without getting further.

## Strict Development Rendering

Development is always strict; there is no `StrictMode` component or opt-out.

Each component invocation runs once as a shadow pass and once for real. Fig discards the shadow hook state and effects; queue reads never consume incoming updates. First-time effects and binds also run, abort, and run again with a fresh signal.

Server rendering never double-invokes. Production removes the client checks through compile-time `__FIG_DEV__` gates.

## Diagnostics Before Commit

Duplicate keys, invalid children, render-phase state updates, and invalid DOM nesting throw before commit instead of warning afterward.

Client and server rendering share the nesting tables. They model browser parser behavior such as table scope, nested buttons, and implied closing of `li`, `dd`, and `dt`. Whitespace-only text and hoisted assets are exempt.

Portal validation starts from the portal target's host ancestors. Server tasks carry the logical ancestor stack across suspension.

## Hydration Tails

Normally, hydration must consume every ordinary server node. A renderer may allow unmatched nodes in host-owned singleton containers through `canRetainHydrationTail`.

Fig DOM permits this for `<html>`, `<head>`, and `<body>`, where extensions may append unrelated nodes before hydration. Those nodes remain outside Fig and are never updated or removed by reconciliation.

## Commit And Batching

Batching is automatic. Updates from the same tick and root renders coalesce; `flushSync` is the escape hatch. Root renders are queued by lane and rebased like component state. An urgent child update uses committed root props while a lower-priority root render remains pending; replaying skipped work cannot overwrite a newer synchronous root render. Root queues are processed inside the root work unit, after retiring its consumed lanes, just like component queues. Each queue reads through a captured position in its update history without removing updates. Commit acknowledges only that observed prefix; updates arriving later remain pending. Abandoned renders and strict shadow passes discard their candidate state without restoring queues. Priority rebasing retains skipped updates and replays subsequent applied updates in dispatch order. After mutations, commit calls `requestPaint()` so the scheduler yields before starting more work.

Root renders and state, transition, and action hooks carry update queues and rebase state. Other hook kinds retain only their own value or lifecycle state, without allocating unused queues.

Fig records fiber-local commit work in a sparse per-root index during render. Effects, data subscriptions, external stores, deletions, caught errors, live hooks, and ordinary host updates can then commit without scanning the entire finished tree.

The index is an optimization, not a second source of truth:

- each fiber appears at most once;
- a Suspense or error capture rolls back one attempt checkpoint, releasing discarded reads and boundary retries alongside indexed work; speculative caught errors and their fallbacks are discarded too, and their ancestor path is invalidated so a retry cannot adopt the abandoned failure;
- Suspense indexes the retained primary boundary when moving committed content into hidden state; commit retires hooks across its forest before before-layout effects;
- render restart and commit clear the index; and
- development builds compare indexed behavior with the original tree walks.

Placements, visibility changes, and hydration still use flags and pruned tree walks because their order depends on host structure. First commits stay on those paths as well. Updates to already committed host and text instances use the sparse index. Host and text fibers determine their pending updates at the start of their begin phase, before bailouts and descendants; child matching only establishes identity and placement. This keeps host-requested updates for stable props, parent-before-child host updates, and render-error recovery for host update predicates.

Fig DOM uses native `moveBefore()` for existing nodes when both nodes share a shadow-including root. This preserves browser-managed state such as animations and native dialog/popover top-layer membership. New nodes, separate detached trees, cross-document moves, and browsers without atomic moves use ordinary insertion.

Focus and selection belong to the whole commit. Immediately before host mutations, Fig DOM captures the focused element and its input/textarea selection or DOM selection boundaries and direction. After all mutations, it restores surviving selection and focus without requesting a scroll, then publishes the committed tree, activates binding callbacks, and runs `useBeforePaint`. Deferred view-transition commits capture when their mutation transaction actually runs. Removed nodes and hidden elements are not restored; removed selection endpoints are skipped and text offsets in surviving nodes are clamped to their new lengths.

DOM boundaries between children follow child identity rather than a saved child index. A range starts before the next child and ends after the previous child; at the container edges, they fall back to after the last child or before the first child, respectively. A collapsed caret uses the start rule for both endpoints, so it stays before the next child, or after the original last child at the end. An empty container retains offset zero. Removed boundary children and ranges whose boundary order reverses or collapses through child reordering are not restored. This preserves the selected content when unrelated siblings are inserted or deleted. Remapped boundaries are reasserted even if the live DOM Range already reports the new positions, because browsers can retain stale positions for typing. Unchanged boundaries, direction, and focus need no restoration or visibility check.

This is an ordering contract: native event listeners and custom-element lifecycle callbacks still run with native semantics during mutation and restoration. Fig-owned `bind` callbacks run afterward, against the completed DOM, so restoration does not overwrite their focus, caret, selection, or blur choices. Restoration performs at most one selection repair followed by at most one explicit focus attempt. Selection repair can itself focus an editing host and fire listeners; the following focus attempt can overwrite their choices, including a redirect to another control. Fig does not suppress native events, infer callback intent, or retry this sequence in response to callbacks. `useBeforePaint` runs after bindings and retains the final say over component focus and selection. This makes multi-node commits deterministic without making every DOM move a separate focus-policy boundary.

Focus lookup starts in the root container's document or shadow root and descends through open shadow roots. Shadow selection boundaries use `getComposedRanges()` when available, otherwise native DOM ranges. A closed shadow root is accessible when Fig renders inside it; an outside renderer cannot discover its focused descendant. Preservation is scoped to the accessible focus in that document/root, including same-document portals. Cross-document portal focus requires the component's own policy. Fallback insertion cannot preserve native top-layer membership or every other browser-managed state that atomic moves preserve.

View transitions assign indexed mutations to the nearest transition boundary, to the root, or to nothing when a portal breaks ownership. This avoids another subtree walk without changing which mutations count.

## External Store Consistency

Before committing concurrent work, Fig rechecks the external-store snapshots and data-resource values recorded by visible components in the render attempt. A mismatch or snapshot error discards the speculative tree and retries synchronously before host mutations or effects publish it. This also applies when `flushSync` finishes work that previously yielded, or when a finished tree resumes after being parked by a commit coordinator. A coordinator that delays the mutation transaction revalidates once more at mutation time. Stale transactions release their prepared capture without publishing hooks, effects, host mutations, or capture callbacks; fresh work is then scheduled. Fresh synchronous renders do not need the additional yield-consistency pass. Only client external-store reads register consistency observations with the render attempt. Server-snapshot reads register subscription work without a precommit client-snapshot check, preserving the hydration contract even after a selective hydration cursor clears. Their subscriptions reconcile the client snapshot after hydration commits. Client snapshot reads in the same transaction still undergo consistency validation.

Data-resource subscription commit also compares the recorded values after subscriptions are installed. If commit callbacks changed data before its reader subscribed, the reader is scheduled again: synchronously for visible content, or at offscreen priority for hidden content. The commit completes before this correction runs; deferred captures release before the correction can publish.

Subscription teardown clears ownership before invoking user cleanup, so reentrant notifications and throwing cleanups cannot reuse a retired subscription. Subscription-time snapshot errors schedule the consuming component instead of escaping the store notification callback, allowing its ErrorBoundary to handle the error during render. This follows React's [precommit consistency validation](https://github.com/facebook/react/blob/278794d7dee9cd2a3a2aaf9f0b2a4b8b747d74ee/packages/react-reconciler/src/ReactFiberWorkLoop.js) and [snapshot-change detection](https://github.com/facebook/react/blob/278794d7dee9cd2a3a2aaf9f0b2a4b8b747d74ee/packages/react-reconciler/src/ReactFiberHooks.js).

## Render Unwinding

The active fiber return chain is the render handler stack. A thrown promise or error walks outward once, restoring provider values as it leaves their scopes and stopping at the nearest eligible Suspense or ErrorBoundary. A boundary does not catch its own render or a throw from its active fallback. Hydration mismatches continue to the root recovery path. Commit-phase errors search the committed ancestry separately because no render scopes are active.

## Suspense Retries

An initially suspended primary may retain partial hook state for retry, but its render observations and commit work were discarded. Every retry re-renders that retained subtree, including completed siblings, to rebuild data and external-store reads and subscriptions before reveal. Completed speculative output is not a committed bailout source. Retried mounts preserve hook retry state but recreate ordinary uncommitted host instances, so discarded children and props cannot leak into the reveal. Those hosts mount with all of their props and never receive an update from the discarded ones. Retained host and portal fibers still perform first-mount placement and acquisition. Deleting speculative content retires its bookkeeping without removing host nodes or releasing ownership it never acquired; committed hidden primaries retain their existing host identities.

The fallback on screen stays mounted while its boundary keeps waiting. A retry or update that suspends again updates that fallback in place, whether or not the boundary has shown its content before, so its state, DOM, effects, and running animations survive.

A nested boundary inside that retained primary is new as well, even if an earlier attempt completed it. If it suspends as the outer boundary reveals, it shows its own fallback, in a transition too: there is no visible content to preserve. An alternate therefore does not prove that a boundary was committed; its ancestors must also have one.

When a fallback preserves an already committed primary, commit releases the original lane ownership of the updates that primary attempted, including pending prefixes and updates already retained in committed rebase history. This makes the complete attempted state eligible for retry without first revealing stale state. Each read retains the lanes of its attempt; updates that render skipped, or that arrived after its read boundaries, retain their priority. Retaining the committed primary does not count as new reads. Render shares its existing forest without mutating committed parent links; commit reparents its immediate children and clears descendant scheduling lanes during the existing hide traversal. Queue history remains available for retry. Discarding a fallback before commit changes neither incoming queue history nor committed rebase history. Skipped queue entries also retain their owner's pending lanes, so an urgent reveal neither publishes half of a transition nor strands its remaining updates.

Updates queued behind a committed Suspense fallback keep their batch lane so a discarded render cannot reveal them independently of visible siblings. If the batch commits another fallback before reaching a hidden queue, its unread updates become eligible for retry with that commit, even if a later update keeps their lane pending. An explicit hidden Activity still schedules its subtree at offscreen priority.

Every suspension installs two kinds of wake-up:

- A root-level ping is attached during render. If that render is restarted or abandoned, resolving the promise can still revive the suspended lanes.
- A targeted boundary retry is recorded during render but attached only after commit, when the boundary fiber is known to be current.

If a `useDeferredValue` placeholder suspends before commit, the deferred render also processes the pending updates that produced it. This dependency is one-way: the original lanes can retry the placeholder independently, suspending on the final value preserves any pending ping for the placeholder, and committed Suspense boundaries still fall back when the deferred render carries urgent lanes. Scheduling the deferred render does not retry other suspended lanes, as any other update would: rendering schedules it again on every attempt, so two suspended lanes would keep reviving each other.

Wake-up listeners run through a native promise reaction in the async context where they were attached, including for custom thenables that invoke callbacks in the resolver’s context. Fulfillment and rejection both schedule one retry, without adopting the settlement value. Notification takes a microtask; it does not run synchronously inside the thenable’s resolver. This preserves the originating interaction context when the retry schedules work.

If an inner Suspense fallback also suspends, the surviving outer boundary inherits the discarded inner boundary's retry promises. Resolving either the primary content or its fallback can then retry the outer boundary; listeners never target an uncommitted inner fiber. Error-boundary capture still discards retries from its failed subtree.

A capturing boundary also takes over the data reads its discarded content was waiting on (reads that suspended or failed) and commits them with its fallback as its own data subscription. The waiting fallback therefore keeps those entries held, which is what keeps a push-only resource's watch open while it waits, and unmounting the fallback releases them so an abandoned load or watch can stop. A boundary drops those keys the next time it renders; if it suspends again, it takes over whatever its new attempt waits on. See [Watched Resources](./data.md#watched-resources).

Fig never trusts a fiber identity captured from unfinished work. A render may restart, reuse a fiber in place, or discard it entirely.

Deletion severs the removed subtree's parent links after cleanup. A late retry or stale setter then fails to find a root and becomes a no-op instead of scheduling phantom work.

Render and commit paths still treat a missing root as an invariant violation. APIs callable after unmount must tolerate it.

## Testing With `act`

While an `act` scope is open, Fig queues scheduler callbacks instead of posting them to the host. The outermost scope waits for the callback, drains work by priority, runs continuations, and repeats across microtask and macrotask turns until Fig has no scheduled work.

This covers renders, effects, updates after awaited code inside the callback, and Suspense retries that ping before `act` finishes. It does not advance arbitrary application timers.

A synchronous chain of more than 1,000 scheduler callbacks causes `act` to reject. Each continuation or task scheduled by a running callback adds one level. To bound branching loops, a single synchronous drain also rejects after 10,000 follow-up callbacks across all chains. Tasks queued directly by the caller are exempt from that total. When the outer scope rejects, Fig discards its remaining callbacks so later updates can schedule work on the same roots.
