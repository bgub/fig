import { tanstackStart } from "@bgub/fig-tanstack-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { figSourceResolveAliases } from "../../scripts/lib/fig-source-aliases.ts";

export default defineConfig(({ command }) => {
  const port = Number(process.env.PORT ?? 4190);
  const useSource = command === "serve" || process.env.FIG_DEV_SOURCE === "1";

  return {
    server: { host: "127.0.0.1", port },
    preview: { host: "127.0.0.1", port },
    resolve: {
      alias: useSource ? figSourceResolveAliases() : undefined,
      dedupe: ["@bgub/fig", "@bgub/fig-dom", "@tanstack/router-core"],
    },
    plugins: [tanstackStart(), tailwindcss()],
  };
});
