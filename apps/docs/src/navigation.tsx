import type { FigNode } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Link, useLocation } from "@bgub/fig-tanstack-router";
import { Search, SearchIcon, shortcuts } from "./search.tsx";
import { examples, libraries, pageByPath, PageLink } from "./pages.tsx";
import { showModal } from "./sidebar.tsx";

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
    <details
      class="nav-popover group relative first-of-type:border-l first-of-type:border-line first-of-type:pl-4 max-tablet:first-of-type:pl-1.5 max-[391px]:first-of-type:border-0 max-[391px]:first-of-type:pl-0"
      bind={dismissMenu}
    >
      <summary
        class="flex cursor-pointer list-none items-center gap-[7px] py-[5px] font-semibold data-[active=true]:text-plum max-tablet:gap-1 max-[461px]:gap-0.5"
        data-active={active}
      >
        {label}
        <svg
          aria-hidden="true"
          class="group-open:rotate-180 max-[391px]:hidden"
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
      <nav
        class="absolute top-[calc(100%+10px)] left-1 max-h-[calc(100dvh-90px)] w-[min(246px,84vw)] overflow-auto rounded-[13px] border border-line bg-paper p-2 shadow-[0_12px_38px_#35152c1c] max-tablet:left-1/2 max-tablet:-translate-x-1/2 max-tablet:group-first-of-type:-translate-x-[40%]"
        aria-label={label}
      >
        {children}
      </nav>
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
    </HeaderMenu>
  );
}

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

export function Header() {
  const path = useLocation({ select: (location) => location.pathname });
  const inExamples = path.startsWith("/examples/");
  const inComponents =
    path === "/components" || path.startsWith("/components/");
  const library = pageByPath.get(path)?.library ?? "Fig";
  return (
    <>
      <header
        class="sticky top-0 z-2 border-b border-line bg-paper"
        bind={shortcuts}
      >
        <div class="bar mx-auto text-[15px] max-tablet:text-[14px] max-[461px]:text-[13px] max-[341px]:text-[12px] flex h-[calc(var(--header-height)-1px)] max-w-[1360px] items-center gap-4.5 px-gutter font-semibold max-[901px]:gap-[13px] max-tablet:gap-2.5 max-tablet:px-3 max-[461px]:gap-[clamp(6px,2vw,9px)] max-[461px]:px-[9px] max-[391px]:justify-between max-[391px]:gap-1">
          <button
            class="hidden items-center px-[3px] py-2.5 max-desktop:flex"
            aria-label="Open navigation"
            mix={on("click", () => showModal("menu"))}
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
            class="brand [font-family:Georgia,serif] flex items-center gap-[7px] text-[34px] leading-[normal] font-bold tracking-[-2px] text-ink data-[active=true]:text-plum max-tablet:gap-1 max-tablet:text-[25px] max-[341px]:text-[21px]"
            data-active={!inComponents && !inExamples && library === "Fig"}
          >
            <img
              class="h-auto max-tablet:w-[26px] max-[461px]:hidden"
              src="/fig.png"
              width="38"
              height="38"
              alt=""
            />
            Fig
          </Link>
          <Libraries library={library} />
          <Examples path={path} />
          <Link
            to="/components"
            class="text-ink hover:text-plum data-[active=true]:text-plum"
            data-active={inComponents}
          >
            Components
          </Link>
          <button
            class="ml-auto flex w-[242px] items-center gap-[9px] rounded-[9px] border border-line bg-[#faf8f9] px-2.5 py-[7px] text-[14px] font-normal text-subtle hover:bg-tint max-[901px]:max-w-[190px] max-desktop:w-auto max-desktop:p-2.5 max-tablet:border-0 max-tablet:bg-transparent max-tablet:p-[5px] max-[391px]:m-0 max-[391px]:p-[3px]"
            aria-label="Search documentation"
            mix={on("click", () => showModal("search"))}
          >
            <SearchIcon />
            <span class="max-desktop:hidden">Search docs</span>
            <kbd class="ml-auto rounded-[5px] border border-[#ddd6da] bg-white px-1.5 font-[monospace] text-[13px]/5 max-desktop:hidden">
              /
            </kbd>
          </button>
          <a
            class="grid size-9 shrink-0 place-items-center rounded-lg text-ink hover:bg-tint hover:text-plum focus-visible:text-plum max-[701px]:hidden"
            href="https://github.com/bgub/fig"
            aria-label="GitHub"
            title="Fig on GitHub"
          >
            <span
              aria-hidden="true"
              class="size-5.5 bg-current mask-[url(/github.svg)] mask-contain mask-center mask-no-repeat"
            />
          </a>
        </div>
      </header>
      <Search />
    </>
  );
}
