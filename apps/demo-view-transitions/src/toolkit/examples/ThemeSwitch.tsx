import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./ThemeSwitch.css";

export function ThemeSwitch(motion: Motion) {
  const {
    value: night,
    target: selected,
    go,
    capture,
    reverse,
  } = useMotion(false, motion);

  function change(event: MouseEvent) {
    if (reverse()) return;
    setOrigin(event);
    go(!selected);
  }

  return (
    <section class="vt-example vt-reader">
      <ViewTransition name="theme" update="vt-reveal" onTransition={capture}>
        <article class="vt-box" data-night={night ? "yes" : "no"}>
          <strong>Reading mode</strong>
          <div>
            <h2>A walk through Kyoto</h2>
            <p>
              At dawn, the first trains cross the river. On the far bank, a
              shopkeeper lifts the shutters and sweeps a handful of maple leaves
              into the street.
            </p>
          </div>
        </article>
      </ViewTransition>
      <button type="button" class="vt-btn" mix={on("click", change)}>
        {selected ? "Light mode" : "Dark mode"}
      </button>
    </section>
  );
}

// Reversing must keep the original center and radius.
function setOrigin(event: MouseEvent) {
  const target = event.currentTarget as HTMLButtonElement;
  const button = target.getBoundingClientRect();
  const panel = target.closest("section")!.getBoundingClientRect();
  const left = button.left - panel.left;
  const top = button.top - panel.top;
  // Pointer coordinates are local to the panel. Keyboard clicks use the center.
  const x = event.detail ? event.clientX - panel.left : left + button.width / 2;
  const y = event.detail ? event.clientY - panel.top : top + button.height / 2;
  const root = document.documentElement.style;
  // Stop at the farthest corner so the full timeline is visible in both directions.
  const radius = Math.hypot(
    Math.max(x, panel.width - x),
    Math.max(y, panel.height - y),
  );
  root.setProperty("--vt-radius", radius + "px");
  root.setProperty("--vt-origin", x + "px " + y + "px");
  // Keep the live button visible through both snapshots.
  root.setProperty(
    "--vt-button",
    `${left}px ${top}px / ${button.width}px ${button.height}px`,
  );
}
