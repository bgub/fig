import { type FigNode, useState } from "@bgub/fig";
import { flushSync, on } from "@bgub/fig-dom";
import { Link } from "@bgub/fig-tanstack-router";
import { examples, overview, pages, PageLink, sectionLabel } from "./pages.tsx";
import { components, matchesComponent } from "./components/catalog.ts";
import { Modal, showModal } from "./sidebar.tsx";

export function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    >
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 6 6" />
    </svg>
  );
}

export function shortcuts(el: HTMLElement, signal: AbortSignal): undefined {
  el.ownerDocument.addEventListener(
    "keydown",
    (e) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(
          e.target instanceof Element &&
          e.target.closest("input, textarea, [contenteditable]")
        ) &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        showModal("search");
      }
    },
    { signal },
  );
}

// Keep headings next to their page and normalize the text once per module.
const articles = pages.flatMap((page) => [
  {
    page,
    hash: "",
    title: page.title,
    label: sectionLabel(page),
    keywords: page.title.toLowerCase() + (page === overview ? " overview" : ""),
  },
  ...page.headings.map(({ id, text }) => ({
    page,
    hash: id,
    title: text,
    label: page.title,
    keywords: text.toLowerCase(),
  })),
]);

function searchResults(term: string) {
  const results: FigNode[] = [];
  if (term) {
    for (const { path, title } of examples) {
      if ((title.toLowerCase() + " examples").includes(term))
        results.unshift(
          <Link key={path} to={path}>
            {title} <small>Interactive examples</small>
          </Link>,
        );
    }
    if (term.length >= 2) {
      for (const item of components) {
        if (!matchesComponent(item, term)) continue;
        const { name, title } = item;
        results.push(
          <Link key={name} to="/components/$name" params={{ name }}>
            {title} <small>Components</small>
          </Link>,
        );
      }
    }
    if ("components fig-cn shadcn/ui".includes(term))
      results.push(
        <Link key="catalog" to="/components">
          Components <small>fig-cn</small>
        </Link>,
      );
  }
  for (const { page, hash, title, label, keywords } of articles) {
    if (hash && term.length < 2) continue;
    if (!keywords.includes(term)) continue;
    results.push(
      <PageLink
        key={page.path + "#" + hash}
        page={page}
        hash={hash || undefined}
      >
        {title} <small>{label}</small>
      </PageLink>,
    );
  }
  return results;
}

export function Search() {
  const [query, setQuery] = useState("");
  const results = searchResults(query.trim().toLowerCase());
  return (
    <Modal label="Search documentation" id="search">
      <div class="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3 text-subtle focus-within:border-[#d2a6c0] focus-within:text-plum">
        <SearchIcon />
        <input
          class="min-w-0 flex-1 border-0 bg-transparent p-0 text-[16px] text-ink outline-none placeholder:text-[#847b83] [&::-webkit-search-cancel-button]:grayscale"
          aria-label="Search pages and headings"
          type="search"
          placeholder="Search pages and headings…"
          mix={[
            on("input", (e) => {
              const input = e.currentTarget;
              // Enter activates the first rendered link, even on a fast paste + Enter.
              if (input instanceof HTMLInputElement) {
                flushSync(() => setQuery(input.value));
                document.querySelector("#search nav")?.scrollTo(0, 0);
              }
            }),
            on("keydown", (e) => {
              if (e.key !== "Enter" || e.isComposing) return;
              // Closing the dialog restores focus to the opener. Don't activate it again.
              e.preventDefault();
              document
                .querySelector<HTMLAnchorElement>("#search nav a")
                ?.click();
            }),
          ]}
        />
        <button
          aria-label="Close"
          class="rounded-md border border-line bg-[#faf8f9] px-2 py-1 text-[12px] leading-4 font-medium text-subtle hover:bg-tint hover:text-plum max-tablet:py-1.5"
        >
          <span class="max-tablet:hidden">Esc</span>
          <span class="hidden max-tablet:block">Close</span>
        </button>
      </div>
      <nav
        class="mx-1.5 my-2 max-h-[min(56dvh,440px)] overflow-y-auto overscroll-contain px-1 [scrollbar-color:#d9cfd6_transparent] [scrollbar-width:thin] min-tablet:[&_a]:flex [&_a]:items-baseline [&_a]:justify-between [&_a]:gap-4 [&_a]:px-3 [&_a]:py-2.5 [&_a]:wrap-anywhere [&_a]:outline-offset-[-2px] max-tablet:[&_small]:block min-tablet:[&_small]:max-w-[44%] [&_small]:shrink-0 [&_small]:truncate [&_small]:text-[12px] [&_small]:font-normal [&_small]:text-subtle"
        aria-label="Search results"
      >
        {results}
        {!results.length && (
          <p
            role="status"
            class="px-3 py-6 text-center text-[14px] text-subtle"
          >
            No matching pages or headings.
          </p>
        )}
      </nav>
    </Modal>
  );
}
