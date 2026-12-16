import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
} from "@bgub/fig-tanstack-router";
import { StartScripts, type StartDataContext } from "@bgub/fig-tanstack-start";
import style from "../styles/globals.css?url";

export const Route = createRootRouteWithContext<StartDataContext>()({
  component: Document,
  head: () => ({
    links: [
      { rel: "stylesheet", href: style, precedence: "app" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
    meta: [
      { title: "fig-cn — shadcn/ui for Fig" },
      {
        name: "description",
        content:
          "Browse and install shadcn/ui components for Fig, built with @bgub/fig-headless and Tailwind CSS.",
      },
    ],
  }),
  notFoundComponent: () => (
    <main class="mx-auto max-w-xl space-y-4 px-6 py-24">
      <h1 class="text-2xl font-semibold">Page not found</h1>
      <Link class="underline underline-offset-4" to="/">
        Back to fig-cn
      </Link>
    </main>
  ),
});

function Document() {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <HeadContent />
      </head>
      <body class="bg-background text-foreground antialiased">
        <Outlet />
        <StartScripts />
      </body>
    </html>
  );
}
