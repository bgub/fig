import { expect, test } from "@playwright/test";

test("the gallery previews every registry component exactly once", async ({
  page,
  request,
}) => {
  const registry = await request.get("/r/registry.json");
  const { items }: { items: { type: string; name: string }[] } =
    await registry.json();
  const paths = items
    .filter((item) => item.type === "registry:ui")
    .map((item) => "/components/" + item.name);
  await page.goto("/components");
  const links = page.locator(
    ".cn-category .cn-tile > .cn-sample:not(:empty) + a",
  );
  await expect(links).toHaveCount(paths.length);
  const hrefs = await links.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href")),
  );
  expect(new Set(hrefs)).toEqual(new Set(paths));
});

test("the catalog links to registry source and keeps the install URL stable", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("link", { name: "Components", exact: true })
    .first()
    .click();
  await page
    .locator(".cn-tile")
    .getByRole("link", { name: "Button", exact: true })
    .click();
  await expect(page.locator("main")).toContainText(
    "https://fig.bgub.dev/r/button.json",
  );
  await page.getByRole("button", { name: "Source", exact: true }).click();
  await expect(page.locator("main")).toContainText("export function Button");
});

test("mobile visitors can filter the catalog and interact with a preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto("/components");
  await page.getByRole("button", { name: /Browse all/ }).click();
  const menu = page.getByRole("dialog", { name: "Choose a component" });
  await menu.getByLabel("Filter components").fill("dialog");
  await menu.getByRole("link", { name: "Dialog", exact: true }).click();
  await expect(menu).not.toBeVisible();
  await expect(page).toHaveURL(/\/components\/dialog$/);
  await page.locator('.cn-live [data-slot="dialog-trigger"]').first().click();
  const dialog = page.locator(".cn-live dialog[open]");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});

test("pending navigation keeps the next catalog link under the pointer", async ({
  page,
}) => {
  await page.goto("/components", { waitUntil: "networkidle" });
  const catalog = page.locator(".docs-sidebar .cn-list");
  const accordion = catalog.getByRole("link", { name: "Accordion" });
  const breadcrumb = catalog.getByRole("link", { name: "Breadcrumb" });
  await accordion.scrollIntoViewIfNeeded();
  const position = await catalog.evaluate((list) => list.scrollTop);

  // Hold the detail route open until the second click.
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/components\.[_$]name/, async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await accordion.click();
    await expect(page).toHaveURL(/\/components\/accordion$/);
    await expect(accordion).toHaveAttribute("data-transitioning");
    expect(await catalog.evaluate((list) => list.scrollTop)).toBe(position);
    await breadcrumb.click();
  } finally {
    release?.();
  }
  await expect(page.locator("h1")).toHaveText("Breadcrumb");
  await page.goto("/components/toast");
  await expect(catalog.getByRole("link", { name: "Toast" })).toBeInViewport();
});
