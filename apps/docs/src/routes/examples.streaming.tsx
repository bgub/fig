import { DocsMenu } from "../article.tsx";
import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Link } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { mountStreaming } from "../../../demo-payload/src/playground.tsx";
import "../../../demo-payload/src/styles.css";
import "../streaming.css";

export const Route = createFileRoute("/examples/streaming")({
  head: () => ({
    meta: [
      { title: "Streaming · Fig" },
      {
        name: "description",
        content:
          "Inspect the JSON that renders a Fig dashboard as it streams. Refresh each region independently and see which client state survives.",
      },
    ],
  }),
  component: Streaming,
});

function mount(container: HTMLElement, signal: AbortSignal): undefined {
  const dispose = mountStreaming(container);
  signal.addEventListener("abort", dispose, { once: true });
}

const tab =
  "min-h-10.5 border-b-2 border-transparent p-0 aria-pressed:border-current aria-pressed:font-semibold aria-pressed:text-plum";

function Streaming() {
  const [json, setJson] = useState(false);
  return (
    <>
      <DocsMenu />
      <main
        id="content"
        tabindex={-1}
        class="stream-page isolate mx-auto max-w-[1580px] px-[clamp(20px,4vw,60px)] pt-[30px] pb-10.5 wrap-anywhere max-[961px]:px-4.5 max-[961px]:py-6"
      >
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <h1 class="m-0 text-[clamp(36px,3.7vw,54px)]">Streaming</h1>
          <Link
            class="text-[14px] font-[550] no-underline hover:underline"
            to="/$section/$slug"
            params={{ section: "guides", slug: "payload" }}
          >
            Payload guide →
          </Link>
        </div>
        <p class="mt-[9px] mb-5.5 text-[17px]/[1.55] text-subtle max-[961px]:mb-3.5 max-[961px]:text-[16px]">
          Replay the stream to see each JSON update. Like a post, then refresh
          it. Your like stays even as the server sends new data.
        </p>
        <div
          class="stream-tabs sticky top-(--header-height) z-2 hidden gap-6 bg-paper pb-3 text-[14px] text-subtle max-[961px]:flex"
          role="group"
          aria-label="Streaming view"
        >
          <button
            class={tab}
            aria-pressed={!json}
            mix={on("click", () => setJson(false))}
          >
            Dashboard
          </button>
          <button
            class={tab}
            aria-pressed={json}
            mix={on("click", () => setJson(true))}
          >
            Payload JSON
          </button>
        </div>
        <div
          class="stream-demo fig-demo-devtools-layout"
          data-view={json ? "json" : "dashboard"}
          bind={mount}
        />
        <p class="mt-3 text-[14px] text-subtle">
          The server adds short delays so you can see each part arrive.
        </p>
      </main>
    </>
  );
}
