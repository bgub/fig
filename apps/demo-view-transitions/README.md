# Fig View Transitions

Explore native view transitions in Fig. Open the [interactive examples](https://fig.bgub.dev/examples/view-transitions) or run it locally with the commands below.

## Try a component

- **Layout** includes Grid to list, Reorder and Shared element.
- **Components** includes Tabs, Accordion and Image carousel.
- **Page** includes Navigation and Theme switch.
- **Advanced** includes Calendar zoom, Kanban board, Music player, Command palette, Photo stack, Spatial navigation, Code editor, Back gesture, Async transitions and Choreography.

Try [Calendar zoom](https://fig.bgub.dev/examples/view-transitions?demo=calendar-zoom) on June 10. Each shared event keeps a single sharp label while its colored bounds change size. In [Choreography](https://fig.bgub.dev/examples/view-transitions?demo=choreography), change the destination while the photos are still moving. In [Back gesture](https://fig.bgub.dev/examples/view-transitions?demo=back-gesture), drag from the blue edge or use the Inbox button to inspect the animation without dragging.

The player synthesizes a short instrumental with Web Audio. The async profile uses a local `ReadableStream` with predictable timing and three Fig Suspense boundaries. The profile can be opened and closed in reverse. Once a section arrives, its reveal can be inspected and scrubbed, and its data stays loaded.

Choose **Slow motion** to stretch the next transition from 480 ms to 1.8 seconds. Press **Reverse** during playback to retrace the same path from the current frame. You can also use the example’s own controls, such as **List** followed by **Grid** or **Next** followed by **Previous**. A third destination starts a new transition.

Choose **Inspect** and switch the team layout to pause it. Drag the timeline or select an individual avatar, name or role to follow it across the screen. **Reverse** changes direction without moving the slider. **Play** resumes in that direction. **Escape** closes the inspector.

The address bar follows the selected example. For example, [Tabs](https://fig.bgub.dev/examples/view-transitions?demo=tabs) opens the department switcher. Reduced motion and unsupported browsers get immediate updates.

## Reuse an example

Choose **Code** and copy the component, its stylesheet and the two shared motion files into the same folder in a Fig app. The viewer loads the [running source files](src/toolkit/examples) when you open Code.

Each component owns its layout and interactions. [motion.ts](src/toolkit/examples/motion.ts) handles playback, swipes and custom paths. [motion.css](src/toolkit/examples/motion.css) defines the shared transition classes.

Use the Fig DOM JSX runtime (`jsxImportSource` set to `@bgub/fig-dom`). The examples using portraits also link to [team.webp](public/team.webp), a sheet of six generated portraits of fictional people. Place it in your app’s public directory.

Render the component without props, for example `<GridToList />`. Pass `slow` to slow down the motion or `onTransition(event, signal, reverse)` to inspect the transition and connect your own reverse button. The examples use Fig's [view transition APIs](https://fig.bgub.dev/concepts/view-transitions). Grid to list also adjusts the native keyframes through Fig's pseudo-element handles in browsers with nested transition groups.

The landscape examples link to their images from the Code tab. Save the WebP files under `public/photos/`. The square crops come from Unsplash [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [peaks](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35) and [ocean](https://images.unsplash.com/photo-1475924156734-496f6cac6ec1).

### How reversal works

`useMotion` keeps the rendered snapshot (`value`) stable while controls follow the requested destination (`target`). Going back changes the playback rate on the existing animations. Choosing a third destination starts a new capture. The [inspector](src/Inspector.tsx) can pause and seek the same animations.

## Run Locally

First ensure workspace dependencies (including `@bgub/fig-vite`) are built once:

```sh
pnpm turbo run build --filter=@bgub/fig-demo-view-transitions...
```

Start the Vite dev server via Portless on a local `.test` HTTPS URL (resolves `@bgub/fig*` directly from workspace source with Fast Refresh):

```sh
pnpm --filter @bgub/fig-demo-view-transitions dev
```

Or run Vite directly on `http://127.0.0.1:4192`:

```sh
pnpm --filter @bgub/fig-demo-view-transitions dev:app
```

Or serve the production bundle on `http://127.0.0.1:4192`:

```sh
pnpm --filter @bgub/fig-demo-view-transitions build
pnpm --filter @bgub/fig-demo-view-transitions preview
```

## Verify

Run the type checker, production build and Playwright suite.

```sh
pnpm --filter @bgub/fig-demo-view-transitions typecheck
pnpm --filter @bgub/fig-demo-view-transitions build
pnpm --filter @bgub/fig-demo-view-transitions test:e2e
```
