import {
  ViewTransition,
  useMemo,
  useId,
  useBeforePaint,
  type ViewTransitionCallback,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { movingGroups, useMotion, type Motion } from "./motion.ts";
import "./KanbanBoard.css";

const tasks = [
  [
    "Polish icons",
    "Align the toolbar icons on a 20px grid and check the stroke weights.",
  ],
  ["Update docs", "Write a short example for each of the new components."],
  [
    "Test gestures",
    "Verify the swipe threshold with a mouse and on a touch screen.",
  ],
  ["Design tokens", "Check contrast for each semantic color in both themes."],
  ["Ship preview", "Share the latest build with the design team."],
];
const lanes = ["To do", "Doing", "Done"];
type Board = { columns: number[][]; detail: number | null };
export function KanbanBoard(motion: Motion) {
  const {
    value: { columns, detail },
    go,
    capture,
  } = useMotion<Board>(
    { columns: [[0, 1], [2, 3], [4]], detail: null },
    motion,
    (a, b) =>
      a.detail === b.detail &&
      a.columns.every((c, i) => c.join() === b.columns[i].join()),
  );
  const id = useId();
  const focus = useMemo(() => ({ last: -1 }), []);
  const close = () => go({ columns, detail: null });
  function move(i: number, to: number, slot?: number) {
    const next = columns.map((column) => column.filter((task) => task !== i));
    const from = columns.find((column) => column.includes(i))!;
    next[to].splice(slot ?? from.indexOf(i), 0, i);
    go(
      { columns: next, detail: null },
      slot === undefined ? "move-card" : "drop-card",
    );
  }
  useBeforePaint(() => {
    if (detail !== null) focus.last = detail;
    if (focus.last >= 0)
      document
        .getElementById(id + (detail === null ? focus.last : "close"))
        ?.focus({ preventScroll: true });
  }, [detail]);
  const rearrange: ViewTransitionCallback = (event, signal) => {
    if (event.types.includes("move-card") && event.phase === "update") {
      // Clear the destination first. Fill the vacated slot on departure.
      for (const { name, effect, from, to } of movingGroups(event)) {
        const up = name.startsWith("column-")
          ? from.height > to.height
          : from.y > to.y;
        effect.updateTiming({
          easing: up
            ? "cubic-bezier(.9,0,.8,.02)"
            : "cubic-bezier(.2,.98,.1,1)",
        });
      }
    }
    capture(event, signal);
  };
  const { start, taskEvents } = useTaskDrag(move, (i) =>
    go({ columns, detail: i }),
  );
  const card = (i: number, lane: number, expanded = false) => (
    <ViewTransition
      key={i}
      name={"task-" + i}
      update="vt-carry"
      share="vt-swap vt-window vt-task"
      onTransition={rearrange}
    >
      <article class="vt-box" data-task={i}>
        <button
          type="button"
          class="task"
          id={id + i}
          disabled={expanded}
          mix={taskEvents(i, lane)}
        >
          <small>FIG-{124 + i}</small>
          <ViewTransition
            name={"task-name-" + i}
            share="vt-carry vt-task-name"
            update="none"
            onTransition={capture}
          >
            <span>{tasks[i][0]}</span>
          </ViewTransition>
        </button>
        {expanded && <p>{tasks[i][1]}</p>}
        <div class="vt-row">
          <span
            class="owner"
            style={{
              backgroundPosition: (i % 3) * 50 + "% " + (i < 3 ? 0 : 100) + "%",
            }}
          />
          <button
            type="button"
            aria-label={"Move " + tasks[i][0] + " to " + lanes[(lane + 1) % 3]}
            mix={on("click", () => move(i, (lane + 1) % 3))}
          >
            {lane === 2 ? "↶" : "→"}
          </button>
        </div>
        {expanded && (
          <button
            type="button"
            class="vt-btn"
            id={id + "close"}
            mix={on("click", close)}
          >
            Close
          </button>
        )}
      </article>
    </ViewTransition>
  );
  return (
    <section class="vt-example vt-lab vt-board">
      <div inert={detail !== null} class="lanes" mix={start}>
        {lanes.map((name, n) => (
          <div key={name} data-lane={n}>
            <ViewTransition
              name={"column-" + n}
              update="vt-carry vt-floor"
              onTransition={rearrange}
            >
              <div class="floor" data-count={columns[n].length} />
            </ViewTransition>
            <h3>
              {name}{" "}
              <ViewTransition
                name={"count-" + n}
                update="vt-swap"
                onTransition={capture}
              >
                <small>{columns[n].length}</small>
              </ViewTransition>
            </h3>
            {columns[n].map((i) => i !== detail && card(i, n))}
          </div>
        ))}
      </div>
      {detail !== null && (
        <div
          class="veil"
          mix={[
            on("click", (e) => {
              if (e.target === e.currentTarget) close();
            }),
            on("keydown", (e) => {
              if (e.key === "Escape") close();
            }),
          ]}
        >
          <ViewTransition
            name="dimming"
            enter="vt-move"
            exit="vt-move"
            onTransition={capture}
          >
            <span class="dimming" />
          </ViewTransition>
          <dialog open aria-label={tasks[detail][0]}>
            {card(
              detail,
              columns.findIndex((column) => column.includes(detail)),
              true,
            )}
          </dialog>
        </div>
      )}
    </section>
  );
}

// Browser snapshots don't receive pointer events. Map the visible card
// back to its live button, preserving the grab point while it moves.
function snapshotTarget(board: HTMLElement, x: number, y: number) {
  for (const card of board.querySelectorAll<HTMLElement>("article")) {
    const { transform } = getComputedStyle(
      document.documentElement,
      "::view-transition-group(task-" + card.dataset.task + ")",
    );
    const rect = card.getBoundingClientRect();
    const position = transform === "none" ? null : new DOMMatrix(transform);
    const dx = position ? position.e - rect.x : 0;
    const dy = position ? position.f - rect.y : 0;
    const hit = (box: DOMRect) =>
      x - dx >= box.left &&
      x - dx <= box.right &&
      y - dy >= box.top &&
      y - dy <= box.bottom;
    if (!hit(rect)) continue;
    const arrow = card.querySelector<HTMLElement>(".vt-row button")!;
    const button = hit(arrow.getBoundingClientRect())
      ? arrow
      : card.querySelector<HTMLElement>(".task")!;
    return { button, dx, dy };
  }
  return null;
}

function useTaskDrag(
  move: (id: number, lane: number, slot: number) => void,
  open: (id: number) => void,
) {
  const drag = useMemo(
    () => ({ x: 0, y: 0, pointer: -1, moved: false, dx: 0, dy: 0 }),
    [],
  );
  const start = on("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const board = e.currentTarget as HTMLElement;
    const transition = document.activeViewTransition;
    const moving =
      transition &&
      (transition.types.has("move-card") || transition.types.has("drop-card"));
    const hit = moving ? snapshotTarget(board, e.clientX, e.clientY) : null;
    if (moving) transition.skipTransition();
    const button =
      hit?.button ?? (e.target as Element).closest<HTMLElement>(".task");
    if (!button) return;
    button.setPointerCapture(e.pointerId);
    if (!button.matches(".task")) return;
    const { dx = 0, dy = 0 } = hit ?? {};
    if (dx || dy)
      button.parentElement!.style.translate = dx + "px " + dy + "px";
    Object.assign(drag, {
      x: e.clientX,
      y: e.clientY,
      dx,
      dy,
      pointer: e.pointerId,
      moved: false,
    });
  });
  const taskEvents = (i: number, lane: number) => [
    on("pointermove", (e) => {
      if (e.pointerId !== drag.pointer) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) < 5 && !drag.moved) return;
      drag.moved = true;
      const node = (e.currentTarget as HTMLElement).parentElement!;
      node.classList.add("held");
      node.style.translate = dx + drag.dx + "px " + (dy + drag.dy) + "px";
    }),
    on("lostpointercapture", (e) => {
      if (drag.pointer !== e.pointerId) return;
      drag.pointer = -1;
      const node = (e.currentTarget as HTMLElement).parentElement!;
      node.classList.remove("held");
      node.style.translate = "";
    }),
    on("pointerup", (e) => {
      if (!drag.moved || drag.pointer !== e.pointerId) return;
      const drop = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("[data-lane]");
      if (
        !drop ||
        !drop.closest(".vt-board")?.contains(e.currentTarget as Node)
      )
        return;
      const to = Number(drop.dataset.lane);
      if (to === lane) return;
      const slot = [...drop.querySelectorAll("article")].filter((card) => {
        const { top, height } = card.getBoundingClientRect();
        return e.clientY > top + height / 2;
      }).length;
      // Keep the old node under the pointer until Fig replaces it.
      // Releasing capture must not snap it back to the source lane.
      drag.pointer = -1;
      move(i, to, slot);
    }),
    on("click", (e) => {
      if (!e.detail || !drag.moved) open(i);
    }),
  ];
  return { start, taskEvents };
}
