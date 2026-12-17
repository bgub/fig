import { tanstackStart } from "@bgub/fig-tanstack-start/plugin/vite";
import tailwind from "@tailwindcss/postcss";
import { defineConfig, type UserConfig } from "vite";
import { componentSource, generateComponents } from "./build-components.mjs";
import { generate, inputs } from "./content.mjs";

const server = { host: "127.0.0.1", port: Number(process.env.PORT ?? 4196) };
export default defineConfig(async (): Promise<UserConfig> => {
  generate();
  await generateComponents();
  return {
    plugins: [
      tanstackStart(),
      {
        name: "fig-docs",
        configureServer(server) {
          server.watcher.add([...inputs, componentSource]);
          server.watcher.on("change", (file) => {
            if (inputs.includes(file)) generate();
            if (
              file.startsWith(componentSource + "/") ||
              file.endsWith("/src/components/samples.tsx")
            )
              void generateComponents();
          });
        },
      },
    ],
    css: { postcss: { plugins: [tailwind()] } },
    server,
    preview: server,
  };
});
