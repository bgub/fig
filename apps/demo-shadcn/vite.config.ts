import tailwindcss from "@tailwindcss/vite";
import { fig } from "@bgub/fig-vite";
import { defineConfig } from "vite";
import { figSourceResolveAliases } from "../../scripts/lib/fig-source-aliases.ts";

export default defineConfig(({ command }) => {
  const port = Number(process.env.PORT ?? 4190);
  const useSource = command === "serve" || process.env.FIG_DEV_SOURCE === "1";

  return {
    server: { host: "127.0.0.1", port },
    preview: { host: "127.0.0.1", port },
    resolve: useSource ? { alias: figSourceResolveAliases() } : undefined,
    plugins: [
      ...fig({ include: /\/apps\/demo-shadcn\/src\/.*\.[jt]sx?$/ }),
      tailwindcss(),
    ],
  };
});
