import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useDrilldown, type Motion } from "./motion.ts";
import "./Navigation.css";

const folders = [
  { title: "Design", files: ["Wordmark.svg", "Color palette.pdf"] },
  { title: "Research", files: ["Interviews.md", "Survey.csv", "Personas.pdf"] },
  { title: "Engineering", files: ["Architecture.md", "Release notes.md"] },
];

export function Navigation(motion: Motion) {
  const { id, value: folder, go, back, escape, capture } = useDrilldown(motion);
  return (
    <section class="vt-example vt-box vt-files" mix={escape}>
      {folder === null ? (
        <h2>Workspace</h2>
      ) : (
        <div class="vt-row">
          <button
            id={id + "-back"}
            class="vt-btn"
            type="button"
            mix={on("click", back)}
          >
            Back
          </button>
          <h2>{folders[folder].title}</h2>
        </div>
      )}
      <ViewTransition name="files" update="vt-slide" onTransition={capture}>
        <div>
          {folder === null ? (
            folders.map(({ title, files }, i) => (
              <button
                type="button"
                id={id + i}
                key={title}
                class="vt-row"
                mix={on("click", () => go(i))}
              >
                {title}
                <small>{files.length} files</small>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 20 20"
                  stroke="currentColor"
                  stroke-width="1.7"
                  aria-hidden="true"
                  fill="none"
                >
                  <path d="m7 4 6 6-6 6" />
                </svg>
              </button>
            ))
          ) : (
            <ul>
              {folders[folder].files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
          )}
        </div>
      </ViewTransition>
    </section>
  );
}
