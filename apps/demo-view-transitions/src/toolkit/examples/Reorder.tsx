import { ViewTransition, useId, type ViewTransitionCallback } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { movingGroups, path, useMotion, type Motion } from "./motion.ts";
import "./Reorder.css";

const tracks = [
  "Midnight Drive",
  "Soft Focus",
  "Antenna",
  "After Hours",
  "Little Echoes",
];

export function Reorder(motion: Motion) {
  const {
    value: queue,
    target,
    go,
    capture,
  } = useMotion(tracks, motion, (a, b) =>
    a.every((track, i) => track === b[i]),
  );
  const id = useId();
  const route: ViewTransitionCallback = (event, signal) => {
    const list = document.getElementById(id)!;
    const reverseAll = event.types.includes("queue");
    // The outside pair passes first, then the inside pair. Going up and
    // going down use different horizontal space, clear of the arrow buttons.
    const space = list.clientWidth - 80;
    const widest = Math.max(
      ...Array.from(list.querySelectorAll("strong"), (s) => s.offsetWidth),
    );
    const step = Math.min(widest + 12, space / (reverseAll ? 3 : 2));
    const scale = Math.min(1, (step - 4) / widest);
    for (const { effect, from, to } of movingGroups(event)) {
      const dist = to.y - from.y;
      const middle = Math.abs(dist) < 1;
      const inner = reverseAll && Math.abs(dist) < list.clientHeight * 0.6;
      const lane = middle ? 0 : dist < 0 ? 1 : reverseAll ? 2 : 0;
      const frames = path((time) => {
        const t = reverseAll
          ? Math.max(0, Math.min(1, (time - (inner ? 0.43 : 0)) / 0.57))
          : time;
        const travel = 0.5 - 0.5 * Math.cos(Math.PI * t);
        const across = Math.sin(
          Math.PI * Math.min(0.5, Math.min(t, 1 - t) * 2),
        );
        const size = 1 - (1 - scale) * Math.min(1, time * 6, (1 - time) * 6);
        const x = from.x + step * lane * across;
        const y = from.y + dist * travel;
        return {
          transform: `translate(${x}px,${y}px) scale(${size})`,
        };
      }, 50);
      effect.updateTiming({ easing: "linear" });
      effect.setKeyframes(frames);
    }
    capture(event, signal);
  };
  function swap(index: number, by: number) {
    const next = [...target];
    next.splice(index + by, 0, ...next.splice(index, 1));
    go(next);
  }
  return (
    <section class="vt-example vt-queue vt-box">
      <div class="vt-row">
        <h2>Up next</h2>
        <button
          class="vt-btn"
          type="button"
          mix={on("click", () => go([...target].reverse(), "queue"))}
        >
          Reverse queue
        </button>
      </div>
      <ol id={id}>
        {queue.map((track) => {
          const index = target.indexOf(track);
          return (
            <li class="vt-row" key={track}>
              <ViewTransition
                name={`track-${tracks.indexOf(track)}`}
                update="vt-carry vt-track"
                onTransition={route}
              >
                <strong>{track}</strong>
              </ViewTransition>
              {[-1, 1].map((by) => (
                <button
                  key={by}
                  type="button"
                  aria-label={`Move ${track} ${by === 1 ? "down" : "up"}`}
                  disabled={!target[index + by]}
                  mix={on("click", () => swap(index, by))}
                >
                  <svg
                    viewBox="0 0 20 20"
                    width="19"
                    height="19"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.65"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 13l6-6 6 6"
                      transform={by === 1 ? "rotate(180 10 10)" : undefined}
                    />
                  </svg>
                </button>
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
