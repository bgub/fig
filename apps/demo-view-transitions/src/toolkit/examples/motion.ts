import {
  transition,
  useBeforePaint,
  useId,
  useMemo,
  useState,
  type ViewTransitionCallback,
  type ViewTransitionEvent,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  enableViewTransitions,
  getViewTransitionPseudoElements,
} from "@bgub/fig-dom/view-transitions";

enableViewTransitions();

export interface Motion {
  hidden?: boolean;
  slow?: boolean;
  onTransition?(
    event: ViewTransitionEvent,
    signal: AbortSignal,
    reverse?: () => void,
  ): void;
}

export function canAnimate() {
  return (
    typeof document.startViewTransition === "function" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface Playback<T> {
  from: T;
  to: T;
  backwards: boolean;
  names: Set<string>;
}

// Controls follow target immediately. The browser is still painting value
// into its live snapshot, so don't replace that content until playback ends.
export function useMotion<T>(
  initial: T,
  options: Motion,
  equal: (a: T, b: T) => boolean = Object.is,
) {
  const [{ value, target }, setState] = useState({
    value: initial,
    target: initial,
  });
  const active = useMemo<{ playback?: Playback<T> }>(() => ({}), []);

  function reverse() {
    const playback = active.playback;
    if (!playback?.names.size) return false;
    playback.backwards = !playback.backwards;
    // Update the rate without seeking or unpausing. Include the browser's
    // group-children animations along with each named surface.
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) continue;
      const name = effect.pseudoElement?.match(
        /^::view-transition-[\w-]+\((.+)\)$/,
      )?.[1];
      if (name && playback.names.has(name))
        animation.updatePlaybackRate(playback.backwards ? -1 : 1);
    }
    setState({
      value: playback.to,
      target: playback.backwards ? playback.from : playback.to,
    });
    return true;
  }

  const capture: ViewTransitionCallback = (event, signal) => {
    const playback = active.playback;
    if (!playback) {
      // Suspense retries have no user-selected destination to reverse.
      options.onTransition?.(event, signal);
      return;
    }
    if (!playback.names.size) {
      signal.addEventListener(
        "abort",
        () => {
          if (active.playback !== playback) return;
          active.playback = undefined;
          if (playback.backwards)
            setState({ value: playback.from, target: playback.from });
        },
        { once: true },
      );
    }
    for (const surface of event.surfaces) playback.names.add(surface.name);
    options.onTransition?.(event, signal, reverse);
  };

  function go(next: T, direction = "forward") {
    if (equal(next, target)) return;
    const playback = active.playback;
    if (playback) {
      const opposite = playback.backwards ? playback.to : playback.from;
      if (equal(next, opposite) && reverse()) return;
    }

    const commit = () => setState({ value: next, target: next });
    if (!canAnimate()) {
      active.playback = undefined;
      commit();
      return;
    }
    // A third destination supersedes the old pair, including its cleanup.
    active.playback = {
      from: value,
      to: next,
      backwards: false,
      names: new Set(),
    };
    transition(commit, {
      types: options.slow ? [direction, "slow"] : [direction],
      viewTransition: "interrupt",
    });
  }

  return { value, target, go, capture, reverse };
}

// Directory and folder views share keyboard focus restoration.
export function useDrilldown(options: Motion) {
  const id = useId();
  const motion = useMotion<number | null>(null, options);
  const last = useMemo<{ index: number | null }>(() => ({ index: null }), []);
  useBeforePaint(() => {
    if (motion.value !== null) last.index = motion.value;
    if (last.index !== null)
      document
        .getElementById(id + (motion.value === null ? last.index : "-back"))
        ?.focus({ preventScroll: true });
  }, [motion.value]);
  const back = () => motion.go(null, "back");
  const escape = on("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      motion.value !== null
    )
      back();
  });
  return { ...motion, id, back, escape };
}

// Keep the pointer captured even if a swipe leaves the photo.
export function useSwipe(step: (by: number) => void, threshold: number) {
  const drag = useMemo(() => ({ x: 0, pointer: -1 }), []);
  return [
    on("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      drag.x = event.clientX;
      drag.pointer = event.pointerId;
    }),
    on("pointerup", (event) => {
      if (event.pointerId !== drag.pointer) return;
      const dx = event.clientX - drag.x;
      if (Math.abs(dx) > threshold) step(dx < 0 ? 1 : -1);
    }),
    on("lostpointercapture", () => {
      drag.pointer = -1;
    }),
  ];
}

// Advanced examples bend the paths the browser generated. Keep the native
// animation if the browser doesn't expose two measured endpoints.
function bounds(frame: ComputedKeyframe) {
  const { e: x, f: y } = new DOMMatrix(String(frame.transform));
  return {
    x,
    y,
    width: parseFloat(String(frame.width)),
    height: parseFloat(String(frame.height)),
  };
}

export interface MovingGroup {
  name: string;
  effect: KeyframeEffect;
  parts: ReturnType<typeof getViewTransitionPseudoElements>;
  from: ReturnType<typeof bounds>;
  to: ReturnType<typeof bounds>;
}

export function* movingGroups(
  event: ViewTransitionEvent,
): Generator<MovingGroup> {
  for (const surface of event.surfaces) {
    const parts = getViewTransitionPseudoElements(surface);
    const effect = parts.group.getAnimations()[0]?.effect;
    if (!(effect instanceof KeyframeEffect)) continue;
    const frames = effect.getKeyframes();
    if (frames.length !== 2 || !frames.every((f) => f.transform)) continue;
    const [from, to] = frames.map(bounds);
    if (!Number.isFinite(from.width + from.height + to.width + to.height))
      continue;
    yield { name: surface.name, parts, effect, from, to };
  }
}
export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function path(frame: (t: number) => Keyframe, steps = 30) {
  return Array.from({ length: steps + 1 }, (_, i) => frame(i / steps));
}
