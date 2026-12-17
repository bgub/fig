import { useReactive, useState } from "@bgub/fig";

export type MotionMode = "native" | "fallback" | "reduced-motion";
function readMode(preference: MediaQueryList): MotionMode {
  if (preference.matches) return "reduced-motion";
  return typeof document.startViewTransition === "function"
    ? "native"
    : "fallback";
}

export function useMotionMode() {
  const [mode, setMode] = useState<MotionMode>("native");
  useReactive((signal) => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const mode = readMode(preference);
    if (mode !== "native") setMode(mode);
    preference.addEventListener(
      "change",
      () => {
        document.activeViewTransition?.skipTransition();
        setMode(readMode(preference));
      },
      { signal },
    );
  }, []);
  return mode;
}
