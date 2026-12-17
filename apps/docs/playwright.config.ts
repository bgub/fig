import { defineConfig } from "@playwright/test";

const port = 4296;
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./e2e",
  use: { baseURL },
  webServer: {
    command: "pnpm build && pnpm serve",
    env: { PORT: String(port) },
    url: baseURL,
  },
});
