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

function Streaming() {
  const [json, setJson] = useState(false);
  return (
    <main id="content" tabindex={-1} class="stream-page">
      <div class="stream-intro">
        <div class="stream-heading">
          <h1>Streaming</h1>
          <Link
            to="/$section/$slug"
            params={{ section: "guides", slug: "payload" }}
          >
            Payload guide →
          </Link>
        </div>
        <p>
          Replay the stream to see each JSON update. Like a post, then refresh
          it. Your like stays even as the server sends new data.
        </p>
      </div>
      <div class="stream-tabs" role="group" aria-label="Streaming view">
        <button aria-pressed={!json} mix={on("click", () => setJson(false))}>
          Dashboard
        </button>
        <button aria-pressed={json} mix={on("click", () => setJson(true))}>
          Payload JSON
        </button>
      </div>
      <div
        class="stream-demo fig-demo-devtools-layout"
        data-view={json ? "json" : "dashboard"}
        bind={mount}
      />
      <p class="stream-caption">
        The server adds short delays so you can see each part arrive.
      </p>
    </main>
  );
}
