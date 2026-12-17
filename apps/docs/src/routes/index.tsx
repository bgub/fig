import { useReactive } from "@bgub/fig";
import { useRouter } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { overview, gettingStarted } from "../pages.tsx";
import { ArticleBody, Layout, documentHead } from "../article.tsx";
import html from "../generated/articles/overview.json";

export const Route = createFileRoute("/")({
  head: () => documentHead(overview),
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
      <div class="overview">
        <img
          class="float-right mb-3 ml-6 h-auto w-[28%] max-tablet:-mt-1 max-tablet:mb-2 max-tablet:ml-2.5 max-tablet:w-[23%]"
          alt=""
          src="/branch.svg"
          width="210"
          height="180"
        />
        <h1 class="max-tablet:text-[clamp(32px,9vw,42px)]">{overview.title}</h1>
        <ArticleBody html={html} />
      </div>
    </Layout>
  );
}
