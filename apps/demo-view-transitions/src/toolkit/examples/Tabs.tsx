import { useId, ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./Tabs.css";

const views = [
  ["Design", "Maya Chen", "Nina Patel"],
  ["Engineering", "Noah Park", "Leo Silva"],
  ["Business", "James Reed", "Ada Brooks"],
];
export function Tabs(motion: Motion) {
  const id = useId();
  const { value: active, target, go, capture } = useMotion(0, motion);
  function select(i: number) {
    if (i === target) return;
    document.getElementById(id + i)?.focus({ preventScroll: true });
    go(i);
  }
  function navigate(e: KeyboardEvent, i: number) {
    const next = {
      ArrowRight: (i + 1) % views.length,
      ArrowLeft: (i + views.length - 1) % views.length,
      Home: 0,
      End: views.length - 1,
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      select(next);
    }
  }
  return (
    <section class="vt-example vt-tabs vt-box">
      <div role="tablist" aria-label="Departments">
        {views.map(([label], i) => (
          <button
            key={label}
            id={id + i}
            role="tab"
            type="button"
            aria-controls={id + "-panel"}
            aria-selected={i === target ? "true" : "false"}
            tabindex={i === target ? 0 : -1}
            mix={[
              on("click", () => select(i)),
              on("keydown", (event) => navigate(event, i)),
            ]}
          >
            {label}
            {i === active && (
              <ViewTransition
                name="indicator"
                share="vt-carry"
                onTransition={capture}
              >
                <span />
              </ViewTransition>
            )}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={id + "-panel"}
        aria-labelledby={id + active}
        tabindex="0"
      >
        {views[active].slice(1).map((name, i) => (
          <div key={i} class="vt-row">
            <ViewTransition
              name={i === 0 ? "members" : "member-2"}
              update="vt-swap"
              onTransition={capture}
            >
              <strong>{name}</strong>
            </ViewTransition>
            <small>{i === 0 ? "Lead" : "Member"}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
