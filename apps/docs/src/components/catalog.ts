// Each row is one interactive demo. Several registry items share a demo
// when they work together, but each has its own URL and install command.
const groups = {
  "Forms & inputs": {
    button: ["button"],
    "button-group": ["button-group"],
    "checkbox-switch-radio": ["checkbox", "radio-group", "switch"],
    form: ["form", "field"],
    input: ["input", "input-group", "label", "native-select", "textarea"],
    "input-otp": ["input-otp"],
    "number-field": ["number-field"],
    "select-combobox": ["select", "combobox"],
    slider: ["slider"],
  },
  "Overlays & menus": {
    "dialog-alert-sheet": ["dialog", "alert-dialog", "sheet"],
    "popover-tooltip-hovercard": ["popover", "tooltip", "hover-card"],
    "dropdown-menu": ["dropdown-menu"],
    "context-menu": ["context-menu"],
    menubar: ["menubar"],
    command: ["command"],
  },
  Navigation: {
    "accordion-collapsible": ["accordion", "collapsible"],
    "breadcrumb-pagination": ["breadcrumb", "pagination"],
    tabs: ["tabs"],
    "toggle-group": ["toggle", "toggle-group"],
  },
  "Display & layout": {
    alert: ["alert"],
    "badge-avatar-kbd": ["badge", "avatar", "kbd", "separator"],
    card: ["card"],
    "item-empty": ["item", "empty"],
    "progress-skeleton-spinner": ["progress", "skeleton", "spinner"],
    "resizable-scroll-aspect": ["resizable", "scroll-area", "aspect-ratio"],
    table: ["table"],
    toast: ["toast", "sonner"],
  },
} as const;
function title(name: string) {
  if (name === "input-otp") return "Input OTP";
  return name
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
}
function listComponents<Name extends string>(
  group: string,
  rows: Record<string, readonly Name[]>,
) {
  return Object.entries(rows)
    .flatMap(([demo, names]) =>
      names.map((name) => ({ name, title: title(name), group, demo })),
    )
    .sort((a, b) => a.title.localeCompare(b.title));
}

export const categories = Object.entries(groups).map(([group, rows]) => ({
  group,
  items: listComponents(group, rows),
}));
export const components = categories.flatMap(({ items }) => items);
export type CatalogItem = (typeof components)[number];
export const componentByName = (name: string) =>
  components.find((item) => item.name === name);

export function matchesComponent({ name, title }: CatalogItem, term: string) {
  return name.includes(term) || title.toLowerCase().includes(term);
}

export function registryUrl(name: string) {
  return `https://fig-cn.bgub.dev/r/${name}.json`;
}
