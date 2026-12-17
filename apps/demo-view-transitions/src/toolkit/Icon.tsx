const icons = {
  "calendar-zoom": "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2M8 17h2",
  "kanban-board": "M3 4h18v16H3zM8 8v7m4-7v4m4-4v9",
  "music-player": "M9 17V5l12-2v12M9 17a3 3 0 1 1-3-3h3m12 1a3 3 0 1 1-3-3h3",
  "command-palette":
    "M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3Z",
  "photo-stack": "M4 7 3 20l13 1M8 3h13v14H8zM8 13l5-5 8 8",
  "spatial-navigation":
    "M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2zM2 10h20",
  "code-editor": "M4 4h16v16H4zM12 4v16M6 9h4m-2-2v4m6 4h4",
  "back-gesture": "M8 4 2 10l6 6M2 10h12a7 7 0 0 1 7 7v3",
  "async-transitions": "M21 12a9 9 0 1 1-9-9m5 1 1 1m2 3 .5 1M12 7v5l3 2",
  choreography:
    "M12 2v5m10 5h-5m-5 10v-5M2 12h5M5 5l3 3m11-3-3 3m3 11-3-3M5 19l3-3",
  "grid-to-list": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  reverse: "M11 5 2 12l9 7V5Zm11 0-9 7 9 7V5Z",
  reorder: "M7 21V3M2 8l5-5 5 5m5-5v18m-5-5 5 5 5-5",
  "shared-element": "m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  tabs: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 9h18M10 3v6",
  accordion: "m5 9 7 7 7-7",
  "image-carousel":
    "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM4 18l6-6 4 4 3-3 4 4M17 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  navigation: "M11 4H5q-2 0-2 2v13q0 2 2 2h13q2 0 2-2v-6M13 3h8v8M21 3 10 14",
  "theme-switch":
    "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M21 14a9 9 0 0 1-11-11 9.2 9.2 0 1 0 11 11Z",
  docs: "M12 6C9 4 5 3 1 4v15q5-1 11 2 6-3 11-2V4q-5-1-11 2Zm0 0v15",
  up: "M5 19 19 5M6 5h13v13",
  eye: "M1 12Q12-4 23 12 12 28 1 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  x: "M5 5l14 14M5 19 19 5",
  copy: "M9 9h12v12H9ZM5 15H3V3h12v2",
  tick: "m3 12 6 6L21 6",
};
export type IconName = keyof typeof icons;
export function Glyph({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
