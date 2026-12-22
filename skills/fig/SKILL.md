---
name: fig
description: Guide and gotchas for writing app code with Fig (@bgub/fig, @bgub/fig-dom, @bgub/fig-tanstack-start, @bgub/fig-headless, @bgub/fig-convex). Use when writing or debugging Fig components, installing shadcn-compatible UI components with fig-cn, React-to-Fig API differences, `bind` callbacks, event listeners, TanStack Start routing/loaders, or symptoms like focus theft, duplicate listeners, infinite re-renders, or client navigations where the URL changes but the page doesn't.
---

# Fig

## Keep `bind` callbacks stable

Fig aborts a `bind` callback's `AbortSignal` and re-runs it after every commit where that callback's identity changed. An inline `bind={(el, signal) => ...}` allocates a new function on every render, so it tears down and re-runs on every commit.

### Recurring failure patterns

- **Focus theft after save or unrelated updates:** Focusing an input inside an inline `bind` re-runs on every commit — _after_ Fig's commit-level focus preservation — pulling focus back to that input after saving or updating sibling state.
- **Repeated renders and stalled route transitions:** Calling `setState` inside an inline `bind` loops even when setting the same value (`useState` does not eagerly bail out at dispatch time): `render → new bind → setState → render`. Because `setState` schedules default-priority work while `@bgub/fig-tanstack-router` schedules client navigations in a Fig transition, the loop starves route transitions: the URL updates, but the new page never commits.
- **Listener churn and duplicate leaks:** Attaching a `keydown` (or other DOM) listener inside an inline `bind` tears down and re-registers it on every commit — and leaks a duplicate listener every commit if `{ signal }` is omitted.

### Recommended patterns

- **Use `mix={on(...)}` for element events, not `bind`.** Changing only the handler updates the existing listener in place without re-registering the native listener, and Fig cleans it up on unmount:

  ```tsx
  import { on } from "@bgub/fig-dom";

  <input
    mix={on("keydown", (event) => {
      if (event.key === "Enter") saveDraft();
    })}
  />;
  ```

- **Stabilize `bind` with `useCallback`, attach cleanup to `signal`, and read latest state via `useStableEvent`.** Use this for `document`/`window` listeners, observers, or imperative DOM setup:

  ```tsx
  import { useCallback, useStableEvent } from "@bgub/fig";

  const onKeyDown = useStableEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") close(draft);
  });

  const bindShortcuts = useCallback(
    (_el: HTMLElement, signal: AbortSignal): undefined => {
      document.addEventListener("keydown", onKeyDown, { signal });
    },
    [onKeyDown],
  );

  return <section bind={bindShortcuts} />;
  ```

- **Annotate extracted `bind` callbacks with `: undefined`, not `: void`.** `Bind<T>` is `(node: T, signal: AbortSignal) => undefined`. A block-bodied `useCallback` infers `=> void`, which fails typechecking unless annotated `: undefined` (or typed as `Bind<HTMLInputElement>`). Never return a cleanup function.
- **Gate one-shot focus with a stable `bind` or `useBeforePaint`.** For mount-only focus, use a `[]`-deps `useCallback` and toggle it conditionally when needed:

  ```tsx
  const focusOnMount = useCallback((el: HTMLInputElement): undefined => {
    el.focus();
  }, []);

  return <input bind={isEditing ? focusOnMount : undefined} />;
  ```

  For focus transitions on an already-mounted element, use `useBeforePaint` with explicit deps instead of an inline `bind`.

- **Combine multiple binds as an array: `bind={[pref.bind, bindShortcuts]}`.** Fig tracks each array entry independently by slot position and callback identity, so a fresh array literal does not restart stable members, and falsy entries (`[enabled && bindShortcuts, focusOnMount]`) preserve sibling slot positions. Avoid calling `composeBind(...)` inline during render: it allocates a new wrapper function every render and restarts every wrapped bind.
- **Expect dev strict re-runs.** In development, first-time binds run, abort their signal, and run again with a fresh signal so missing `{ signal }` cleanup surfaces immediately.

## TanStack Start & Router gotchas

- **Route `loader` must return `void` when `router.context.data` is configured — watch out for `Promise.all(...)`.** Fig data resources are the single route-data cache (there is no `useLoaderData`), and returning _any_ non-`undefined` value from `loader` throws in development. A common trap is returning `Promise.all([...])` directly (which resolves to an array of `undefined`s):

  ```tsx
  // Bad: resolves to [undefined, undefined] -> throws in dev
  loader: ({ context }) =>
    Promise.all([ensureRouteData(context, a), ensureRouteData(context, b)]),

  // Good: awaits and returns undefined
  loader: async ({ context }) => {
    await Promise.all([
      ensureRouteData(context, a),
      ensureRouteData(context, b),
    ]);
  },
  ```

  Read the same resource key in the component with `readData(resource, ...args)`. For navigation-scoped values (such as a dynamic document title for `head()`), derive them from `loaderDeps`, search params (`useSearch`), or `beforeLoad` context (`useRouteContext`) instead of returning them from `loader`.

- **Keep uncached server functions out of `beforeLoad`.** TanStack runs `beforeLoad` sequentially parent → child on _every_ client navigation. Calling a `createServerFn` in layout and child `beforeLoad` hooks adds back-to-back blocking HTTP round trips on every link click even when client data is already live or cached. Keep `beforeLoad` to lightweight auth/context checks (reusing cached client auth/tokens on client navigations), and load data in `loader` through Fig's data cache.
- **Avoid blocking navigation or layout/child waterfalls (`ensureRouteData` vs `preloadData`).** Client navigations run inside a Fig transition, so awaiting `ensureRouteData` keeps the previous screen visible until the load resolves. Use `context.data.preloadData(resource, ...args)` (paired with `<Suspense>`) when you want instant transitions or want a layout query to run in parallel with child route loaders, and set `defaultPreload: "intent"` on `createRouter` to start loads on hover (`createRouter` already defaults `defaultPreloadStaleTime: 0` when `context.data` is configured so Fig owns retention).
- **URL changes but page stays stuck:** Check for an inline `bind` calling `setState` in the layout shell starving router transitions (see _Keep `bind` callbacks stable_ above).
- **Document shell, aliases, and transitions:**
  - Create the router store with `createStartDataContext()` (`@bgub/fig-tanstack-start`) and render `<StartScripts />` (not bare `<Scripts />`) at the end of `<body>` so Fig's snapshot and streaming markers emit in order.
  - File routes use TanStack's Solid compatibility target (`createFileRoute` from `@tanstack/solid-router`; no Solid runtime is loaded). Mirror the compatibility paths in `tsconfig.json` (`"@tanstack/solid-router"` → `@bgub/fig-tanstack-router`, `"@tanstack/solid-start"` → `@bgub/fig-tanstack-start`) pointing to the actual installed packages, and set `resolve.dedupe: ["@bgub/fig", "@bgub/fig-dom", "@tanstack/router-core"]` in `vite.config.ts`.
  - Animate routes with Fig's `<ViewTransition>` boundaries; TanStack Router's document-level view-transition option is disabled in the Fig adapter.

## Key API differences from React

| React                                   | Fig                                        |
| --------------------------------------- | ------------------------------------------ |
| `className`, `htmlFor`, `tabIndex`      | `class`, `for`, `tabindex` (native names)  |
| `onClick={fn}`                          | `mix={on("click", fn)}` (`@bgub/fig-dom`)  |
| `ref`, `forwardRef`                     | `bind={(el, signal) => ...}`               |
| `dangerouslySetInnerHTML`               | `unsafeHTML` (plain string)                |
| `useEffect` / `useLayoutEffect`         | `useReactive` / `useBeforePaint`           |
| `useInsertionEffect` / `useEffectEvent` | `useBeforeLayout` / `useStableEvent`       |
| `startTransition`                       | `transition`                               |
| `use(context)` / `use(promise)`         | `readContext` / `readPromise` / `readData` |
| `use(browser())`                        | `readBrowser(reason?)` (`@bgub/fig-dom`)   |
| `<Ctx.Provider value={v}>`              | `<Ctx value={v}>`                          |
| RSC / Flight                            | Payload (`createPayloadComponent`)         |

- **`AbortSignal` cleanup everywhere:** Effects, `bind`, `on()`, `useStableEvent`, transitions, actions, and data loaders all use an `AbortSignal` for lifetime cleanup — never React-style returned cleanup functions. Effects (`useReactive`, `useBeforePaint`, `useBeforeLayout`), `bind`, and `dataResource` `watch` callbacks must return `undefined`; other signal-bearing callbacks keep their own return values (`useActionState` returns next state, `dataResource` loaders return data, `transition` callbacks may return a promise).
- **Native DOM & event semantics:** HTML/SVG props use native names (`stroke-width`, `xlink:href`) and `style` accepts string values only (no auto-`px`). `input` fires per edit while `change` fires on commit (no React `onChange` remapping); `focus`/`blur` do not bubble (use `focusin`/`focusout`).
- **Omitted React APIs:** No class components, `StrictMode` (dev is always strict), `useRef` (use `bind` for DOM or `useMemo(() => ({ current: null }), [])` for mutable boxes), `useReducer`, or `memo()`. `lazy(load)` resolves to the component directly, not `{ default }`.
- **JSX & package homes:** Set `"jsxImportSource": "@bgub/fig-dom"` in `tsconfig.json` (not `@bgub/fig`). Every export has one home; renderer packages never re-export `@bgub/fig`.
- **Async handles across `await`:** Capture `const data = readDataStore()` synchronously before yielding (or use `root.data` / `context.data`), and wrap post-`await` transition updates in `update(() => ...)`.

## UI components (fig-cn)

**Do not install default shadcn/ui (React / Radix / Base UI React) components into a Fig app.** Use [`fig-cn`](https://fig.bgub.dev/components) for shadcn-compatible Fig components built on `@bgub/fig-headless` and Tailwind CSS v4. Check the [full catalog](https://fig.bgub.dev/r/registry.json) for component names. For custom widgets outside the catalog, use `@bgub/fig-headless/*` primitives.

Map `@/*` to `./src/*` in `tsconfig.json`. Import `src/styles/globals.css` from your entry point and start the stylesheet with `@import "tailwindcss";`. Add `components.json` at the project root.

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/styles/globals.css",
    "baseColor": "neutral",
    "cssVariables": true
  },
  "aliases": {
    "components": "@/components",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "utils": "@/lib/utils",
    "hooks": "@/hooks"
  },
  "registries": {
    "@fig-cn": "https://fig.bgub.dev/r/{name}.json"
  }
}
```

Install `@fig-cn/style` once per app alongside your first components.

```sh
npx shadcn@latest add @fig-cn/style @fig-cn/button @fig-cn/dialog
```

The style item writes `src/styles/fig-cn.css` and adds `@import "./fig-cn.css";` to `src/styles/globals.css`. Adjust the relative import if your global stylesheet lives outside `src/styles`.

To skip the `registries` entry, install by URL (include `style.json` once for the theme).

```sh
npx shadcn@latest add https://fig.bgub.dev/r/style.json https://fig.bgub.dev/r/dialog.json
```

Both paths resolve transitive registry dependencies from fig-cn and automatically install `@bgub/fig-headless@alpha` for the dialog while headless is in alpha.

## Ecosystem packages

### Core & framework adapters ([`bgub/fig`](https://github.com/bgub/fig))

- [`@bgub/fig`](https://github.com/bgub/fig/tree/main/packages/fig) — core elements, hooks, mixins, context, Suspense, data & asset resources
- [`@bgub/fig-dom`](https://github.com/bgub/fig/tree/main/packages/fig-dom) — DOM renderer, hydration, `on()`, `bind`, portals, `createPayloadComponent`
- [`@bgub/fig-server`](https://github.com/bgub/fig/tree/main/packages/fig-server) — streaming HTML SSR, `prerender`, Payload streaming
- [`@bgub/fig-headless`](https://github.com/bgub/fig/tree/main/packages/fig-headless) — accessible headless UI widgets (**subpath imports only**, e.g. `@bgub/fig-headless/dialog`, `/menu`, `/select`, `/popover`, `/tabs`)
- [`fig-cn`](https://fig.bgub.dev/components) — shadcn-compatible UI registry ([`apps/demo-shadcn`](https://github.com/bgub/fig/tree/main/apps/demo-shadcn))
- [`@bgub/fig-tanstack-router`](https://github.com/bgub/fig/tree/main/packages/fig-tanstack-router) — TanStack Router adapter (`createRouter`, `Link`, `Outlet`, `ensureRouteData`)
- [`@bgub/fig-tanstack-start`](https://github.com/bgub/fig/tree/main/packages/fig-tanstack-start) — TanStack Start adapter (`createStartDataContext`, `StartScripts`, Vite plugin, `serverPayload`)
- [`@bgub/fig-tanstack-db`](https://github.com/bgub/fig/tree/main/packages/fig-tanstack-db) — TanStack DB adapter for Fig
- [`@bgub/fig-vite`](https://github.com/bgub/fig/tree/main/packages/fig-vite) — Vite plugin for `__FIG_DEV__` gating and Fast Refresh

### Integrations ([`bgub/fig-integrations`](https://github.com/bgub/fig-integrations))

All integration packages use **subpath imports only** (no root barrel):

- [`@bgub/fig-convex`](https://github.com/bgub/fig-integrations/tree/main/packages/fig-convex) — Convex live queries, SSR, Suspense, and app data (e.g. `@bgub/fig-convex/app`)
- [`@bgub/fig-better-auth`](https://github.com/bgub/fig-integrations/tree/main/packages/fig-better-auth) — Better Auth sessions, request tokens, and proxying
- [`@bgub/fig-virtual`](https://github.com/bgub/fig-integrations/tree/main/packages/fig-virtual) — TanStack Virtual Core adapter
- [`@bgub/fig-charts`](https://github.com/bgub/fig-integrations/tree/main/packages/fig-charts) — TanStack Charts adapter
