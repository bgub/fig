import { useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import type {
  LikeButtonProps,
  WeatherUnitToggleProps,
} from "./resource-shared.ts";

// Interactive island decoded out of the serialized post via
// resolveClientReference. Its likes, pin toggle, and local note survive
// refreshes of the post, weather, and surrounding dashboard frame.
export function LikeButton({ label }: LikeButtonProps) {
  const [likes, setLikes] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [note, setNote] = useState("");

  return (
    <div class="frame frame-island">
      <span class="tag">client island</span>
      <div class="island-actions">
        <button
          class="island-button"
          data-like-island={label}
          mix={[on("click", () => setLikes((value) => value + 1))]}
          type="button"
        >
          Like ({likes})
        </button>
        <button
          aria-pressed={pinned}
          class="island-toggle"
          data-island-pin={label}
          data-pinned={pinned ? "true" : "false"}
          mix={[on("click", () => setPinned((value) => !value))]}
          type="button"
        >
          {pinned ? "Pinned" : "Pin"}
        </button>
      </div>
      <input
        aria-label={`Local note for ${label}`}
        class="island-input"
        data-island-note={label}
        mix={[
          on("input", (event) => {
            if (event.currentTarget instanceof HTMLInputElement) {
              setNote(event.currentTarget.value);
            }
          }),
        ]}
        placeholder="Local note (survives refresh)"
        type="text"
        value={note}
      />
    </div>
  );
}

// Interactive island inside the independent weather payload. Switching °C/°F
// persists across weather refreshes while the server supplies fresh readings.
export function WeatherUnitToggle({
  condition,
  reading,
  temperatureC,
}: WeatherUnitToggleProps) {
  const [unit, setUnit] = useState<"C" | "F">("C");
  const displayTemp =
    unit === "C"
      ? `${temperatureC}°C`
      : `${Math.round((temperatureC * 9) / 5 + 32)}°F`;

  return (
    <div class="frame frame-island weather-island">
      <span class="tag">client island</span>
      <div class="weather-island-row">
        <span class="weather-converted" data-weather-converted={unit}>
          {displayTemp}
        </span>
        <button
          class="island-toggle"
          data-unit={unit}
          data-weather-unit-toggle
          mix={[on("click", () => setUnit((u) => (u === "C" ? "F" : "C")))]}
          type="button"
        >
          Switch to °{unit === "C" ? "F" : "C"}
        </button>
      </div>
      <p class="island-hint">
        Client unit state survives reading #{reading} ({condition}).
      </p>
    </div>
  );
}
