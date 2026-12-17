import { ViewTransition, type ViewTransitionCallback } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  type MovingGroup,
  movingGroups,
  lerp,
  path,
  useMotion,
  type Motion,
} from "./motion.ts";
import "./GridToList.css";

const team = [
  ["Maya Chen", "Design"],
  ["Noah Park", "Engineering"],
  ["Ada Brooks", "Product"],
  ["Leo Silva", "Engineering"],
  ["Nina Patel", "Design"],
  ["James Reed", "Marketing"],
];

export function GridToList(motion: Motion) {
  const { value, target, go, capture } = useMotion<"grid" | "list">(
    "grid",
    motion,
  );
  const animate: ViewTransitionCallback = (event, signal) => {
    if (CSS.supports("view-transition-group: nearest")) {
      for (const group of movingGroups(event)) curve(group);
    }
    capture(event, signal);
  };
  const member = { update: "vt-member", onTransition: animate };
  return (
    <section class="vt-example vt-team" data-layout={value}>
      <div class="vt-row">
        <h2>Team members</h2>
        <div class="layout-picker" role="group" aria-label="Team layout">
          {(["grid", "list"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={target === mode ? "true" : "false"}
              aria-label={mode === "grid" ? "Grid" : "List"}
              title={mode === "grid" ? "Grid" : "List"}
              mix={on("click", () => go(mode))}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width="1.55"
                stroke-linejoin="round"
                stroke-linecap="round"
              >
                <path
                  d={
                    mode === "grid"
                      ? "M2.5 2.5H8V8H2.5ZM12 2.5h5.5V8H12ZM2.5 12H8v5.5H2.5ZM12 12h5.5v5.5H12Z"
                      : "M2 4h16M2 10h16M2 16h16"
                  }
                />
              </svg>
            </button>
          ))}
        </div>
      </div>
      <ul>
        {team.map(([name, role], index) => {
          const id = name.split(" ")[0].toLowerCase();
          return (
            <ViewTransition
              key={id}
              name={`card-${id}`}
              update="vt-person"
              onTransition={animate}
            >
              <li>
                <ViewTransition name={`avatar-${id}`} {...member}>
                  <div
                    class="portrait"
                    style={{
                      backgroundPosition: `${(index % 3) * 50}% ${index < 3 ? 0 : 100}%`,
                    }}
                  />
                </ViewTransition>
                <ViewTransition name={`name-${id}`} {...member}>
                  <strong>{name}</strong>
                </ViewTransition>
                <ViewTransition name={`role-${id}`} {...member}>
                  <span>{role}</span>
                </ViewTransition>
              </li>
            </ViewTransition>
          );
        })}
      </ul>
    </section>
  );
}

function curve({ name, effect, from, to }: MovingGroup) {
  effect.updateTiming({ easing: "ease-in-out" });
  if (name.startsWith("avatar-")) return;
  const card = name.startsWith("card-");
  const reverse = card && from.width > to.width;
  const [a, b] = reverse ? [to, from] : [from, to];
  // Spread into rows before widening. Labels arc around each portrait.
  const frames = path((t) => {
    if (!card) {
      const arc = 2.2 * t * (1 - t) * Math.max(a.y, b.y);
      const lift = a.y > b.y ? t ** 1.5 : 1 - (1 - t) ** 1.5;
      return {
        transform: `translate(${lerp(a.x, b.x, t) + arc}px,${lerp(a.y, b.y, lift)}px)`,
      };
    }
    const across = t * (0.18 + 0.82 * t);
    const rise = 1 - (1 - t) ** 4;
    const x = lerp(a.x, b.x, across);
    const y = lerp(a.y, b.y, rise);
    const height = lerp(a.height, b.height, t);
    const scale = lerp(a.height, b.height, rise) / height;
    return {
      transform: `translate(${x}px,${y}px) scale(${scale})`,
      height: height + "px",
      width: lerp(a.width, b.width, across ** 2) + "px",
    };
  });
  effect.setKeyframes(reverse ? frames.reverse() : frames);
}
