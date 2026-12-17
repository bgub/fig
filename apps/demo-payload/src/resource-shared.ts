import { clientReference } from "@bgub/fig";

export const resourceRootId = "fig-resource-root";
export const likeButtonReferenceId =
  "apps/demo-payload/src/client-components.tsx#LikeButton";
export const postSlotReferenceId =
  "apps/demo-payload/src/resource-client.tsx#PostSlot";
export const stageMarkerReferenceId =
  "apps/demo-payload/src/resource-client.tsx#StageMarker";
export const weatherSlotReferenceId =
  "apps/demo-payload/src/resource-client.tsx#WeatherSlot";
export const weatherUnitToggleReferenceId =
  "apps/demo-payload/src/client-components.tsx#WeatherUnitToggle";

// Seeds the /resource-payload endpoint treats as failures, so the demo can
// exercise pre-root failure and recovery deterministically.
export const brokenResourceSeed = 500;

// Simulated local server delays (at 1x scale). These exist purely to make each
// streaming phase visible in a browser — never a performance benchmark.
export const SIMULATED_DELAYS_MS = {
  dashboard: 300,
  post: 600,
  weather: 900,
  comments: 400,
  forecast: 350,
} as const;

export type StreamStage =
  | "shell"
  | "dashboard"
  | "post"
  | "weather"
  | "comments"
  | "forecast";

export interface LikeButtonProps {
  label: string;
}

export interface WeatherUnitToggleProps {
  condition: string;
  reading: number;
  temperatureC: number;
}

export interface StageMarkerProps {
  stage: StreamStage;
  version: number | string;
}

export const LikeButtonRef = clientReference<LikeButtonProps>({
  id: likeButtonReferenceId,
});

export const WeatherUnitToggleRef = clientReference<WeatherUnitToggleProps>({
  id: weatherUnitToggleReferenceId,
});

export const StageMarkerRef = clientReference<StageMarkerProps>({
  id: stageMarkerReferenceId,
});

// The dashboard's slots: client components serialized by reference, so the
// surrounding server component streams a frame while each slot keeps reading
// its own data resource on the client.
export const PostSlotRef = clientReference({
  id: postSlotReferenceId,
});

export const WeatherSlotRef = clientReference({
  id: weatherSlotReferenceId,
});
