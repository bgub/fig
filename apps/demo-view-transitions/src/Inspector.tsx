import { Glyph } from "./toolkit/Icon.tsx";
import { useMemo, useReactive, useState, useStableEvent } from "@bgub/fig";
import { on } from "@bgub/fig-dom";

// Freeze only native transition animations. Unrelated page animations keep running.
function snapshots() {
  const animations: Animation[] = [];
  const names = new Set<string>();
  let duration = 0;
  let elapsed = 0;
  for (const animation of document.getAnimations()) {
    const { effect, playState } = animation;
    if (!(effect instanceof KeyframeEffect) || playState === "idle") continue;
    const name = effect.pseudoElement?.match(
      /^::view-transition-[\w-]+\(([\w-]+)\)$/,
    )?.[1];
    const end = Number(effect.getComputedTiming().endTime);
    if (!name || !end) continue;
    if (name !== "match-element") names.add(name);
    duration = Math.max(duration, end);
    elapsed = Math.max(elapsed, Number(animation.currentTime));
    animations.push(animation);
    animation.pause();
  }
  if (!animations.length) return null;
  return {
    names: [...names].sort(),
    percent: Math.min(100, Math.round((100 * elapsed) / duration)),
    seek(percent: number) {
      for (const animation of animations)
        animation.currentTime = (duration * percent) / 100;
    },
    resume() {
      for (const animation of animations) {
        if (animation.playState === "idle") continue;
        const time = Number(animation.currentTime);
        const end = Number(animation.effect!.getComputedTiming().endTime);
        if (animation.playbackRate < 0 ? time <= 0 : time >= end)
          animation.finish();
        else animation.play();
      }
    },
  };
}

export function useInspector(enabled: boolean) {
  const [reverse, setReverse] = useState<(() => void) | null>(null);
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState<ReturnType<typeof snapshots>>(null);
  const [percent, setPercent] = useState(40);
  const [focus, setFocus] = useState("");
  const [bounds, setBounds] = useState(true);
  const active = useMemo<{ signal?: AbortSignal }>(() => ({}), []);

  function freeze(live = false) {
    const timeline = snapshots();
    if (!timeline) return;
    if (live) setPercent(timeline.percent);
    else timeline.seek(percent);
    setHeld(timeline);
    setFocus("");
  }

  const capture = useStableEvent(
    ({ signal, reverse }: { signal: AbortSignal; reverse?: () => void }) => {
      if (active.signal === signal) return;
      setReverse(reverse ? () => reverse : null);
      active.signal = signal;
      signal.addEventListener(
        "abort",
        () => {
          if (active.signal !== signal) return;
          active.signal = undefined;
          setReverse(null);
          setHeld(null);
        },
        { once: true },
      );
      // All boundaries for one native transition share a signal. Wait for
      // their onTransition handlers to install custom keyframes before seeking.
      if (enabled && open)
        queueMicrotask(() => {
          if (!signal.aborted) freeze();
        });
    },
  );

  function release() {
    held?.resume();
    setHeld(null);
  }

  const close = useStableEvent(() => {
    release();
    setOpen(false);
  });
  useReactive(
    (signal) => {
      if (!enabled) {
        close();
        return;
      }
      if (!open) return;
      function escape(e: KeyboardEvent) {
        if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
          e.preventDefault();
          close();
        }
      }
      window.addEventListener("keydown", escape, { signal, capture: true });
    },
    [enabled, open, close],
  );

  const toggle = () => {
    if (open) close();
    else {
      setOpen(true);
      freeze(true);
    }
  };
  const button = enabled && (
    <button
      type="button"
      class="tool"
      aria-pressed={open ? "true" : "false"}
      mix={on("click", toggle)}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M7 3H3v4m10-4h4v4M3 13v4h4m6 0h4v-4M8 7v6m4-6v6" />
      </svg>
      Inspect
    </button>
  );
  const panel = enabled && open && (
    <aside class="inspector" aria-label="Transition inspector">
      {bounds && held && (
        <style>{`::view-transition-group(${focus || "*"}) { outline: 1.5px dashed #e8562c !important; outline-offset:-2px; }`}</style>
      )}
      <div class="inspector-tools">
        <strong>{held ? "Paused" : "Inspect"}</strong>
        {held ? (
          <>
            <button type="button" class="tool" mix={on("click", release)}>
              Play
            </button>
            <input
              aria-label="Transition progress"
              type="range"
              min="0"
              max="100"
              value={String(percent)}
              mix={on("input", (event) => {
                const value = (event.currentTarget as HTMLInputElement)
                  .valueAsNumber;
                held.seek(value);
                setPercent(value);
              })}
            />
            <output>{percent}%</output>
            <select
              aria-label="Captured surface"
              value={focus}
              mix={on("change", (e) => {
                setFocus((e.currentTarget as HTMLSelectElement).value);
                setBounds(true);
              })}
            >
              <option value="">All surfaces</option>
              {held.names.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              class="tool"
              aria-pressed={bounds ? "true" : "false"}
              mix={on("click", () => setBounds(!bounds))}
            >
              Bounds
            </button>
          </>
        ) : (
          <span>Try a transition to freeze it, then drag the timeline.</span>
        )}
        <button
          class="tool close"
          type="button"
          aria-label="Close inspector"
          mix={on("click", close)}
        >
          <Glyph name="x" />
        </button>
      </div>
    </aside>
  );
  return { button, panel, open, capture, release, reverse };
}
