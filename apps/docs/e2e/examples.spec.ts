import { expect, test } from "@playwright/test";

test("navigation menus stay above the sticky streaming tabs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 760 });
  await page.goto("/examples/streaming");
  await expect(page.locator("[data-dashboard-render]")).toBeVisible();
  const header = page.locator("body > header");
  const tabs = page.locator(".stream-tabs");
  const libraries = header.getByText("Libraries", { exact: true });
  await libraries.click();
  const menu = header.getByRole("navigation", { name: "Libraries" });
  const bounds = await tabs.boundingBox();
  // Hit-test the precise strip where the tabs used to cover the menu.
  const overTabs = await menu.evaluate(
    (nav, y) => {
      const { x, width } = nav.getBoundingClientRect();
      return nav.contains(document.elementFromPoint(x + width / 2, y));
    },
    bounds!.y + bounds!.height / 2,
  );
  expect(overTabs).toBe(true);
  await libraries.click();
  await page.evaluate(() => window.scrollTo(0, 450));
  await expect
    .poll(() => tabs.evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(70);
  await header.getByText("Examples", { exact: true }).click();
  await header
    .getByRole("link", { name: "View Transitions" })
    .click({ timeout: 3000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Grid to list",
  );
});

test("a streamed refresh preserves local state and shows the JSON", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/examples/streaming");
  const like = page.locator("[data-like-island]");
  await like.click();
  await page.getByRole("button", { name: "Refresh post", exact: true }).click();
  await page
    .locator('[data-wire-correlates="comments"][data-wire-trigger="refresh"]')
    .click();
  await expect(like).toHaveText("Like (1)");
  await page.locator("[data-wire-format-toggle]").click();
  const json = await page.locator("[data-wire-json]").innerText();
  expect(JSON.parse(json).tag).toBe("model");
  expect(json).toContain("First comment 1");
});

test("a shared transition URL opens the selected example and its source", async ({
  page,
}) => {
  await page.goto("/examples/view-transitions?demo=kanban-board");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Kanban board",
  );
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await expect(page.locator("#file-content")).toContainText(
    "export function KanbanBoard",
  );
});
