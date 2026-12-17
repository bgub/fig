import type { FigNode } from "@bgub/fig";
import { Link } from "@bgub/fig-tanstack-router";
import pages from "./generated/pages.json";

export const examples = [
  { path: "/examples/view-transitions", title: "View Transitions" },
  { path: "/examples/streaming", title: "Streaming" },
] as const;

export type Page = (typeof pages)[number];
export { pages };
export const libraries = pages.filter((page) => page.section === "libraries");
export const pageByPath = new Map(pages.map((page) => [page.path, page]));
export const overview = pageByPath.get("/")!;
export const gettingStarted = pageByPath.get("/getting-started")!;

export function libraryPages(library: string) {
  return pages.filter((page) => page.library === library);
}

export function PageLink({
  page,
  children,
  hash,
}: {
  page: Page;
  children?: FigNode;
  hash?: string;
}) {
  if (!page.section)
    return (
      <Link
        to={page === overview ? "/" : "/getting-started"}
        hash={hash}
        activeOptions={{ exact: true, includeHash: !!hash }}
      >
        {children ?? page.title}
      </Link>
    );
  return (
    <Link
      to="/$section/$slug"
      params={{ section: page.section, slug: page.slug }}
      hash={hash}
      activeOptions={{ includeHash: !!hash }}
    >
      {children ?? page.title}
    </Link>
  );
}
export function sectionLabel(page: Page) {
  if (page.section === "libraries") return "Library guide";
  return page.section ? page.library + " · " + page.section : "Fig";
}
