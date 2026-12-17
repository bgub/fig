import {
  useMemo,
  ViewTransition,
  type ViewTransitionCallback,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { canAnimate, useMotion, type Motion } from "./motion.ts";
import "./BackGesture.css";

export function BackGesture(motion: Motion) {
  const {
    value: detail,
    target,
    go,
    reverse,
    capture,
  } = useMotion(true, motion);
  const drag = useMemo(
    () => ({
      pointer: -1,
      x: 0,
      width: 0,
      last: 0,
      time: 0,
      speed: 0,
      progress: 0,
      outcome: "idle" as "idle" | "drag" | "cancel" | "complete",
      frames: [] as Animation[],
    }),
    [],
  );
  function scrub() {
    for (const a of drag.frames)
      a.currentTime =
        drag.progress * Number(a.effect!.getComputedTiming().endTime);
  }
  function settle() {
    if (!drag.frames.length) return;
    const backwards = drag.outcome === "cancel";
    if (backwards) reverse();
    const distance = backwards ? drag.progress : 1 - drag.progress;
    for (const animation of drag.frames) {
      const effect = animation.effect!;
      if (
        distance > 0 &&
        CSS.supports("animation-timing-function:linear(0, 1)")
      ) {
        const invert =
          (effect.getTiming().direction === "reverse") !== backwards;
        effect.updateTiming({ easing: spring(distance, invert) });
      }
      animation.play();
    }
    drag.outcome = "idle";
    drag.frames = [];
  }
  const follow: ViewTransitionCallback = (event, signal) => {
    capture(event, signal);
    if (drag.outcome === "idle") return;
    drag.frames = document
      .getAnimations()
      .filter(
        (a) =>
          a.effect instanceof KeyframeEffect &&
          a.effect.pseudoElement?.endsWith("(mail)") &&
          Number(a.effect.getComputedTiming().endTime) > 0,
      );
    for (const a of drag.frames) a.pause();
    scrub();
    if (drag.outcome !== "drag") settle();
    signal.addEventListener("abort", () => {
      drag.frames = [];
      drag.outcome = "idle";
    });
  };
  function release(e: PointerEvent) {
    if (drag.pointer !== e.pointerId) return;
    drag.pointer = -1;
    const velocity = e.timeStamp - drag.time < 90 ? drag.speed : 0;
    const complete =
      e.type === "pointerup" &&
      (drag.progress > 0.45 || velocity > 0.55) &&
      velocity > -0.55;
    drag.outcome = complete ? "complete" : "cancel";
    if (drag.frames.length) settle();
    else if (!canAnimate()) {
      drag.outcome = "idle";
      if (complete) go(false, "back");
    }
  }
  const gesture = [
    on("pointerdown", (e) => {
      const node = e.currentTarget as HTMLElement;
      const box = node.getBoundingClientRect();
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        !detail ||
        document.activeViewTransition ||
        e.clientX - box.left > 60
      )
        return;
      node.setPointerCapture(e.pointerId);
      Object.assign(drag, {
        pointer: e.pointerId,
        width: box.width,
        x: e.clientX,
        last: e.clientX,
        time: e.timeStamp,
        speed: 0,
        progress: 0,
        outcome: "drag",
      });
      if (canAnimate()) go(false, "back");
    }),
    on("pointermove", (e) => {
      if (e.pointerId !== drag.pointer) return;
      drag.progress = Math.max(
        0,
        Math.min(0.999, (e.clientX - drag.x) / drag.width),
      );
      drag.speed =
        (e.clientX - drag.last) / Math.max(1, e.timeStamp - drag.time);
      drag.last = e.clientX;
      drag.time = e.timeStamp;
      scrub();
    }),
    on("pointerup", release),
    on("lostpointercapture", release),
  ];
  return (
    <section class="vt-example vt-lab vt-gesture">
      <div class="vt-bar">
        <h2>Mail</h2>
        <button
          class="vt-btn"
          type="button"
          mix={on("click", () => go(!target, target ? "back" : "forward"))}
        >
          {target ? "← Inbox" : "Open message"}
        </button>
      </div>
      <div class="mail-frame" mix={gesture}>
        <ViewTransition name="mail" update="vt-swipe" onTransition={follow}>
          <div class="vt-box">
            {detail ? (
              <article>
                <small>From Maya Chen · 9:42 AM</small>
                <h2>Sunday in the mountains</h2>
                <img src="/photos/peaks.webp" alt="An alpine ridge" />
                <p>Meet at the trailhead at eight? I’ll bring coffee.</p>
              </article>
            ) : (
              <>
                <h2>Inbox</h2>
                {[
                  ["Maya Chen", "Sunday in the mountains"],
                  ["Ada Brooks", "Design review"],
                  ["Leo Silva", "Tickets for Friday"],
                ].map(([sender, item]) => (
                  <div class="letter" key={item}>
                    <small>{sender}</small>
                    {item}
                  </div>
                ))}
              </>
            )}
          </div>
        </ViewTransition>
      </div>
    </section>
  );
}

// Keep the scrubbed position, then settle with a critically damped spring.
// Reverse the curve too when the snapshot's own direction is reversed.
function spring(distance: number, invert: boolean) {
  const points = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    const x = 1 - distance * (1 - t);
    const y = t === 1 ? 1 : 1 - distance * (1 + 7 * t) * Math.exp(-7 * t);
    return invert ? 1 - y + " " + (1 - x) * 100 + "%" : y + " " + x * 100 + "%";
  });
  if (invert) points.reverse();
  return "linear(" + ["0 0%", ...points, "1 100%"].join(",") + ")";
}
