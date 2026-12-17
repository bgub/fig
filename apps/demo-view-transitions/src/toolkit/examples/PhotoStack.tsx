import { useId, useBeforePaint, ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, useSwipe, type Motion } from "./motion.ts";
import "./PhotoStack.css";

const photos = [
  ["Still water", "/photos/lake.webp"],
  ["First light", "/photos/forest.webp"],
  ["High country", "/photos/peaks.webp"],
  ["Sandstone", "/photos/desert.webp"],
  ["Golden hour", "/photos/coast.webp"],
  ["After dark", "/photos/ocean.webp"],
];
export function PhotoStack(motion: Motion) {
  const { value, target, go, capture } = useMotion<
    "stack" | "gallery" | number
  >("stack", motion);
  const id = useId();
  useBeforePaint(() => {
    if (typeof value === "number")
      document.getElementById(id + value)?.focus({ preventScroll: true });
  }, [value]);
  const large = typeof value === "number";
  const back = () =>
    go(typeof target === "number" ? "gallery" : "stack", "back");
  const swipe = useSwipe(next, 36);
  function next(by: number) {
    if (typeof target === "number")
      go(
        (target + by + photos.length) % photos.length,
        by < 0 ? "previous-print" : "next-print",
      );
  }
  return (
    <section
      class="vt-example vt-lab vt-photos"
      data-mode={large ? "large" : value}
      mix={on("keydown", (e) => {
        if (e.key === "Escape") back();
        if (e.key === "ArrowLeft") next(-1);
        if (e.key === "ArrowRight") next(1);
      })}
    >
      <div class="vt-bar">
        <h2>{large ? photos[value][0] : "Field notes"}</h2>
        <button
          class="vt-btn"
          type="button"
          mix={on("click", target === "stack" ? () => go("gallery") : back)}
        >
          {target === "stack"
            ? "Open gallery"
            : typeof target === "number"
              ? "All photos"
              : "Stack photos"}
        </button>
      </div>
      <div class="prints" mix={large ? swipe : undefined}>
        {photos.map(
          ([title, url], i) =>
            (!large || i === value) && (
              <ViewTransition
                key={title}
                name={"print-" + i}
                update="vt-carry"
                enter="vt-print"
                exit="vt-print"
                onTransition={capture}
              >
                <button
                  type="button"
                  style={{
                    zIndex: String(photos.length - i),
                    rotate:
                      value === "stack"
                        ? [0, -9, 10, -15, 16, 5][i] + "deg"
                        : "0deg",
                  }}
                  id={id + i}
                  aria-label={title}
                  disabled={value === "stack" && i !== 0}
                  mix={on("click", () => {
                    if (!large) go(value === "stack" ? "gallery" : i);
                  })}
                >
                  <img src={url} alt="" />
                </button>
              </ViewTransition>
            ),
        )}
      </div>
      {large && (
        <div class="vt-row">
          <button
            type="button"
            class="vt-btn"
            mix={on("click", () => next(-1))}
          >
            ← Previous
          </button>
          <small aria-live="polite">
            {value + 1} / {photos.length}
          </small>
          <button type="button" class="vt-btn" mix={on("click", () => next(1))}>
            Next →
          </button>
        </div>
      )}
    </section>
  );
}
