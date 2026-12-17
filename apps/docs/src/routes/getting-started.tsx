import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { createFileRoute } from "@tanstack/solid-router";
import { gettingStarted } from "../pages.tsx";
import {
  ArticleBody,
  DocumentLinks,
  Layout,
  documentHead,
} from "../article.tsx";
import { useCopy } from "../useCopy.ts";
import start from "../generated/start.json";

export const Route = createFileRoute("/getting-started")({
  head: () =>
    documentHead(
      gettingStarted,
      "Build a TypeScript app with Fig TanStack Start, from a coding agent prompt to a working server-rendered route.",
    ),
  component: GettingStarted,
});

function AgentPrompt() {
  const { prompt } = start;
  const { status, mix } = useCopy(prompt, () => {
    const text = document.getElementById("prompt-text");
    if (text) window.getSelection()?.selectAllChildren(text);
  });
  return (
    <section
      class="rounded-[14px] border border-[#ead7e2] bg-[#fbf5f8] px-[25px] py-5.5 max-tablet:p-4"
      aria-labelledby="agent"
    >
      <div class="flex items-center justify-between gap-2">
        <h2
          class="text-[19px]/tight tracking-tight max-tablet:text-[16px]"
          id="agent"
        >
          Coding agent prompt
        </h2>
        <button
          class="flex items-center gap-[7px] rounded-lg bg-plum px-[13px] py-2 text-[14px] font-semibold whitespace-nowrap text-white hover:bg-[#612047] max-tablet:px-2.5 max-tablet:text-[13px]"
          type="button"
          mix={mix}
          aria-label="Copy prompt"
        >
          <svg
            class="max-tablet:hidden"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <rect x="8" y="8" width="13" height="13" rx="2" />
            <path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1" />
          </svg>
          {status === "copied" ? "Copied!" : "Copy prompt"}
        </button>
      </div>
      <p
        id="prompt-text"
        class="my-[15px] leading-[1.65] select-all max-tablet:text-[15px]"
      >
        {prompt}
      </p>
      <div class="flex flex-wrap items-center gap-4 text-[14px] text-plum max-tablet:gap-[9px] max-tablet:text-[13px]">
        <DocumentLinks page={gettingStarted} />
        <span class={status === "copied" ? "sr-only" : ""} role="status">
          {status === "copied" && "Copied!"}
          {status === "failed" && "Copy manually with Ctrl+C or ⌘C."}
        </span>
      </div>
    </section>
  );
}

function GettingStarted() {
  const [count, setCount] = useState(0);
  return (
    <Layout page={gettingStarted}>
      <div class="relative pt-1 pr-[22%] pb-[25px] max-tablet:pr-0 max-tablet:pb-6">
        <div class="eyebrow mb-[13px]">Fig documentation</div>
        <h1 class="mb-0 max-tablet:max-w-[77%] max-tablet:text-[clamp(30px,9vw,44px)]">
          Getting started
        </h1>
        <img
          class="absolute -top-3 right-[1%] h-full w-1/5 object-contain max-desktop:max-h-[165px] max-tablet:top-0 max-tablet:w-[23%]"
          alt=""
          src="/branch.svg"
          width="210"
          height="180"
        />
      </div>
      <AgentPrompt />
      <ArticleBody html={start.html} />
      <button
        class="rounded-lg bg-plum px-5.5 py-[9px] font-semibold text-white"
        mix={on("click", () => setCount((n) => n + 1))}
      >
        Count: {count}
      </button>
    </Layout>
  );
}
