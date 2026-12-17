import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./SpatialNavigation.css";

const folders: Record<string, string[]> = {
  Library: ["Photography", "Design", "Personal"],
  Photography: ["Landscape", "Travel", "Portraits"],
  Landscape: ["Mountains", "Forests", "Coast"],
  Design: ["Research", "Brand", "Prototypes"],
  Personal: ["Journals", "Archives", "Favorites"],
};
const images = [
  "/photos/peaks.webp",
  "/photos/forest.webp",
  "/photos/coast.webp",
];
export function SpatialNavigation(motion: Motion) {
  const { value, go, capture } = useMotion("Library", motion);
  const path = value.split("/");
  const name = path.at(-1)!;
  const children = folders[name];
  const parent = path.at(-2);
  const up = () => visit(path.length - 2);
  function visit(index: number) {
    if (index === path.length - 1) return;
    const parent = path[index];
    go(
      path.slice(0, index + 1).join("/"),
      "back-" + folders[parent].indexOf(path[index + 1]),
    );
  }
  return (
    <section
      class="vt-example vt-lab vt-box vt-space"
      mix={on("keydown", (e) => {
        if (path.length > 1 && (e.key === "Backspace" || e.key === "Escape")) {
          e.preventDefault();
          up();
        }
      })}
    >
      <div class="crumbs">
        {path.map((item, i) => (
          <button
            key={item}
            class="vt-back"
            type="button"
            disabled={name === item}
            mix={on("click", () => visit(i))}
          >
            {item}
          </button>
        ))}
      </div>
      <ViewTransition name="directory" update="vt-depth" onTransition={capture}>
        <div class="directory">
          {children ? (
            children.map((folder, i) => (
              <button
                type="button"
                key={folder}
                mix={on("click", () => go(value + "/" + folder, "into-" + i))}
              >
                <span class="folder">
                  <img alt="" src={images[i]} />
                </span>
                {folder}
              </button>
            ))
          ) : (
            <>
              <img src={images[folders[parent!].indexOf(name)]} alt={name} />
              <button type="button" class="vt-btn" mix={on("click", up)}>
                ← {parent}
              </button>
            </>
          )}
        </div>
      </ViewTransition>
    </section>
  );
}
