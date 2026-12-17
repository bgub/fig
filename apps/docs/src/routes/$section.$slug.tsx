import { dataResource, readData } from "@bgub/fig";
import { Link, ensureRouteData, notFound } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { pageByPath } from "../pages.tsx";
import { ArticleBody, Layout, documentHead } from "../article.tsx";

function lookup(params: { section: string; slug: string }) {
  const page = pageByPath.get(`/${params.section}/${params.slug}`);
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
  head: ({ params }) => documentHead(lookup(params)),
  component: Article,
});
function Article() {
  const page = lookup(Route.useParams());
  const html = readData(content, page.file);
  return (
    <Layout page={page}>
      <h1>{page.title}</h1>
      {page.path === "/concepts/view-transitions" && (
        <p class="mb-5 font-semibold">
          <Link to="/examples/view-transitions">
            Try the interactive examples →
          </Link>
        </p>
      )}
      {(page.path === "/concepts/payload" ||
        page.path === "/guides/payload") && (
        <p class="mb-5 font-semibold">
          <Link to="/examples/streaming">Try the streaming demo →</Link>
        </p>
      )}
      <ArticleBody html={html} />
    </Layout>
  );
}
