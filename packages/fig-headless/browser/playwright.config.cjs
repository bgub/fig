const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  projects: ["chromium", "firefox", "webkit"].map((browserName) => ({
    name: browserName,
    use: { browserName },
  })),
  workers: 3,
  reporter: "list",
});
