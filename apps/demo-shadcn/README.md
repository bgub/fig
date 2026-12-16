# fig-cn

[Browse the registry](https://fig-cn.bgub.dev/r/registry.json) for Fig components
built on `@bgub/fig-headless` and Tailwind CSS v4.

Use a Fig TypeScript app with `jsxImportSource` set to `@bgub/fig-dom` and
`@/*` mapped to `./src/*`. Import `src/styles/globals.css` from your entry point
and start it with `@import "tailwindcss";`.

> Select and Menubar need the multiple-selection and `useMenubar` APIs from
> Fig main. Until those ship on npm, install a workspace build of
> `@bgub/fig-headless` first.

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
    "@fig-cn": "https://fig-cn.bgub.dev/r/{name}.json"
  }
}
```

```sh
npx shadcn add @fig-cn/style @fig-cn/button @fig-cn/dialog
```

The style item writes `src/styles/fig-cn.css` and adds an import to your global
stylesheet. If your stylesheet lives outside `src/styles`, adjust that relative
import. Install the theme once.

You can also omit the `registries` entry and install by URL. Dependencies still
come from fig-cn.

```sh
npx shadcn add https://fig-cn.bgub.dev/r/dialog.json
```

## Local registry

Run `pnpm build:registry` in this directory to generate `public/r`. Both
`pnpm dev:app` and `pnpm build` generate it automatically. Set
`FIG_CN_REGISTRY_URL=http://127.0.0.1:4190/r` to resolve dependencies locally.
