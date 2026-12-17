import type { FigNode } from "@bgub/fig";
import type { Motion } from "./examples/motion.ts";
import { GridToList } from "./examples/GridToList.tsx";
import { Reorder } from "./examples/Reorder.tsx";
import { SharedElement } from "./examples/SharedElement.tsx";
import { Tabs } from "./examples/Tabs.tsx";
import { Accordion } from "./examples/Accordion.tsx";
import { ImageCarousel } from "./examples/ImageCarousel.tsx";
import { Navigation } from "./examples/Navigation.tsx";
import { ThemeSwitch } from "./examples/ThemeSwitch.tsx";
import { CalendarZoom } from "./examples/CalendarZoom.tsx";
import { KanbanBoard } from "./examples/KanbanBoard.tsx";
import { MusicPlayer } from "./examples/MusicPlayer.tsx";
import { CommandPalette } from "./examples/CommandPalette.tsx";
import { PhotoStack } from "./examples/PhotoStack.tsx";
import { SpatialNavigation } from "./examples/SpatialNavigation.tsx";
import { CodeEditor } from "./examples/CodeEditor.tsx";
import { BackGesture } from "./examples/BackGesture.tsx";
import { AsyncTransitions } from "./examples/AsyncTransitions.tsx";
import { Choreography } from "./examples/Choreography.tsx";
import type { IconName } from "./Icon.tsx";

// One stable slug drives the URL, icon, display title and source filename.
// Component.name isn't stable in production builds.
function example(
  id: IconName,
  Component: (motion: Motion) => FigNode,
  description: string,
) {
  const words = id.split("-");
  const capitalized = words.map(
    (word) => word[0].toUpperCase() + word.slice(1),
  );
  return {
    id,
    Component,
    description,
    file: capitalized.join(""),
    title: [capitalized[0], ...words.slice(1)].join(" "),
  };
}

export const sections = {
  Layout: [
    example(
      "grid-to-list",
      GridToList,
      "Switch layouts, then switch back mid-animation to retrace each path.",
    ),
    example(
      "reorder",
      Reorder,
      "Move a track up or down, or reverse the queue to watch every track change position.",
    ),
    example(
      "shared-element",
      SharedElement,
      "Open a profile and follow the photo and name from the directory to the detail view.",
    ),
  ],
  Components: [
    example(
      "tabs",
      Tabs,
      "Switch departments to slide the indicator and replace the team below.",
    ),
    example(
      "accordion",
      Accordion,
      "Expand a question to see the surrounding rows make room for the answer.",
    ),
    example(
      "image-carousel",
      ImageCarousel,
      "Swipe or use the arrows to slide between portraits in either direction.",
    ),
  ],
  Page: [
    example(
      "navigation",
      Navigation,
      "Open a folder, then go back to reverse the direction of the transition.",
    ),
    example(
      "theme-switch",
      ThemeSwitch,
      "Switch reading modes. Click again during the reveal to reverse it.",
    ),
  ],
  Advanced: [
    example(
      "calendar-zoom",
      CalendarZoom,
      "Pick a date to zoom from month to week to day. June 10 has three events to follow.",
    ),
    example(
      "kanban-board",
      KanbanBoard,
      "Drag a task to another column or use its arrow. Open a card to see the details.",
    ),
    example(
      "music-player",
      MusicPlayer,
      "Play the track, then expand the cover to follow the lyrics. Collapse it while the music plays.",
    ),
    example(
      "command-palette",
      CommandPalette,
      "Press ⌘ K or Ctrl K to search. Use the arrow keys and Enter to open a page.",
    ),
    example(
      "photo-stack",
      PhotoStack,
      "Fan out the stack, open a photo and swipe through the collection.",
    ),
    example(
      "spatial-navigation",
      SpatialNavigation,
      "Open Photography, then Landscape. Jump back several levels using the breadcrumbs.",
    ),
    example(
      "code-editor",
      CodeEditor,
      "Compare the working copy with the original. Watch the edited line move into the diff.",
    ),
    example(
      "back-gesture",
      BackGesture,
      "Drag right from the blue edge. Release early to spring back, or flick to the inbox.",
    ),
    example(
      "async-transitions",
      AsyncTransitions,
      "Open a profile. Each section appears as its data arrives through a local stream.",
    ),
    example(
      "choreography",
      Choreography,
      "Try Fan, Orbit and Mosaic in slow motion. Pick a third layout halfway through a move.",
    ),
  ],
};
const examples = Object.values(sections).flat();
export type Example = (typeof examples)[number];
export function findExample(id?: string) {
  return examples.find((item) => item.id === id) ?? examples[0];
}
