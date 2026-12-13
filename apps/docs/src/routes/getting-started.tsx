import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { createFileRoute } from "@tanstack/solid-router";
import {
  ArticleBody,
  DocumentLinks,
  Layout,
  gettingStarted,
  markdownHead,
} from "../navigation.tsx";
import start from "../generated/start.json";

export const Route = createFileRoute("/getting-started")({
  head: () => ({
    links: markdownHead(gettingStarted),
    meta: [
      { title: "Getting started · Fig Docs" },
      {
        name: "description",
        content:
          "Build a TypeScript app with Fig TanStack Start, from a coding agent prompt to a working server-rendered route.",
      },
    ],
  }),
  component: GettingStarted,
});

function AgentPrompt() {
  const { prompt } = start;
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus("Copied!");
    } catch {
      const selection = window.getSelection();
      const text = document.getElementById("prompt-text");
      if (text && selection) selection.selectAllChildren(text);
      setStatus("Copy manually with Ctrl+C or ⌘C.");
    }
  }
  return (
    <section class="prompt" aria-labelledby="agent">
      <div>
        <h2 id="agent">Coding agent prompt</h2>
        <button
          type="button"
          mix={[on("click", copy), on("blur", () => setStatus(""))]}
          aria-label="Copy prompt"
        >
          <svg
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
          {status === "Copied!" ? status : "Copy prompt"}
        </button>
      </div>
      <p id="prompt-text">{prompt}</p>
      <div class="prompt-links">
        <DocumentLinks page={gettingStarted} />
        <span class={status === "Copied!" ? "sr-only" : ""} role="status">
          {status}
        </span>
      </div>
    </section>
  );
}

function GettingStarted() {
  const [count, setCount] = useState(0);
  return (
    <Layout page={gettingStarted}>
      <div class="hero">
        <div class="eyebrow">Fig documentation</div>
        <h1>Getting started</h1>
        <img alt="" src="/branch.svg" width="210" height="180" />
      </div>
      <AgentPrompt />
      <ArticleBody html={start.html} />
      <button class="counter" mix={on("click", () => setCount((n) => n + 1))}>
        Count: {count}
      </button>
    </Layout>
  );
}
