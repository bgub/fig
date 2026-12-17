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
import "./CalendarZoom.css";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const scales = ["Month", "Week", "Day"] as const;
type Scale = (typeof scales)[number];
const schedule = [
  [2, 10, "Planning", 0],
  [4, 14, "Workshop", 1],
  [6, 12, "Brunch", 2],
  [8, 10, "Design", 1],
  [9, 13, "Review", 0],
  [10, 9, "Standup", 0],
  [10, 11, "Studio", 1],
  [10, 14, "Product", 2],
  [11, 12, "Research", 1],
  [12, 15, "Ship", 0],
  [14, 10, "Tennis", 2],
  [16, 12, "Lunch", 2],
  [18, 10, "Testing", 0],
  [19, 15, "Retro", 1],
  [22, 9, "Planning", 0],
  [24, 11, "Studio", 1],
  [27, 14, "Hike", 2],
  [30, 10, "Demo", 0],
] as const;
function monthCell(index: number) {
  return 2 + Math.floor(index / 7) + " / " + ((index % 7) + 1);
}
const events = schedule.map(([d, h, title, color], i) => ({
  d,
  h,
  title,
  color,
  slot: schedule.slice(0, i).filter((e) => e[0] === d).length,
}));
export function CalendarZoom(motion: Motion) {
  const {
    value: { scale, date },
    target,
    go,
    capture,
  } = useMotion<{ scale: Scale; date: number }>(
    { scale: "Month", date: 10 },
    motion,
    (a, b) => a.scale === b.scale && a.date === b.date,
  );
  const month = scale === "Month",
    day = scale === "Day";
  const start = month ? 1 : day ? date : date - ((date - 1) % 7);
  const dates = Array.from(
    { length: month ? 30 : day ? 1 : Math.min(7, 31 - start) },
    (_, i) => start + i,
  );
  function zoom(next: Scale, date = target.date) {
    go(
      { date, scale: next },
      scales.indexOf(next) < scales.indexOf(scale) ? "zoom-out" : "zoom-in",
    );
  }
  const arrange: ViewTransitionCallback = (event, signal) => {
    for (const group of movingGroups(event)) positionAppointment(group);
    capture(event, signal);
  };
  const choose = (date: number) =>
    zoom(month ? "Week" : day ? "Month" : "Day", date);
  return (
    <section class="vt-example vt-lab vt-box vt-calendar">
      <div class="vt-bar">
        <h2>
          June{" "}
          {day ? date + ", " : month ? "" : start + "–" + dates.at(-1) + ", "}
          2026
        </h2>
        <div class="vt-picker">
          {scales.map((s) => (
            <button
              type="button"
              key={s}
              aria-pressed={target.scale === s ? "true" : "false"}
              mix={on("click", () => zoom(s))}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div class="schedule" data-scale={scale}>
        {(month ? days : dates.map((d) => days[(d - 1) % 7] + " " + d)).map(
          (label, i) => (
            <small
              key={label}
              class="weekday"
              style={{
                "--weekday": String(i + 1),
                gridArea: "1 / " + (i + (month ? 1 : 2)),
              }}
            >
              {label}
            </small>
          ),
        )}
        {!month &&
          Array.from({ length: 8 }, (_, i) => (
            <small
              class="hour"
              key={"hour-" + i}
              style={{ gridArea: i + 2 + " / 1" }}
            >
              {i + 9}:00
            </small>
          ))}
        {dates.map((d, i) => (
          <button
            type="button"
            class="date"
            aria-label={"June " + d}
            key={"date-" + d}
            data-selected={d === date ? "yes" : "no"}
            style={{
              "--weekday": String(i + 1),
              gridArea: month ? monthCell(i) : "2 / " + (i + 2) + " / -1",
            }}
            mix={on("click", () => choose(d))}
          >
            {month && <span>{d}</span>}
          </button>
        ))}
        {events.map(
          ({ d, h, title, color, slot }, i) =>
            dates.includes(d) && (
              <ViewTransition
                key={"item-" + i}
                name={"event-" + i}
                update={"vt-event vt-tone-" + color}
                enter="vt-outside"
                exit="vt-outside"
                onTransition={arrange}
              >
                <button
                  type="button"
                  class={"appointment tone-" + color}
                  title={title + " · " + h + ":00"}
                  style={{
                    "--weekday": String(d - start + 1),
                    "--slot": String(2 + slot),
                    gridArea: month
                      ? monthCell(d - 1)
                      : h - 7 + " / " + (d - start + 2),
                    marginTop: month ? 25 + slot * 16 + "px" : "2px",
                  }}
                  mix={on("click", () => choose(d))}
                >
                  {title}
                  {!month && !day && <span>{h}:00</span>}
                  {day && <time>{h}:00</time>}
                </button>
              </ViewTransition>
            ),
        )}
      </div>
    </section>
  );
}

// The desktop calendar uses the browser's normal path. On phones a month
// uses dots and a week is an agenda with side-by-side appointments.
function positionAppointment({ from, to, parts, effect }: MovingGroup) {
  const dot = Math.min(from.height, to.height) < 10;
  const agenda =
    Math.min(from.height, to.height) > 40 && from.height !== to.height;
  if (!dot && !agenda) return;
  const reverse = dot ? to.height < 10 : from.height < to.height;
  const [a, b] = reverse ? [to, from] : [from, to];
  const frames = path((t) => {
    // Fly from center to center, then grow a dot. For an agenda, make
    // vertical room before spreading horizontally across the day.
    const grow = t ** 3;
    const travel = 1 - (1 - t) ** 2;
    const width = lerp(a.width, b.width, grow);
    const height = lerp(a.height, b.height, dot ? grow : t);
    const x = dot
      ? lerp(a.x + a.width / 2, b.x + b.width / 2, travel) - width / 2
      : lerp(a.x, b.x, grow);
    const y = dot
      ? lerp(a.y + a.height / 2, b.y + b.height / 2, travel) - height / 2
      : lerp(a.y, b.y, 1 - (1 - t) ** 3);
    return {
      transform: "translate(" + x + "px," + y + "px)",
      width: width + "px",
      height: height + "px",
    };
  });
  effect.setKeyframes(reverse ? frames.reverse() : frames);
  if (!dot) return;
  const label = reverse ? parts.old : parts.new;
  label?.animate(
    { opacity: [0, 0, 1, 1], offset: [0, 0.82, 0.96, 1] },
    {
      duration: Number(effect.getComputedTiming().duration),
      fill: "both",
      direction: reverse ? "reverse" : "normal",
    },
  );
}
