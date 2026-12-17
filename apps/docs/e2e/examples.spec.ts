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

test("a second drag can grab a Kanban card during its move", async ({
  page,
}) => {
  await page.goto("/examples/view-transitions?demo=kanban-board");
  await page.getByRole("switch", { name: "Slow motion" }).click();
  const done = page.locator('[data-lane="2"]');
  const end = (await done.boundingBox())!;
  await page
    .getByRole("button", { name: "Move Polish icons to Doing" })
    .click();
  await page.waitForFunction(() =>
    document.documentElement.matches(":active-view-transition-type(move-card)"),
  );
  // The transition type is visible before the browser has captured either card.
  const grab = await page.evaluate(async () => {
    await document.activeViewTransition!.ready;
    const { transform } = getComputedStyle(
      document.documentElement,
      "::view-transition-group(task-0)",
    );
    const { e, f } = new DOMMatrix(transform);
    return { x: e + 40, y: f + 20 };
  });
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(end.x + 60, end.y + 90, { steps: 6 });
  await expect(page.locator(".held")).toContainText("Polish icons");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  await page.mouse.up();
  await expect(done).toContainText("Polish icons");
});

test("switching examples keeps the next sidebar link clickable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 670 });
  await page.goto("/examples/view-transitions", { waitUntil: "networkidle" });
  const sidebar = page.locator(".docs-sidebar");
  await sidebar.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const next = sidebar.getByRole("link", { name: "Music player" });
  const box = (await next.boundingBox())!;
  await sidebar.getByRole("link", { name: "Kanban board" }).click();
  await expect(page.locator("h1")).toHaveText("Kanban board");
  // Use the original coordinates so Playwright can't wait out an overlay.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator("h1")).toHaveText("Music player");
});
