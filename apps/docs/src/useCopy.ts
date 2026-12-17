import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";

export function useCopy(text: string, onFailure?: () => void) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      onFailure?.();
      setStatus("failed");
    }
  }
  return {
    status,
    mix: [on("click", copy), on("blur", () => setStatus("idle"))],
  };
}
