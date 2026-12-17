import type { FigNode } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { ResourcePage } from "./resource-client.tsx";
import { InspectorSidebar } from "./wire-inspector.tsx";
import { resetWireStoreForReplay } from "./wire-store.ts";

// Keep the example's data cache independent of docs navigation. The inspector
// lives outside the inspected root so its own renders never feed back into it.
export function mountStreaming(container: Element, devtools?: FigNode) {
  const appPane = document.createElement("div");
  const inspectorPane = document.createElement("aside");
  appPane.className = "fig-demo-app-pane";
  inspectorPane.className = "fig-demo-devtools-pane";
  container.replaceChildren(appPane, inspectorPane);

  resetWireStoreForReplay(0);
  const inspector = createRoot(inspectorPane, { devtools: false });
  const app = createRoot(appPane);
  inspector.render(<InspectorSidebar devtools={devtools} />);
  app.render(<ResourcePage embedded={!devtools} />);
  return () => {
    inspector.unmount();
    app.unmount();
    resetWireStoreForReplay(-1);
    container.replaceChildren();
  };
}
