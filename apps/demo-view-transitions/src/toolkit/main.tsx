import "./toolkit.css";
import { useReactive, useStableEvent, useState } from "@bgub/fig";
import { createRoot, on } from "@bgub/fig-dom";
import { Glyph } from "./Icon.tsx";
import { sections, findExample } from "./catalog.ts";
import { usePlayground } from "./Playground.tsx";

function currentExample() {
  return findExample(location.hash.slice(1));
}

function useTheme() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("fig-toolkit-theme") === "dark";
    } catch {
      return false;
    }
  });
  useReactive(() => {
    document.documentElement.dataset.mode = dark ? "dark" : "light";
    try {
      localStorage.setItem("fig-toolkit-theme", dark ? "dark" : "light");
    } catch {
      // Keep the in-memory preference when storage is blocked.
    }
  }, [dark]);
  return [dark, setDark] as const;
}

function Toolkit() {
  const [example, select] = useState(currentExample);
  const [dark, setDark] = useTheme();
  const [menu, setMenu] = useState(false);
  const playground = usePlayground(example);
  const preview = useStableEvent(() => {
    playground.preview();
    setMenu(false);
  });
  useReactive((signal) => {
    window.addEventListener(
      "hashchange",
      () => {
        preview();
        select(currentExample());
        window.scrollTo(0, 0);
      },
      { signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") setMenu(false);
      },
      { signal },
    );
  }, []);
  useReactive(() => {
    document.title = example.title + " – Fig View Transitions";
    document
      .querySelector("#examples [aria-current]")
      ?.scrollIntoView({ block: "nearest" });
  }, [example, menu]);
  return (
    <>
      <header class="topbar">
        <button
          class="nav-toggle"
          aria-label="Examples"
          aria-expanded={menu ? "true" : "false"}
          aria-controls="examples"
          mix={on("click", () => setMenu(!menu))}
        >
          <Glyph name={menu ? "x" : "menu"} />
        </button>
        <a class="brand" href="#grid-to-list" mix={on("click", preview)}>
          <img alt="" width="36" height="26" src="/fig.svg" />
          <b>Fig</b>
          <span>/</span>View Transitions
        </a>
        <a
          class="docs"
          href="https://fig.bgub.dev/concepts/view-transitions"
          target="_blank"
          rel="noreferrer"
        >
          <Glyph name="docs" />
          Docs
          <Glyph name="up" />
        </a>
        <button
          class="appearance"
          aria-label={dark ? "Use light theme" : "Use dark theme"}
          title={dark ? "Light theme" : "Dark theme"}
          mix={on("click", () => {
            playground.reset();
            setDark(!dark);
          })}
        >
          <Glyph name={dark ? "theme-switch" : "dark"} />
        </button>
      </header>
      <div class="shell">
        {menu && (
          <button
            tabindex="-1"
            class="scrim"
            aria-label="Close menu"
            mix={on("click", () => setMenu(false))}
          />
        )}
        <nav
          id="examples"
          data-open={menu ? "yes" : "no"}
          aria-label="Transitions"
        >
          {Object.entries(sections).map(([group, items]) => (
            <section key={group}>
              <h2>{group}</h2>
              {items.map((item) => (
                <a
                  key={item.id}
                  href={"#" + item.id}
                  aria-current={item.id === example.id ? "page" : undefined}
                  mix={on("click", preview)}
                >
                  <Glyph name={item.id} />
                  {item.title}
                </a>
              ))}
            </section>
          ))}
        </nav>
        <main>
          <h1>{example.title}</h1>
          <p class="intro">{example.description}</p>
          {playground.panel}
        </main>
      </div>
      {playground.inspector}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Toolkit />);
