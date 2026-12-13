import { useReactive } from "@bgub/fig";
import { useRouter } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import {
  ArticleBody,
  DocumentLinks,
  Layout,
  gettingStarted,
  markdownHead,
  overview,
} from "../navigation.tsx";
import html from "../generated/articles/overview.json";

export const Route = createFileRoute("/")({
  head: () => ({
    links: markdownHead(overview),
    meta: [
      { title: "What is Fig? · Fig Docs" },
      {
        name: "description",
        content: overview.description,
      },
    ],
  }),
  component: Overview,
});

function Overview() {
  const router = useRouter();
  // URL fragments aren't sent to the server. Forward old walkthrough bookmarks after hydration.
  useReactive(() => {
    const hash = window.location.hash.slice(1);
    if (hash && gettingStarted.headings.some((h) => h.id === hash)) {
      void router.navigate({ to: "/getting-started", hash, replace: true });
    }
  }, [router]);
  return (
    <Layout page={overview}>
      <div class="article-top">
        <div class="eyebrow">Fig documentation</div>
        <DocumentLinks page={overview} />
      </div>
      <div class="overview">
        <img alt="" src="/branch.svg" width="210" height="180" />
        <h1>{overview.title}</h1>
        <ArticleBody html={html} />
      </div>
    </Layout>
  );
}
