import { DISPLAY_DEMOS } from "./display-demos.tsx";
import { type DemoEntry, FORMS_DEMOS } from "./forms-demos.tsx";
import { NAVIGATION_DEMOS } from "./navigation-demos.tsx";
import { OVERLAYS_DEMOS } from "./overlays-demos.tsx";

export const ALL_DEMOS: readonly DemoEntry[] = [
  ...FORMS_DEMOS,
  ...OVERLAYS_DEMOS,
  ...NAVIGATION_DEMOS,
  ...DISPLAY_DEMOS,
];
