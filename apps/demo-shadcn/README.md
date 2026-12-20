# fig-cn

[Browse the registry](https://fig.bgub.dev/r/registry.json) for Fig components
built on `@bgub/fig-headless` and Tailwind CSS v4.

Use a Fig TypeScript app with `jsxImportSource` set to `@bgub/fig-dom` and
`@/*` mapped to `./src/*`. Import `src/styles/globals.css` from your entry point
and start it with `@import "tailwindcss";`.

> While `@bgub/fig-headless` is in alpha, fig-cn installs
> `@bgub/fig-headless@alpha` (`>=0.1.0-alpha.3`).

Add this `components.json` at the project root.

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

```sh
npx shadcn add @fig-cn/style @fig-cn/button @fig-cn/dialog
```

The style item writes `src/styles/fig-cn.css` and adds an import to your global
stylesheet. If your stylesheet lives outside `src/styles`, adjust that relative
import. Install the theme once.

You can also omit the `registries` entry and install by URL (include `style.json`
once for the theme). Dependencies still come from fig-cn.

```sh
npx shadcn add https://fig.bgub.dev/r/style.json https://fig.bgub.dev/r/dialog.json
```

## Local registry

Run `pnpm build:registry` in this directory to generate `public/r`. Both
`pnpm dev:app` and `pnpm build` generate it automatically. Set
`FIG_CN_REGISTRY_URL=http://127.0.0.1:4190/r` to resolve dependencies locally.
