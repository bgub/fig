import { tanstackStart } from "@bgub/fig-tanstack-start/plugin/vite";
import { defineConfig } from "vite";
import { generate, inputs } from "./content.mjs";

generate();
const port = Number(process.env.PORT ?? 4196);
export default defineConfig({
  plugins: [
    tanstackStart(),
    {
      name: "fig-docs",
      configureServer(server) {
        server.watcher.add(inputs);
        server.watcher.on("change", (file) => {
          if (inputs.includes(file)) generate();
        });
      },
    },
  ],
  server: { host: "127.0.0.1", port },
  preview: { host: "127.0.0.1", port },
});
