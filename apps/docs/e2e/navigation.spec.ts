import { expect, test } from "@playwright/test";

test("keyboard search opens a component and a heading from different sections", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByRole("dialog", { name: "Search documentation" });
  const field = search.getByRole("searchbox");
  await page.getByRole("button", { name: "Search documentation" }).click();
  await expect(field).toBeFocused();
  await field.fill("number field");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/components\/number-field$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Number Field",
  );
  await expect(search).not.toBeVisible();

  await page.keyboard.press("/");
  await field.fill("Configure Vite and JSX");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/getting-started#configure$/);
  await expect(page.locator("#configure")).toBeInViewport();
});

test("mobile navigation follows the active section after client-side navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/components");
  const header = page.locator("body > header");
  const open = header.getByRole("button", { name: "Open navigation" });
  await open.click();
  await expect(
    page.getByRole("dialog", { name: "Choose a component" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await header.getByText("Examples", { exact: true }).click();
  await header.getByRole("link", { name: "View Transitions" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Grid to list",
  );
  await open.click();
  const menu = page.getByRole("dialog", { name: "Choose an example" });
  await menu.getByRole("link", { name: "Kanban board" }).click();
  await expect(menu).not.toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Kanban board",
  );

  await page.getByRole("link", { name: "API reference" }).click();
  await expect(page).toHaveURL(/\/concepts\/view-transitions$/);
  await open.click();
  const guides = page.getByRole("dialog", { name: "Documentation menu" });
  await expect(
    guides.getByRole("link", { name: "Getting started" }),
  ).toBeVisible();
  await page.mouse.click(3, 3);
  await expect(guides).not.toBeVisible();
});

test("the prompt stays selectable when clipboard access is denied", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await page.goto("/getting-started");
  await page.getByRole("button", { name: "Copy prompt" }).click();
  await expect(page.getByText(/Copy manually/)).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    await page.locator("#prompt-text").innerText(),
  );
});

test("search scrolls only the results and resets to the first match", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search documentation" }).click();
  const search = page.getByRole("dialog", { name: "Search documentation" });
  const field = search.getByRole("searchbox");
  const results = search.getByRole("navigation");
  await results.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await results.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(field).toBeInViewport();
  await field.fill("fig");
  await expect(results.getByRole("link").first()).toBeInViewport();
  await search.getByRole("button", { name: "Close" }).click();
  await expect(search).not.toBeVisible();
});
