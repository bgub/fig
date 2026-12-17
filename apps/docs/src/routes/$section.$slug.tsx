import { dataResource, readData } from "@bgub/fig";
import { Link, ensureRouteData, notFound } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import pages from "../generated/pages.json";
import {
  ArticleBody,
  DocumentLinks,
  Layout,
  documentHead,
} from "../navigation.tsx";

function lookup(params: { section: string; slug: string }) {
  const page = pages.find(
    (p) => p.section === params.section && p.slug === params.slug,
  );
  if (!page) throw notFound();
  return page;
}
const content = dataResource<[string], string>({
  key: (file) => ["article", file],
  load: async (file) =>
    (await import(`../generated/articles/${file}.json`)).default,
});
export const Route = createFileRoute("/$section/$slug")({
  loader: ({ context, params }) =>
    ensureRouteData(context, content, lookup(params).file),
  head: ({ params }) => ({
    links: documentHead(lookup(params)),
    meta: [{ title: lookup(params).title + " · Fig Docs" }],
  }),
  component: Article,
});
function Article() {
  const page = lookup(Route.useParams());
  const html = readData(content, page.file);
  return (
    <Layout page={page}>
      <div class="article-top">
        <div class="eyebrow">
          {page.section === "libraries"
            ? "Library guide"
            : page.library + " · " + page.section}
        </div>
        <DocumentLinks page={page} />
      </div>
      <h1>{page.title}</h1>
      {page.path === "/concepts/view-transitions" && (
        <p class="example-link">
          <Link to="/examples/view-transitions">
            Try the interactive examples →
          </Link>
        </p>
      )}
      {(page.path === "/concepts/payload" ||
        page.path === "/guides/payload") && (
        <p class="example-link">
          <Link to="/examples/streaming">Try the streaming demo →</Link>
        </p>
      )}
      <ArticleBody html={html} />
    </Layout>
  );
}
