import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Link, Outlet } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { Sidebar, sidebarPage } from "../sidebar.tsx";
import { categories, matchesComponent } from "../components/catalog.ts";
import { SearchIcon } from "../../../demo-shadcn/src/components/icons.tsx";
import "../generated/previews.css";
import "../components/components.css";

export const Route = createFileRoute("/components")({ component: Components });

function CatalogNav() {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const groups = term
    ? categories
        .map(({ group, items }) => ({
          group,
          items: items.filter((item) => matchesComponent(item, term)),
        }))
        .filter(({ items }) => items.length)
    : categories;
  return (
    <nav class="cn-nav flex h-full flex-col" aria-label="Component catalog">
      <label class="mb-[15px] flex flex-none items-center gap-[9px] rounded-lg border border-line bg-paper px-[9px] py-1.5 text-[14px] text-subtle focus-within:border-plum">
        <SearchIcon class="size-[17px] flex-none" />
        <input
          class="w-full min-w-0 border-0 bg-transparent p-0 text-ink outline-none"
          type="search"
          aria-label="Filter components"
          placeholder="Filter components"
          value={query}
          mix={on("input", (event) => {
            if (event.target instanceof HTMLInputElement)
              setQuery(event.target.value);
          })}
        />
      </label>
      <div class="cn-list overflow-y-auto pb-6 [&_a]:py-1.5 max-desktop:[&_a]:py-2.5">
        {!term && (
          <>
            <Link to="/components" activeOptions={{ exact: true }}>
              Overview
            </Link>
            <Link to="/components/installation">Installation</Link>
          </>
        )}
        {!groups.length && <p role="status">No matching components.</p>}
        {groups.map(({ group, items }) => (
          <section key={group}>
            <h2>{group}</h2>
            {items.map((item) => (
              <Link
                key={item.name}
                to="/components/$name"
                params={{ name: item.name }}
              >
                {item.title}
              </Link>
            ))}
          </section>
        ))}
      </div>
    </nav>
  );
}

function Components() {
  return (
    <div class={sidebarPage + " cn-layout max-tablet:px-4.5"}>
      <Sidebar label="Choose a component" revealActive>
        <CatalogNav />
      </Sidebar>
      <main
        class="min-w-0 pt-10 pb-22.5 max-desktop:pt-7"
        id="content"
        tabindex={-1}
      >
        <Outlet />
      </main>
    </div>
  );
}
