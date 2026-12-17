import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Link, useLocation, useRouter } from "@bgub/fig-tanstack-router";
import pages from "./generated/pages.json";

type Page = (typeof pages)[number];
export const overview = pages.find((p) => p.path === "/")!;
export const gettingStarted = pages.find((p) => p.path === "/getting-started")!;

function PageLink({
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
const libraries = pages.filter((p) => p.section === "libraries");

function Navigation({ library }: { library: string }) {
  const local = pages.filter((p) => p.library === library);
  const guide = local.find((p) => p.section === "libraries");
  return (
    <nav aria-label={library + " documentation"}>
      {guide ? (
        <>
          <h2 class="library-name">{library}</h2>
          <PageLink page={guide}>Overview</PageLink>
          <div class="chapters">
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

function dismissMenu(el: HTMLDetailsElement, signal: AbortSignal): undefined {
  function closeOutside(event: Event) {
    if (event.target instanceof Node && !el.contains(event.target))
      el.open = false;
  }
  document.addEventListener("pointerdown", closeOutside, { signal });
  document.addEventListener("focusin", closeOutside, { signal });
  el.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && el.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    },
    { signal },
  );
  el.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element && event.target.closest("a"))
        el.open = false;
    },
    { signal },
  );
}

function FigCnLink({ class: className }: { class?: string }) {
  return (
    <a class={className} href="https://fig-cn.bgub.dev">
      fig-cn <span aria-hidden="true">↗</span>
    </a>
  );
}

function HeaderMenu({
  label,
  active,
  children,
}: {
  label: string;
  active: boolean;
  children: FigNode;
}) {
  return (
    <details class="nav-popover" bind={dismissMenu}>
      <summary class={active ? "selected" : ""}>
        {label}
        <svg
          aria-hidden="true"
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
        >
          <path d="m3 6 5 5 5-5" />
        </svg>
      </summary>
      <nav aria-label={label}>{children}</nav>
    </details>
  );
}

function Libraries({ library }: { library: string }) {
  return (
    <HeaderMenu label="Libraries" active={library !== "Fig"}>
      {libraries.map((page) => (
        <div key={page.file} class={library === page.library ? "selected" : ""}>
          <PageLink page={page}>
            {page.title}
            {library === page.library && (
              <span aria-label="Current library">✓</span>
            )}
          </PageLink>
        </div>
      ))}
      <FigCnLink />
    </HeaderMenu>
  );
}

const examples = [
  { path: "/examples/view-transitions", title: "View Transitions" },
  { path: "/examples/streaming", title: "Streaming" },
] as const;

function Examples({ path }: { path: string }) {
  return (
    <HeaderMenu
      label="Examples"
      active={examples.some((example) => example.path === path)}
    >
      {examples.map((example) => (
        <div key={example.path} class={path === example.path ? "selected" : ""}>
          <Link to={example.path}>
            {example.title}
            {path === example.path && (
              <span aria-label="Current example">✓</span>
            )}
          </Link>
        </div>
      ))}
    </HeaderMenu>
  );
}

function show(id: string) {
  const dialog = document.getElementById(id) as HTMLDialogElement;
  dialog.showModal();
  dialog.querySelector("input")?.focus();
}
function shortcuts(el: HTMLElement, signal: AbortSignal): undefined {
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
        show("search");
      }
    },
    { signal },
  );
}
export function Modal({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: FigNode;
}) {
  return (
    <dialog
      class="docs-modal"
      closedby="any"
      id={id}
      aria-label={label}
      mix={on("click", (e) => {
        if (
          e.currentTarget instanceof HTMLDialogElement &&
          e.target instanceof Element &&
          e.target.closest("a, button")
        )
          e.currentTarget.close();
      })}
    >
      <button class="close" aria-label="Close">
        ×
      </button>
      {children}
    </dialog>
  );
}
function Search() {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const results = pages.flatMap((page) => {
    const matches = (page.title + (page === overview ? " overview" : ""))
      .toLowerCase()
      .includes(term)
      ? [
          <PageLink key={page.file} page={page}>
            {page.title}{" "}
            <small>
              {page.section === "libraries"
                ? "Library guide"
                : page.section
                  ? page.library + " · " + page.section
                  : "Fig"}
            </small>
          </PageLink>,
        ]
      : [];
    if (term.length < 2) return matches;
    for (const h of page.headings) {
      if (h.text.toLowerCase().includes(term))
        matches.push(
          <PageLink key={page.file + "#" + h.id} page={page} hash={h.id}>
            {h.text} <small>{page.title}</small>
          </PageLink>,
        );
    }
    return matches;
  });
  if (term) {
    for (const { path, title } of examples) {
      if ((title.toLowerCase() + " examples").includes(term)) {
        results.unshift(
          <Link key={path} to={path}>
            {title} <small>Interactive examples</small>
          </Link>,
        );
      }
    }
  }
  return (
    <Modal label="Search documentation" id="search">
      <input
        aria-label="Search pages and headings"
        type="search"
        placeholder="Search pages and headings…"
        mix={[
          on("input", (e) => {
            if (e.target instanceof HTMLInputElement) setQuery(e.target.value);
          }),
          on("keydown", (e) => {
            if (e.key === "Enter")
              document
                .querySelector<HTMLAnchorElement>("#search nav a")
                ?.click();
          }),
        ]}
      />
      <nav aria-label="Search results">
        {results}
        {!results.length && <p role="status">No matching pages or headings.</p>}
      </nav>
    </Modal>
  );
}

export function Header() {
  const path = useLocation({ select: (location) => location.pathname });
  const inExamples = path.startsWith("/examples/");
  const library = pages.find((p) => p.path === path)?.library ?? "Fig";
  return (
    <>
      <header bind={shortcuts}>
        <div class="bar">
          <button
            class="menu"
            aria-label="Open navigation"
            mix={on("click", () =>
              show(
                path === "/examples/view-transitions"
                  ? "transition-menu"
                  : "menu",
              ),
            )}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M2 5h20M2 12h20M2 19h20" />
            </svg>
          </button>
          <Link
            to="/"
            class={
              !inExamples && library === "Fig" ? "brand selected" : "brand"
            }
          >
            <img src="/fig.png" width="38" height="38" alt="" />
            Fig
          </Link>
          <Libraries library={library} />
          <Examples path={path} />
          <button
            class="find"
            aria-label="Search documentation"
            mix={on("click", () => show("search"))}
          >
            <svg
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
            <span>Search docs</span>
            <kbd>/</kbd>
          </button>
          <FigCnLink class="bar-link" />
          <a class="bar-link" href="https://github.com/bgub/fig">
            GitHub <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>
      <Modal id="menu" label="Documentation menu">
        <Navigation library={library} />
      </Modal>
      <Search />
    </>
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

export function documentHead(page: Page) {
  return [
    { rel: "canonical", href: page.canonical },
    {
      rel: "alternate",
      type: "text/markdown",
      href: page.markdownPath,
      title: "Markdown",
    },
  ];
}

export function DocumentLinks({ page }: { page: Page }) {
  return (
    <div class="document-links">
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
  const local = pages.filter((p) => p.library === library);
  const index = local.indexOf(page);
  const next = local[index + 1];
  return (
    <div class="layout">
      <aside class="docs-sidebar" key={library}>
        <Navigation library={library} />
      </aside>
      <main id="content" tabindex={-1} key={page.file}>
        {children}
        <footer>
          {index > 0 && (
            <PageLink page={local[index - 1]}>
              ← {local[index - 1].title}
            </PageLink>
          )}
          {next && (
            <span>
              <PageLink page={next}>{next.title} →</PageLink>
            </span>
          )}
        </footer>
      </main>
      <nav class="toc" aria-label="On this page">
        <h2>On this page</h2>
        {headings.map((h) => (
          <a key={h.id} href={"#" + h.id}>
            {h.text}
          </a>
        ))}
      </nav>
    </div>
  );
}
