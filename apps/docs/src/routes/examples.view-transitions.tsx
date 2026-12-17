import { on } from "@bgub/fig-dom";
import { useReactive } from "@bgub/fig";
import { Link } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { Sidebar, sidebarPage } from "../sidebar.tsx";
import {
  findExample,
  sections,
} from "../../../demo-view-transitions/src/toolkit/catalog.ts";
import { Glyph } from "../../../demo-view-transitions/src/toolkit/Icon.tsx";
import { usePlayground } from "../../../demo-view-transitions/src/toolkit/Playground.tsx";
import "../transitions.css";

export const Route = createFileRoute("/examples/view-transitions")({
  validateSearch: (search): { demo?: string } =>
    typeof search.demo === "string" ? { demo: search.demo } : {},
  head: ({ match }) => ({
    meta: [
      {
        title:
          findExample(match.search.demo).title + " · View Transitions · Fig",
      },
      {
        name: "description",
        content:
          "Explore Fig view transitions. Slow down, reverse and inspect each animation, then copy its source.",
      },
    ],
  }),
  component: Transitions,
});

function Transitions() {
  const example = findExample(Route.useSearch().demo);
  const playground = usePlayground(example);
  useReactive(
    (signal) => {
      signal.addEventListener("abort", () =>
        document.activeViewTransition?.skipTransition(),
      );
    },
    [example.id],
  );

  const navigation = (
    <nav
      class="transition-nav [&_svg]:size-[17px] [&_svg]:flex-none"
      aria-label="View transition examples"
    >
      <h2 class="library-name">View Transitions</h2>
      {Object.entries(sections).map(([group, items]) => (
        <section key={group}>
          <h2>{group}</h2>
          {items.map((item) => (
            <Link
              class="flex items-center gap-2.5 py-2 max-desktop:min-h-11"
              key={item.id}
              to="/examples/view-transitions"
              search={item === findExample() ? {} : { demo: item.id }}
              activeOptions={{ exact: true }}
              mix={on("click", playground.preview)}
            >
              <Glyph name={item.id} />
              {item.title}
            </Link>
          ))}
        </section>
      ))}
    </nav>
  );
  return (
    <div
      class={
        sidebarPage +
        " examples-layout max-tablet:px-[19px] min-h-[calc(100dvh-var(--header-height))]"
      }
    >
      <Sidebar label="Choose an example" revealActive>
        {navigation}
      </Sidebar>
      <main class="min-w-0 py-10 max-desktop:pt-7" id="content" tabindex={-1}>
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <h1>{example.title}</h1>
          <Link
            class="flex items-center gap-[7px] text-[14px] font-[550] no-underline hover:underline max-tablet:text-[13px] [&_svg]:size-[17px]"
            to="/$section/$slug"
            params={{ section: "concepts", slug: "view-transitions" }}
          >
            <Glyph name="docs" />
            API reference
          </Link>
        </div>
        <p class="mt-[9px] text-[17px]/[1.55] text-subtle max-tablet:text-[16px]">
          {example.description}
        </p>
        {playground.panel}
      </main>
      {playground.inspector}
    </div>
  );
}
