import { useReactive, useState, ViewTransition } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./MusicPlayer.css";

const lyrics = [
  "From the window of the train",
  "I watch the daylight disappear",
  "Every town a line of gold",
  "Every mile a little clearer",
];
const secondsPerLine = 4;
const length = lyrics.length * secondsPerLine;
function play(ctx: AudioContext, offset: number) {
  // Schedule a short instrumental loop on the audio clock.
  const notes = [0, 7, 12, 16, 19, 16, 12, 7];
  for (let i = offset * 4; i < length * 4; i++) {
    const at = ctx.currentTime + i / 4 - offset;
    const tone = ctx.createOscillator(),
      gain = ctx.createGain();
    tone.frequency.value =
      164.81 * 2 ** ((notes[i % 8] + [0, -3, 5, 2][Math.floor(i / 16)]) / 12);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.09, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
    tone.connect(gain).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 1.1);
  }
}
export function MusicPlayer(motion: Motion) {
  const { value: full, target, go, capture } = useMotion(false, motion);
  const [time, seek] = useState(0);

  const [start, setStart] = useState<number | null>(null);
  const playing = start !== null;
  function toggle() {
    setStart(playing ? null : time === length ? 0 : time);
  }
  useReactive(
    (signal) => {
      if (!playing) return;
      const ctx = new AudioContext();
      void ctx.resume();
      play(ctx, start);
      const began = ctx.currentTime;
      const tick = setInterval(() => {
        const next = Math.floor(ctx.currentTime - began) + start;
        seek(Math.min(next, length));
        if (next >= length) setStart(null);
      }, 100);
      signal.addEventListener("abort", () => {
        clearInterval(tick);
        void ctx.close();
      });
    },
    [start],
  );
  useReactive(() => {
    if (motion.hidden) setStart(null);
  }, [motion.hidden]);
  const part = { update: "vt-carry", onTransition: capture };
  return (
    <section
      class="vt-example vt-lab vt-player"
      data-full={full ? "yes" : "no"}
    >
      <div class="deck">
        <ViewTransition name="deck" {...part}>
          <div class="sleeve" />
        </ViewTransition>
        <button
          class="expand"
          type="button"
          aria-label={target ? "Collapse player" : "Expand player"}
          mix={on("click", () => go(!target))}
        >
          <ViewTransition name="expand-player" {...part}>
            <span>{target ? "⌄" : "⌃"}</span>
          </ViewTransition>
        </button>
        <ViewTransition name="artwork" {...part}>
          <button
            type="button"
            aria-label="Toggle album cover"
            class="art"
            mix={on("click", () => go(!target))}
          >
            <img src="/photos/ocean.webp" alt="Ocean at dusk" />
          </button>
        </ViewTransition>
        <ViewTransition name="track" {...part}>
          <div class="track">
            <h2>Last light</h2>
            <span>Northbound</span>
          </div>
        </ViewTransition>
        {full && (
          <ViewTransition
            name="lyrics"
            enter="vt-late"
            exit="vt-late"
            onTransition={capture}
          >
            <div class="lyrics">
              {lyrics.map((line, i) => (
                <p
                  key={line}
                  data-now={
                    Math.min(
                      lyrics.length - 1,
                      Math.floor(time / secondsPerLine),
                    ) === i
                      ? "yes"
                      : "no"
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          </ViewTransition>
        )}
        <ViewTransition name="scrub" {...part}>
          <div class="scrub">
            <input
              type="range"
              aria-label="Seek"
              min="0"
              max={length}
              value={time}
              mix={on("input", (e) => {
                const t = (e.currentTarget as HTMLInputElement).valueAsNumber;
                if (playing) setStart(t);
                seek(t);
              })}
            />
            <div class="vt-row">
              <span>0:{String(time).padStart(2, "0")}</span>
              <span>0:{length}</span>
            </div>
          </div>
        </ViewTransition>
        <ViewTransition name="transport" {...part}>
          <button
            type="button"
            class="play"
            aria-label={playing ? "Pause track" : "Play track"}
            mix={on("click", toggle)}
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
              <path
                d={playing ? "M5 4h5v16H5zm9 0h5v16h-5z" : "M6 3L21 12 6 21Z"}
              />
            </svg>
          </button>
        </ViewTransition>
      </div>
    </section>
  );
}
