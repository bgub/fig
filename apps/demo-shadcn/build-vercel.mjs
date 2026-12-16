import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

process.chdir(import.meta.dirname);
const output = ".vercel/output";
const handler = output + "/functions/render.func";
await rm(output, { recursive: true, force: true });
await mkdir(handler, { recursive: true });
await cp("dist/client", output + "/static", { recursive: true });
await cp("vercel/index.mjs", handler + "/index.mjs");

// Include externalized workspace dependencies in the isolated function.
const result = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["dist/server/server.js"],
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  minify: true,
  write: false,
});
// TanStack's route manifest includes absolute paths from the build host.
await writeFile(
  handler + "/app.mjs",
  result.outputFiles[0].text.replaceAll(import.meta.dirname + "/", "/"),
);
await writeFile(
  handler + "/.vc-config.json",
  JSON.stringify({
    runtime: "nodejs24.x",
    handler: "index.mjs",
    launcherType: "Nodejs",
    supportsResponseStreaming: true,
    shouldAddHelpers: false,
  }),
);
await writeFile(
  output + "/config.json",
  JSON.stringify({
    version: 3,
    routes: [
      {
        src: "/r/(.*)",
        headers: { "access-control-allow-origin": "*" },
        continue: true,
      },
      {
        src: "/assets/(.*)",
        headers: { "cache-control": "public, max-age=31536000, immutable" },
        continue: true,
      },
      { handle: "filesystem" },
      { src: "/.*", dest: "/render" },
    ],
  }),
);
