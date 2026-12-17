import { on } from "@bgub/fig-dom";
import { useReactive } from "@bgub/fig";
import { Link } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { Modal } from "../navigation.tsx";
import {
  findExample,
  sections,
} from "../../../demo-view-transitions/src/toolkit/catalog.ts";
import { Glyph } from "../../../demo-view-transitions/src/toolkit/Icon.tsx";
import { usePlayground } from "../../../demo-view-transitions/src/toolkit/Playground.tsx";
import "../transitions.css";

const path = "/examples/view-transitions";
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
      const selected = document.querySelector<HTMLElement>(
        ".docs-sidebar [aria-current]",
      );
      selected?.scrollIntoView({ block: "nearest" });
      signal.addEventListener("abort", () =>
        document.activeViewTransition?.skipTransition(),
      );
    },
    [example.id],
  );

  const navigation = (
    <nav class="transition-nav" aria-label="View transition examples">
      <h2 class="library-name">View Transitions</h2>
      {Object.entries(sections).map(([group, items]) => (
        <section key={group}>
          <h2>{group}</h2>
          {items.map((item) => (
            <Link
              key={item.id}
              to={path}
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
    <div class="examples-layout">
      <aside class="docs-sidebar">{navigation}</aside>
      <Modal id="transition-menu" label="Choose an example">
        {navigation}
      </Modal>
      <main id="content" tabindex={-1}>
        <div class="example-title">
          <h1>{example.title}</h1>
          <Link
            to="/$section/$slug"
            params={{ section: "concepts", slug: "view-transitions" }}
          >
            <Glyph name="docs" />
            API reference
          </Link>
        </div>
        <p class="example-intro">{example.description}</p>
        {playground.panel}
      </main>
      {playground.inspector}
    </div>
  );
}
