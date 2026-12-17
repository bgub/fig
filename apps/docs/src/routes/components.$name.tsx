import { useState, useReactive, type FigNode } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Link, notFound } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { ComponentHeading } from "../components/ComponentHeading.tsx";
import {
  MoonIcon,
  SunIcon,
} from "../../../demo-shadcn/src/components/icons.tsx";
import {
  TooltipProvider,
  Toaster,
} from "../../../demo-shadcn/src/components/ui/index.ts";
import { ALL_DEMOS } from "../../../demo-shadcn/src/demos/index.ts";
import {
  components,
  componentByName,
  registryUrl,
} from "../components/catalog.ts";
import { CopyBlock } from "../components/CopyBlock.tsx";

export const Route = createFileRoute("/components/$name")({
  loader: ({ params }) => {
    if (!componentByName(params.name)) throw notFound();
  },
  head: ({ params }) => {
    const item = componentByName(params.name);
    return {
      meta: [{ title: (item?.title ?? "Not found") + " · Components · Fig" }],
    };
  },
  component: ComponentPage,
});

async function loadSource(name: string, signal: AbortSignal): Promise<string> {
  const response = await fetch("/r/" + name + ".json", { signal });
  if (!response.ok) throw new Error("Registry request failed");
  const source = (await response.json()).files?.[0]?.content;
  if (typeof source !== "string") throw new Error("Missing registry source");
  return source;
}

function Source({ name }: { name: string }) {
  const [source, setSource] = useState<string | null | undefined>(undefined);
  useReactive(
    (signal) => {
      void loadSource(name, signal)
        .catch(() => null)
        .then((text) => {
          if (!signal.aborted) setSource(text);
        });
    },
    [name],
  );
  if (source === undefined) return <p role="status">Loading source…</p>;
  if (!source)
    return (
      <p role="alert">
        Couldn’t load the source.{" "}
        <a href={registryUrl(name)}>Open registry item</a>
      </p>
    );
  return <CopyBlock text={source} label="component source" />;
}

const tab =
  "border-b-2 border-transparent px-0 py-2.5 aria-pressed:border-current aria-pressed:text-plum";

function ComponentPage(): FigNode {
  const { name } = Route.useParams();
  const item = componentByName(name);
  const demo = ALL_DEMOS.find((entry) => entry.id === item?.demo);
  if (!item || !demo) throw notFound();
  const [dark, setDark] = useState(false);
  const [code, setCode] = useState(false);
  const related = components.filter(
    (c) => c.demo === item.demo && c.name !== name,
  );
  return (
    <>
      <div class="mb-2.5 text-[14px] text-subtle">
        <Link class="mr-[5px]" to="/components">
          Components
        </Link>{" "}
        / {item.group}
      </div>
      <ComponentHeading title={item.title}>{demo.description}</ComponentHeading>
      <div class="mb-4.5 flex items-center gap-6 border-b border-line text-[15px] font-[550] text-subtle">
        <button
          class={tab}
          aria-pressed={!code}
          mix={on("click", () => setCode(false))}
        >
          Preview
        </button>
        <button
          class={tab}
          aria-pressed={code}
          mix={on("click", () => setCode(true))}
        >
          Source
        </button>
        {!code && (
          <button
            aria-label={dark ? "Use light preview" : "Use dark preview"}
            class="ml-auto flex border-b-2 border-transparent p-2.5 [&_svg]:size-[17px]"
            title="Toggle preview theme"
            mix={on("click", () => setDark(!dark))}
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>
        )}
      </div>
      <div
        class="rounded-[14px] border border-line"
        hidden={code}
        key={demo.id}
      >
        <div
          class={
            "cn-preview cn-live grid min-h-[280px] grid-cols-1 content-center rounded-[inherit] p-[clamp(18px,4vw,62px)] " +
            (dark ? "dark" : "")
          }
        >
          <TooltipProvider delayDuration={200}>
            {demo.render()}
            {item.demo === "toast" && <Toaster />}
          </TooltipProvider>
        </div>
      </div>
      {code && <Source key={"source-" + name} name={name} />}
      <div class="mt-7 mb-3.5 flex items-center justify-between gap-[9px]">
        <h2 class="text-[22px] tracking-[-0.03em]">Installation</h2>
        <Link class="text-[14px] font-[550]" to="/components/installation">
          Set up fig-cn →
        </Link>
      </div>
      <CopyBlock
        wrap
        key={"install-" + name}
        label="install command"
        text={"npx shadcn@latest add " + registryUrl(name)}
      />
      {related.length > 0 && (
        <div class="flex flex-wrap gap-3 text-[14px] text-subtle">
          Also in this preview{" "}
          {related.map((c) => (
            <Link key={c.name} to="/components/$name" params={{ name: c.name }}>
              {c.title}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
