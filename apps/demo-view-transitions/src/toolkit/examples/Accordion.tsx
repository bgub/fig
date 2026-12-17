import { useId, ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./Accordion.css";

const questions = [
  [
    "What is a view transition?",
    "The browser captures the page before and after a change, then animates between the snapshots.",
  ],
  [
    "How does Fig match elements?",
    "Give the two ViewTransition boundaries the same name. Fig pairs the old and new elements even if they live in different components.",
  ],
  [
    "What if motion is disabled?",
    "This example checks your motion preference and updates the content immediately.",
  ],
];

export function Accordion(motion: Motion) {
  const id = useId();
  const { value: open, target, go, capture } = useMotion(0, motion);
  return (
    <section class="vt-example vt-faq vt-box">
      {questions.map(([question, answer], i) => (
        <div key={question}>
          <h3>
            <button
              type="button"
              aria-controls={id + i}
              aria-expanded={target === i ? "true" : "false"}
              mix={on("click", () => go(target === i ? -1 : i))}
            >
              <ViewTransition
                name={`question-${i}`}
                update="vt-carry"
                onTransition={capture}
              >
                <span class="vt-row">
                  {question}
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    stroke="currentColor"
                    stroke-width="1.6"
                  >
                    <path d="M2 9H16" />
                    {open !== i && <path d="M9 2V16" />}
                  </svg>
                </span>
              </ViewTransition>
            </button>
          </h3>
          <div id={id + i}>
            {open === i && (
              <ViewTransition
                name={`answer-${i}`}
                enter="vt-late"
                exit="vt-late"
                onTransition={capture}
              >
                <p>{answer}</p>
              </ViewTransition>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
