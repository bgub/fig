import { on } from "@bgub/fig-dom";
import { showModal } from "../sidebar.tsx";
import { Link } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { ComponentHeading } from "../components/ComponentHeading.tsx";
import {
  ChevronRightIcon,
  SearchIcon,
} from "../../../demo-shadcn/src/components/icons.tsx";
import { categories, components } from "../components/catalog.ts";
import { samples } from "../components/samples.tsx";

export const Route = createFileRoute("/components/")({
  head: () => ({
    meta: [
      { title: "Components · Fig" },
      {
        name: "description",
        content:
          "Browse fig-cn, the shadcn-compatible component registry for Fig. Explore live previews, copy source and install components in your app.",
      },
    ],
  }),
  component: Overview,
});

function Overview() {
  return (
    <>
      <ComponentHeading
        title="Components"
        action={
          <Link
            class="flex items-center gap-[9px] text-[14px] font-semibold max-tablet:text-[13px]"
            to="/components/installation"
          >
            Installation{" "}
            <span class="text-[19px]" aria-hidden="true">
              →
            </span>
          </Link>
        }
      >
        Explore {components.length} shadcn-compatible components for Fig.
        Install the ones you need from{" "}
        <strong class="font-semibold text-ink">fig-cn</strong> and edit the
        source in your project.
      </ComponentHeading>
      <button
        type="button"
        class="mb-[15px] hidden w-full items-center gap-[9px] rounded-lg border border-line bg-paper px-3 py-2.5 text-[14px] max-desktop:flex"
        aria-haspopup="dialog"
        mix={on("click", () => showModal("menu"))}
      >
        <SearchIcon class="size-[17px] flex-none" /> Browse all{" "}
        {components.length} components
      </button>
      {categories.map(({ group, items }) => (
        <section class="cn-category [&+.cn-category]:mt-10.5" key={group}>
          <h2 class="mb-3.5 text-[21px] font-semibold tracking-tight">
            {group}
          </h2>
          <div class="grid grid-cols-3 gap-4.5 max-[1111px]:grid-cols-2 max-tablet:grid-cols-1 max-tablet:gap-3.5">
            {items.map(({ name, title }) => {
              const Sample = samples[name];
              return (
                <div
                  class="cn-tile relative overflow-hidden rounded-[14px] border border-line transition-colors focus-within:outline-2 focus-within:outline-plum hover:border-[#bc94ac]"
                  key={name}
                >
                  <div
                    class="cn-preview cn-sample flex h-[154px] items-center justify-center gap-[9px] p-4 text-[14px] max-tablet:h-[142px]"
                    inert
                    aria-hidden="true"
                  >
                    <Sample />
                  </div>
                  <Link
                    class="flex items-center justify-between gap-[9px] border-t border-line px-4 py-3 text-[15px] font-semibold text-ink after:absolute after:inset-0 hover:text-plum hover:no-underline"
                    to="/components/$name"
                    params={{ name }}
                  >
                    {title}
                    <ChevronRightIcon class="size-[17px] flex-none text-[#958893]" />
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
