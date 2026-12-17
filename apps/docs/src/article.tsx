import type { FigNode } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useRouter } from "@bgub/fig-tanstack-router";
import { Modal, Sidebar } from "./sidebar.tsx";
import {
  type Page,
  overview,
  gettingStarted,
  libraryPages,
  PageLink,
  sectionLabel,
} from "./pages.tsx";

// Streaming and missing pages have no desktop sidebar.
export function DocsMenu() {
  return (
    <Modal id="menu" label="Documentation menu">
      <Navigation local={libraryPages("Fig")} />
    </Modal>
  );
}

function Navigation({ local }: { local: Page[] }) {
  const guide = local.find((p) => p.section === "libraries");
  const library = guide?.library ?? "Fig";
  return (
    <nav aria-label={library + " documentation"}>
      {guide ? (
        <>
          <h2 class="library-name">{library}</h2>
          <PageLink page={guide}>Overview</PageLink>
          <div class="mt-1.5 ml-[11px] hidden border-l border-line pl-[5px] max-wide:block [&_a]:text-[13px]">
            {guide.headings
              .filter((h) => h.level === "h2" && h.text !== "License")
              .map((h) => (
                <PageLink key={h.id} page={guide} hash={h.id}>
                  {h.text}
                </PageLink>
              ))}
          </div>
          {local.length > 1 && <h2>Reference</h2>}
          {local
            .filter((p) => p !== guide)
            .map((page) => (
              <PageLink key={page.file} page={page} />
            ))}
        </>
      ) : (
        <>
          <PageLink page={overview}>Overview</PageLink>
          <PageLink page={gettingStarted} />
          {["guides", "concepts"].map((section) => (
            <section key={section}>
              <h2>{section}</h2>
              {local
                .filter((p) => p.section === section)
                .map((page) => (
                  <PageLink key={page.file} page={page} />
                ))}
            </section>
          ))}
        </>
      )}
    </nav>
  );
}

export function ArticleBody({ html }: { html: string }) {
  const router = useRouter();
  return (
    <article
      unsafeHTML={html}
      mix={on("click", (event) => {
        if (
          event.button ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          !(event.target instanceof Element)
        )
          return;
        const link = event.target.closest("a");
        if (!link?.getAttribute("href")?.startsWith("/")) return;
        event.preventDefault();
        void router.navigate({
          href: link.href.slice(location.origin.length),
        });
      })}
    />
  );
}

export function documentHead(page: Page, description = page.description) {
  return {
    links: [
      { rel: "canonical", href: page.canonical },
      {
        rel: "alternate",
        type: "text/markdown",
        href: page.markdownPath,
        title: "Markdown",
      },
    ],
    meta: [
      { title: page.title + " · Fig Docs" },
      ...(description ? [{ name: "description", content: description }] : []),
    ],
  };
}

export function DocumentLinks({ page }: { page: Page }) {
  return (
    <div class="flex flex-wrap items-center gap-4 text-[14px] max-tablet:gap-[9px] max-tablet:text-[13px]">
      <a href={page.markdownPath} type="text/markdown">
        View Markdown
      </a>
      <a href="/llms.txt">llms.txt</a>
    </div>
  );
}

export function Layout({ page, children }: { page: Page; children: FigNode }) {
  const headings = page.headings.filter(
    (h) => h.level === "h2" || page.slug === "faq",
  );
  const library = page.library;
  const local = libraryPages(library);
  const index = local.indexOf(page);
  const next = local[index + 1];
  return (
    <div class="layout mx-auto grid max-w-[1360px] grid-cols-[216px_minmax(0,1fr)_180px] gap-column px-gutter max-wide:grid-cols-[205px_minmax(0,1fr)] max-desktop:block max-desktop:max-w-[740px] max-tablet:px-[19px]">
      <Sidebar label="Documentation menu" key={library}>
        <Navigation local={local} />
      </Sidebar>
      <main
        class="min-w-0 pt-11.5 pb-22.5 wrap-anywhere max-desktop:pt-8"
        id="content"
        tabindex={-1}
        key={page.file}
      >
        {page !== gettingStarted && (
          <div class="mb-[13px] flex flex-wrap items-center justify-between gap-2">
            <div class="eyebrow">
              {page === overview ? "Fig documentation" : sectionLabel(page)}
            </div>
            <DocumentLinks page={page} />
          </div>
        )}
        {children}
        <footer class="mt-12 flex justify-between gap-6 border-t border-line pt-6 font-semibold max-tablet:text-[14px] [&_a]:no-underline">
          {index > 0 && (
            <PageLink page={local[index - 1]}>
              ← {local[index - 1].title}
            </PageLink>
          )}
          {next && (
            <span class="ml-auto text-right">
              <PageLink page={next}>{next.title} →</PageLink>
            </span>
          )}
        </footer>
      </main>
      <nav
        class="toc sticky top-(--header-height) h-[calc(100dvh-var(--header-height))] overflow-y-auto py-10.5 max-wide:hidden"
        aria-label="On this page"
      >
        <h2 class="mx-0 mt-[5px] mb-4">On this page</h2>
        {headings.map((h) => (
          <a
            class="rounded-none border-l border-line py-1.5 pr-0 pl-[15px] text-[13px] hover:border-current hover:bg-transparent hover:text-plum"
            key={h.id}
            href={"#" + h.id}
          >
            {h.text}
          </a>
        ))}
      </nav>
    </div>
  );
}
