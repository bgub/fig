import { ensureFigDevtoolsGlobalHook, FigDevtools } from "@bgub/fig-devtools";
import { mountStreaming } from "./playground.tsx";
import { resourceRootId } from "./resource-shared.ts";

const root = document.getElementById(resourceRootId);
if (!root) throw new Error("Missing serialized-components demo root.");
mountStreaming(
  root,
  <FigDevtools
    defaultOpen={true}
    hook={ensureFigDevtoolsGlobalHook()}
    placement="sidebar"
  />,
);
document.body.dataset.figResourceDemo = "ready";
