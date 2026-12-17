import "./playground.css";
import { useMemo, ErrorBoundary, lazy, Suspense, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useInspector } from "../Inspector.tsx";
import { Glyph } from "./Icon.tsx";
import { useMotionMode } from "../useMotionMode.ts";
import type { Example } from "./catalog.ts";

const Code = lazy(() => import("./Code.tsx").then((module) => module.Code));

// Both hosts own navigation. The playground keeps the example mounted
// when showing its source so returning to Preview preserves the interaction.
export function usePlayground(example: Example) {
  const [code, showCode] = useState(false);
  const [slow, setSlow] = useState(false);
  const mode = useMotionMode();
  const enabled = mode === "native";
  const inspector = useInspector(enabled && !code);
  const { Component } = example;

  function reset() {
    inspector.release();
    document.activeViewTransition?.skipTransition();
  }

  function preview() {
    reset();
    showCode(false);
  }
  // Keep router updates from replaying the demo’s view transitions.
  const { capture } = inspector;
  const demo = useMemo(
    () => (
      <Component
        slow={slow}
        hidden={code}
        onTransition={(_, signal, reverse) => capture({ signal, reverse })}
      />
    ),
    [Component, slow, code, capture],
  );
  const panel = (
    <>
      <div class="controls">
        <div class="modes" role="group" aria-label="Example view">
          <button
            aria-pressed={code ? "false" : "true"}
            mix={on("click", () => showCode(false))}
          >
            <Glyph name="eye" />
            Preview
          </button>
          <button
            aria-pressed={code ? "true" : "false"}
            mix={on("click", () => {
              reset();
              showCode(true);
            })}
          >
            <Glyph name="code" />
            Code
          </button>
        </div>
        {enabled && !code && (
          <div class="motion-tools">
            <button
              class="reverse"
              aria-label="Reverse animation"
              disabled={!inspector.reverse}
              title="Reverse the current animation"
              mix={on("click", () => inspector.reverse?.())}
            >
              <Glyph name="reverse" />
              <span>Reverse</span>
            </button>
            <button
              role="switch"
              aria-checked={slow ? "true" : "false"}
              mix={on("click", () => setSlow(!slow))}
            >
              <span class="switch" />
              Slow motion
            </button>
            {inspector.button}
          </div>
        )}
      </div>
      {!enabled && !code && (
        <p class="notice">
          {mode === "reduced-motion"
            ? "Reduced motion is on. Changes are instant."
            : "Your browser shows changes without animation."}
        </p>
      )}
      <div class="playground" hidden={code} key={example.id}>
        {demo}
      </div>
      {code && (
        <ErrorBoundary
          fallback={
            <p role="alert">
              Couldn’t load the example source. Reload the page to try again.
            </p>
          }
        >
          <Suspense fallback={<p role="status">Loading source…</p>}>
            <Code key={example.file} file={example.file} />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
  return { panel, inspector: inspector.panel, preview, reset };
}
