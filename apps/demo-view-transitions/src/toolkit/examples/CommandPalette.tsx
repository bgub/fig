import {
  useId,
  useReactive,
  useBeforePaint,
  useState,
  ViewTransition,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./CommandPalette.css";

const pages = [
  ["Projects", "Mobile app", "Design system", "Marketing site"],
  ["Inbox", "New comment from Maya", "Invitation to Studio", "Weekly digest"],
  ["Team", "Maya Chen", "Ada Brooks", "Leo Silva"],
  ["Activity", "Released 2.4", "Updated the roadmap", "Created a project"],
];
export function CommandPalette(motion: Motion) {
  const id = useId();
  const { value, go, capture } = useMotion("Home", motion);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const term = query.trim().toLowerCase();
  const results = pages.filter(([name]) => name.toLowerCase().includes(term));
  function navigate(e: KeyboardEvent) {
    if (!results.length) return;
    if (e.key === "Enter") return go(results[active][0]);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const step = e.key === "ArrowUp" ? -1 : 1;
    setActive((active + step + results.length) % results.length);
  }
  const open = value === "Search";
  const page = pages.find(([name]) => name === value);
  function search() {
    setQuery("");
    setActive(0);
    go("Search");
  }
  const close = () => go("Home", "back");
  const destination = {
    share: "vt-carry vt-destination",
    enter: "vt-late",
    exit: "vt-late",
    onTransition: capture,
  };
  const lens = (
    <ViewTransition name="search-icon" {...destination}>
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M15 15l6 6" />
      </svg>
    </ViewTransition>
  );
  function label(title: string) {
    return (
      <ViewTransition name={"destination-" + title} {...destination}>
        <span>{title}</span>
      </ViewTransition>
    );
  }
  useReactive(
    (signal) => {
      if (motion.hidden) return;
      window.addEventListener(
        "keydown",
        (e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
            e.preventDefault();
            if (open) close();
            else search();
          } else if (e.key === "Escape" && value !== "Home") close();
        },
        { signal },
      );
    },
    [motion.hidden, value],
  );
  useBeforePaint(() => {
    if (open || page)
      document.getElementById(id)?.focus({ preventScroll: true });
  }, [value]);
  return (
    <section
      class="vt-example vt-lab vt-palette"
      data-state={value}
      mix={on("click", (e) => {
        if (e.currentTarget === e.target) close();
      })}
    >
      <ViewTransition
        name="palette"
        update="vt-swap vt-window"
        onTransition={capture}
      >
        <div class="vt-box">
          {value === "Home" && (
            <button
              class="launcher"
              aria-label="Search workspace"
              type="button"
              mix={on("click", search)}
            >
              {lens}
              <span>Search workspace</span>
              <kbd>⌘ K</kbd>
            </button>
          )}
          {open && (
            <>
              <div class="vt-row">
                {lens}
                <input
                  id={id}
                  placeholder="Go to…"
                  role="combobox"
                  aria-label="Find a page"
                  aria-expanded="true"
                  aria-controls={id + "list"}
                  aria-activedescendant={
                    results.length ? id + active : undefined
                  }
                  value={query}
                  mix={[
                    on("input", (e) => {
                      setQuery((e.currentTarget as HTMLInputElement).value);
                      setActive(0);
                    }),
                    on("keydown", navigate),
                  ]}
                />
                <button
                  type="button"
                  aria-label="Close search"
                  mix={on("click", close)}
                >
                  <kbd>Esc</kbd>
                </button>
              </div>
              <div id={id + "list"} role="listbox" aria-label="Pages">
                {results.map(([name], i) => (
                  <button
                    type="button"
                    role="option"
                    key={name}
                    id={id + i}
                    aria-selected={i === active ? "true" : "false"}
                    tabindex="-1"
                    mix={[
                      on("pointermove", () => setActive(i)),
                      on("click", () => go(name)),
                    ]}
                  >
                    {label(name)}
                    <span>↵</span>
                  </button>
                ))}
                {!results.length && <p>No matching pages</p>}
              </div>
            </>
          )}
          {page && (
            <>
              <div class="vt-row">
                <button
                  type="button"
                  class="vt-back"
                  id={id}
                  mix={on("click", search)}
                >
                  ← Search
                </button>
                <button type="button" mix={on("click", close)}>
                  Home
                </button>
              </div>
              <h2>{label(value)}</h2>
              {page.slice(1).map((item) => (
                <p key={item}>{item}</p>
              ))}
            </>
          )}
        </div>
      </ViewTransition>
    </section>
  );
}
