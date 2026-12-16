import { renderToHtml } from "@bgub/fig-server";
import { expect, it } from "vitest";
import { App } from "./App.tsx";
import { toast } from "./components/ui/toast.tsx";

it("server-renders the gallery without leaking queued notifications", async () => {
  const id = toast("Private notification");
  try {
    const html = await renderToHtml(<App />);
    expect(html).toContain('id="demo-dropdown-menu"');
    expect(html).toContain('data-slot="toaster"');
    expect(html).not.toContain("Private notification");
  } finally {
    toast.dismiss(id);
  }
});
