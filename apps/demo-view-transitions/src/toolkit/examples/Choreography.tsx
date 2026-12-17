import {
  useMemo,
  ViewTransition,
  type ViewTransitionCallback,
} from "@bgub/fig";
import { type ViewTransitionPseudoElement } from "@bgub/fig-dom/view-transitions";
import { on } from "@bgub/fig-dom";
import { movingGroups, useMotion, type Motion } from "./motion.ts";
import "./Choreography.css";

const layouts = ["Fan", "Orbit", "Mosaic"] as const;
type Layout = (typeof layouts)[number];
const prints = [
  "/photos/desert.webp",
  "/photos/coast.webp",
  "/photos/lake.webp",
  "/photos/forest.webp",
  "/photos/peaks.webp",
  "/photos/ocean.webp",
];
function pose(layout: Layout, i: number) {
  const a = (i - 2.5) * 0.24;
  // Preserve perimeter order across all three layouts.
  const b = ([-2.5, 2.5, -1.5, 1.5, -0.5, 0.5][i] * Math.PI) / 3;
  switch (layout) {
    case "Fan":
      return [
        50 + 53 * Math.sin(a),
        79 - 52 * Math.cos(a),
        (a * 180) / Math.PI,
        24,
      ];
    case "Orbit":
      return [
        50 + 31 * Math.cos(b),
        28 + 20 * Math.sin(b),
        (Math.floor(i / 2) - 1) * 12,
        15,
      ];
    case "Mosaic":
      return [24 + Math.floor(i / 2) * 26, 15 + (i % 2) * 26, 0, 24];
  }
}

export function Choreography(motion: Motion) {
  const { value, target, go, capture } = useMotion<Layout>("Fan", motion);
  const groups = useMemo(
    () => new Map<string, ViewTransitionPseudoElement>(),
    [],
  );
  const starts = useMemo(() => new Map<string, Keyframe>(), []);
  function choose(layout: Layout) {
    if (layout === target) return;
    // Read the visible pose before Fig interrupts the previous transition.
    starts.clear();
    for (const [name, group] of groups) {
      const { transform, width, height } = group.getComputedStyle();
      starts.set(name, { transform, width, height });
    }
    go(layout);
  }
  const stagger: ViewTransitionCallback = (event, signal) => {
    for (const { name, parts, effect } of movingGroups(event)) {
      groups.set(name, parts.group);
      signal.addEventListener("abort", () => groups.delete(name));
      const from = starts.get(name);
      if (from) {
        const [start, end] = effect.getKeyframes();
        effect.setKeyframes([{ ...start, ...from }, end]);
      }
      const duration = Number(effect.getComputedTiming().duration);
      const delay = duration * 0.06 * Number(name.split("-").at(-1));
      effect.updateTiming({ delay, duration: duration - delay, fill: "both" });
    }
    capture(event, signal);
  };
  return (
    <section class="vt-example vt-lab vt-dance">
      <div class="vt-picker">
        {layouts.map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={target === mode ? "true" : "false"}
            mix={on("click", () => choose(mode))}
          >
            {mode}
          </button>
        ))}
      </div>
      <div class="stage">
        {prints.map((url, i) => {
          const [x, y, angle, size] = pose(value, i);
          return (
            <ViewTransition
              key={url}
              name={"pose-" + i}
              update="vt-carry"
              onTransition={stagger}
            >
              <img
                src={url}
                alt=""
                style={{
                  width: size + "%",
                  left: x + "%",
                  top: (y / 56) * 100 + "%",
                  transform: "translate(-50%,-50%) rotate(" + angle + "deg)",
                }}
              />
            </ViewTransition>
          );
        })}
      </div>
    </section>
  );
}
