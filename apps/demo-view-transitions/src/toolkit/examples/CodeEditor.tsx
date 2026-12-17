import { ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./CodeEditor.css";

const modes = ["Single", "Split", "Diff"] as const;
// Match statements by identity, even when another line moves ahead of them.
const lines = {
  head: "function total(items) {",
  tax: "  const tax = 0.07",
  sum: "  let sum = 0",
  for: "  for (const x of items) {",
  old: "    sum += x.price",
  new: "    sum += x.price * x.qty",
  end: "  }",
  return: "  return sum * (1 + tax)",
  tail: "}",
};
type Line = keyof typeof lines;
const before: Line[] = [
  "head",
  "sum",
  "tax",
  "for",
  "old",
  "end",
  "return",
  "tail",
];
const diff: Line[] = [
  "head",
  "tax",
  "sum",
  "for",
  "old",
  "new",
  "end",
  "return",
  "tail",
];
const after = diff.filter((key) => key !== "old");

function highlight(text: string) {
  return text
    .split(/(function|const|let|for|return|0\.07)/g)
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}

export function CodeEditor(motion: Motion) {
  const { value, target, go, capture } = useMotion<(typeof modes)[number]>(
    "Single",
    motion,
  );
  const split = value === "Split";
  const rows = value === "Diff" ? diff : after;
  const fade = { enter: "vt-late", exit: "vt-late", onTransition: capture };
  function line(key: Line, index: number, original: boolean) {
    const working = !original && key !== "old";
    const name =
      key === "old"
        ? original
          ? "original-price"
          : "deleted-price"
        : (original ? "copy-" : "line-") + key;
    const added = key === "new" && value !== "Single";
    const mark = key === "old" ? "−" : added ? "+" : "";
    const right = split && working;
    return (
      <ViewTransition
        key={name}
        name={name}
        update={working ? "vt-carry vt-line" : undefined}
        {...fade}
      >
        <code
          data-mark={mark}
          data-pane={right ? "right" : "left"}
          style={{ gridArea: index + 2 + " / " + (right ? 2 : 1) }}
        >
          <span>{mark || index + 1}</span>
          {working ? highlight(lines[key]) : lines[key]}
        </code>
      </ViewTransition>
    );
  }

  return (
    <section class="vt-example vt-lab vt-editor">
      <div class="vt-bar">
        <h2>checkout.ts</h2>
        <div class="vt-picker">
          {modes.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={target === mode ? "true" : "false"}
              mix={on("click", () => go(mode))}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
      <div class="buffer" data-mode={value}>
        <ViewTransition
          name="editor-background"
          update="vt-carry"
          onTransition={capture}
        >
          <div class="editor-background" />
        </ViewTransition>
        {split && (
          <ViewTransition name="original-title" {...fade}>
            <small class="original">Original</small>
          </ViewTransition>
        )}
        <ViewTransition
          name="working-title"
          update="vt-carry"
          onTransition={capture}
        >
          <small class="working">
            {value === "Diff" ? "Changes" : "Working copy"}
          </small>
        </ViewTransition>
        {rows.map((key, i) => line(key, i, false))}
        {split && before.map((key, i) => line(key, i, true))}
      </div>
    </section>
  );
}
