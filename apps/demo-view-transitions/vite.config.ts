import { readdirSync } from "node:fs";
import { fig } from "@bgub/fig-vite";
import { defineConfig } from "vite";
import { figSourceResolveAliases } from "../../scripts/lib/fig-source-aliases.ts";

export default defineConfig(({ command }) => {
  const port = Number(process.env.PORT ?? 4192);
  const useSource = command === "serve" || process.env.FIG_DEV_SOURCE === "1";

  return {
    build: {
      rollupOptions: {
        input: readdirSync(import.meta.dirname).filter((file) =>
          file.endsWith(".html"),
        ),
      },
    },
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      allowedHosts: [".test"],
    },
    preview: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      allowedHosts: [".test"],
    },
    resolve: useSource ? { alias: figSourceResolveAliases() } : undefined,
    plugins: [
      ...fig({ include: /\/apps\/demo-view-transitions\/src\/.*\.[jt]sx?$/ }),
    ],
  };
});
