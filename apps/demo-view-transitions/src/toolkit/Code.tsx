import "./Code.css";
import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { Glyph } from "./Icon.tsx";

const source = import.meta.glob<string>("./examples/*.{tsx,ts,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});
export function Code({ file }: { file: string }) {
  const files = [file + ".tsx", file + ".css", "motion.ts", "motion.css"];
  const [selected, select] = useState(files[0]);
  const [result, setResult] = useState("Copy");
  const text = source["./examples/" + selected];
  const assets = new Set(
    (source["./examples/" + files[0]] + source["./examples/" + files[1]]).match(
      /\/(?:photos\/)?[\w-]+\.webp/g,
    ),
  );
  const downloads: Record<string, string[]> = {};
  for (const path of assets) {
    const split = path.lastIndexOf("/") + 1;
    (downloads[path.slice(0, split)] ??= []).push(path.slice(split));
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("Copied");
    } catch {
      const code = document.getElementById("file-content");
      if (code) window.getSelection()?.selectAllChildren(code);
      setResult("Select and copy");
    }
  }
  return (
    <section class="source" aria-label="Component source">
      <p>
        Copy these four files into one folder in your Fig app. Use the{" "}
        <code>@bgub/fig-dom</code> JSX runtime and render{" "}
        <code>{`<${file} />`}</code>.{" "}
        {Object.entries(downloads).map(([dir, names]) => (
          <span key={dir}>
            Save{" "}
            {names.map((name) => (
              <a key={name} href={dir + name} download={name}>
                {name}{" "}
              </a>
            ))}
            in <code>public{dir}</code>.{" "}
          </span>
        ))}
      </p>
      <div class="files">
        <div role="group" aria-label="Source files">
          {files.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={selected === name ? "true" : "false"}
              mix={on("click", () => {
                select(name);
                setResult("Copy");
              })}
            >
              {name}
            </button>
          ))}
        </div>
        <button type="button" class="copy" mix={on("click", copy)}>
          <Glyph name={result === "Copied" ? "tick" : "copy"} />
          <span aria-live="polite">{result}</span>
        </button>
      </div>
      <pre key={selected} tabindex="0">
        <code id="file-content">{text}</code>
      </pre>
    </section>
  );
}
