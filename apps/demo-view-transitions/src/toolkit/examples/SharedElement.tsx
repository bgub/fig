import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useDrilldown, type Motion } from "./motion.ts";
import "./SharedElement.css";

const people = [
  [
    "Maya Chen",
    "Designer",
    "Creates accessible design systems and delightful interactions.",
  ],
  [
    "Noah Park",
    "Engineer",
    "Builds developer tools and fast, responsive interfaces.",
  ],
  [
    "Ada Brooks",
    "Product lead",
    "Helps teams turn customer research into new features.",
  ],
];

export function SharedElement(motion: Motion) {
  const { id, value: active, go, back, escape, capture } = useDrilldown(motion);

  const shared = {
    enter: "vt-late vt-profile-extra",
    exit: "vt-late vt-profile-extra",
    onTransition: capture,
  };
  function profile(index: number) {
    return (
      <>
        <ViewTransition name={`photo-${index}`} share="vt-carry" {...shared}>
          <span
            class="face"
            style={{ backgroundPosition: `${index * 50}% 0` }}
          />
        </ViewTransition>
        <ViewTransition
          name={`person-${index}`}
          share="vt-carry vt-person-name"
          {...shared}
        >
          <strong>{people[index][0]}</strong>
        </ViewTransition>
      </>
    );
  }

  return (
    <section class="vt-example vt-profiles vt-box" mix={escape}>
      {active === null ? (
        <div>
          <ViewTransition name="team-title" {...shared}>
            <h2>Team directory</h2>
          </ViewTransition>
          {people.map(([name, role], index) => (
            <button
              key={name}
              type="button"
              id={id + index}
              mix={on("click", () => go(index))}
            >
              {profile(index)}
              <ViewTransition name={"role-label-" + index} {...shared}>
                <small>{role}</small>
              </ViewTransition>
              <ViewTransition name={"arrow-" + index} {...shared}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  aria-hidden="true"
                >
                  <path d="m7 4 6 6-6 6" />
                </svg>
              </ViewTransition>
            </button>
          ))}
        </div>
      ) : (
        <article>
          {profile(active)}
          <ViewTransition name="bio" {...shared}>
            <div class="bio">
              <span>{people[active][1]}</span>
              <p>{people[active][2]}</p>
            </div>
          </ViewTransition>
          <button id={id + "-back"} type="button" mix={on("click", back)}>
            <ViewTransition name="return" {...shared}>
              <span class="vt-btn">Back to team</span>
            </ViewTransition>
          </button>
        </article>
      )}
    </section>
  );
}
