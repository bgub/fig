# Fig documentation

[fig.bgub.dev](https://fig.bgub.dev/) runs on Fig TanStack Start. From the repository root, use Node 24 and the pnpm version pinned in the root package manifest.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec turbo run build --filter=@bgub/fig-docs...
corepack pnpm --filter @bgub/fig-docs dev
```

Edit the original Markdown or the overview and getting started templates. The allowlist in [content.mjs](./content.mjs) determines which guides, concepts, and library references become public HTML and Markdown. Vite regenerates the ignored files under `src/generated`.

## Interactive examples

The docs share the playgrounds in [demo-view-transitions](../demo-view-transitions) and [demo-payload](../demo-payload). Open `/examples/view-transitions` or `/examples/streaming` on the docs server. Streaming uses the same origin for the dashboard, post and weather payloads.

Run `pnpm --filter @bgub/fig-docs test:e2e` to build the docs and exercise both pages in Chromium.

## Production

The Vercel project `fig-docs` builds pushes to `main` with `apps/docs` as its root. Keep access to files outside the root enabled for workspace packages and Markdown. [vercel.json](./vercel.json) runs the workspace build, then [build-vercel.mjs](./build-vercel.mjs) packages static assets and the streaming server handler.

After building locally, check the deployed HTML, Markdown, index, links, and missing routes against the generated page list.

```sh
corepack pnpm --filter @bgub/fig-docs check:docs https://fig.bgub.dev
```
