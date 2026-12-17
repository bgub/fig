import { DocsMenu } from "../article.tsx";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
} from "@bgub/fig-tanstack-router";
import { StartScripts, type StartDataContext } from "@bgub/fig-tanstack-start";
import { Header } from "../navigation.tsx";
import style from "../style.css?url";

export const Route = createRootRouteWithContext<StartDataContext>()({
  component: Document,
  head: () => ({
    links: [
      { rel: "stylesheet", href: style, precedence: "app" },
      {
        rel: "icon",
        href: "/favicon.ico",
        type: "image/x-icon",
        sizes: "16x16 32x32 48x48 64x64",
      },
    ],
  }),
  notFoundComponent: () => (
    <>
      <DocsMenu />
      <main id="content" class="mx-auto max-w-[700px] px-6 py-15">
        <h1>Page not found</h1>
        <Link to="/">Back to Fig docs</Link>
      </main>
    </>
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
      <body>
        <a
          class="fixed -top-25 left-2.5 z-5 bg-white p-2.5 focus:top-2.5"
          href="#content"
        >
          Skip to content
        </a>
        <Header />
        <Outlet />
        <StartScripts />
      </body>
    </html>
  );
}
