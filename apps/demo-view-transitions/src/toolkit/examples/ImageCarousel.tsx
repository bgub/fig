import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, useSwipe, type Motion } from "./motion.ts";
import "./ImageCarousel.css";

const portraits = [
  "Maya Chen",
  "Noah Park",
  "Ada Brooks",
  "Leo Silva",
  "Nina Patel",
  "James Reed",
];
export function ImageCarousel(motion: Motion) {
  const { value: current, target, go, capture } = useMotion(0, motion);
  const swipe = useSwipe(step, 40);
  function step(by: number) {
    const next = (target + by + portraits.length) % portraits.length;
    go(next, by < 0 ? "back" : "forward");
  }
  return (
    <section
      class="vt-example vt-carousel"
      aria-label="Team portraits"
      aria-roledescription="carousel"
      mix={on("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
      })}
    >
      <div class="slides" mix={swipe}>
        <ViewTransition name="slide" update="vt-slide" onTransition={capture}>
          <div
            role="img"
            aria-label={portraits[current]}
            style={{
              backgroundPosition: `${(current % 3) * 50}% ${current < 3 ? 0 : 100}%`,
            }}
          />
        </ViewTransition>
      </div>
      <div class="vt-row">
        <button type="button" class="vt-btn" mix={on("click", () => step(-1))}>
          Previous
        </button>
        <strong aria-live="polite">{portraits[target]}</strong>
        <button type="button" class="vt-btn" mix={on("click", () => step(1))}>
          Next
        </button>
      </div>
    </section>
  );
}
