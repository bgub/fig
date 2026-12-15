import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectActiveOption(control: Locator, option: Locator) {
  await expect(option).toBeVisible();
  const id = await option.getAttribute("id");
  if (!id) throw new Error("Active option needs an id");
  await expect(control).toHaveAttribute("aria-activedescendant", id);
  await expect(control).toBeFocused();
}

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const failures = violations.flatMap(({ id, helpUrl, nodes }) =>
    nodes.map(
      ({ target, failureSummary }) =>
        `${id} at ${target.join(" > ")}\n${failureSummary}\n${helpUrl}`,
    ),
  );
  expect(failures).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-fig-tanstack-start-hydrated]").waitFor();
});

test("resting widgets", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Components" })).toBeVisible();
  await audit(page);
});

test("tabs activate on arrow navigation", async ({ page }) => {
  const tabs = page.getByRole("tablist", { name: "Tabs component example" });
  await expect(tabs).toMatchAriaSnapshot(`
    - tablist "Tabs component example":
      - tab "Composition" [selected]
      - tab "Keyboard"
  `);
  await tabs.getByRole("tab", { name: "Composition" }).press("ArrowRight");
  await expect(
    tabs.getByRole("tab", { name: "Keyboard", selected: true }),
  ).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Keyboard" })).toBeVisible();
  await audit(page);
});

test("accordion moves focus before expanding", async ({ page }) => {
  const returns = page.getByRole("button", { name: /Can I return an order/ });
  await page
    .getByRole("button", { name: /How does shipping work/ })
    .press("ArrowDown");
  await expect(returns).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(returns).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("region", { name: /Can I return an order/ }),
  ).toBeVisible();
  await audit(page);
});

test("radio navigation changes the checked item", async ({ page }) => {
  const group = page.getByRole("radiogroup", { name: "Shipping speed" });
  await group
    .getByRole("radio", { name: "standard", checked: true })
    .press("ArrowRight");
  await expect(
    group.getByRole("radio", { name: "express", checked: true }),
  ).toBeFocused();
  await audit(page);
});

test("dialog has a title and restores focus", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Delete file" });
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Delete this file?" });
  // Check contrast at the end of the native entry transition.
  await expect(dialog).toHaveCSS("opacity", "1");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("popover autofocus and Escape", async ({ page }) => {
  const filters = page.getByRole("button", { name: "Filters", exact: true });
  await filters.press("Enter");
  await expect(
    page
      .getByRole("dialog", { name: "Filters" })
      .getByRole("checkbox", { name: "Only show available items" }),
  ).toBeFocused();
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(filters).toBeFocused();
});

test("tooltip describes its trigger and dismisses on Escape", async ({
  page,
}) => {
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.focus();
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect(save).toHaveAccessibleDescription("Save this document");
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(save).toBeFocused();
});

test("listbox separates focus from selection", async ({ page }) => {
  const list = page.getByRole("listbox", { name: "Favorite fruit" });
  const selected = list.getByRole("option", { selected: true });
  await list.focus();
  await page.keyboard.press("ArrowDown");
  await expectActiveOption(list, list.getByRole("option", { name: "banana" }));
  await expect(selected).toHaveText(["apple"]);
  await page.keyboard.press("Space");
  await expect(selected).toHaveText(["apple", "banana"]);
  await expect(list).toBeFocused();
  await audit(page);
});

test("toolbar skips disabled controls", async ({ page }) => {
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar.getByRole("button", { name: "Italic" })).toBeDisabled();
  await toolbar.getByRole("button", { name: "Bold" }).press("ArrowRight");
  await expect(toolbar.getByRole("button", { name: "Link" })).toBeFocused();
  await audit(page);
});

test("select keeps focus on its trigger", async ({ page }) => {
  const select = page.getByRole("combobox", { name: /^Fruit:/ });
  await select.press("Enter");
  await expect(select).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  const banana = page
    .getByRole("listbox", { name: "Fruit", exact: true })
    .getByRole("option", { name: "banana" });
  await expectActiveOption(select, banana);
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(select).toHaveText("banana");
  await expect(select).toHaveAttribute("aria-expanded", "false");
});

test("combobox keeps focus in the input while filtering", async ({ page }) => {
  const input = page.getByRole("combobox", { name: "Find a fruit" });
  await input.fill("blu");
  await input.press("ArrowDown");
  const blueberry = page
    .getByRole("listbox", { name: "Find a fruit" })
    .getByRole("option", { name: "blueberry" });
  await expectActiveOption(input, blueberry);
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("blueberry");
  await expect(input).toHaveAttribute("aria-expanded", "false");
});

test("menu toggles and submenu focus return", async ({ page }) => {
  const actions = page.getByRole("button", { name: "Actions", exact: true });
  await actions.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "rename" })).toBeFocused();
  await page.keyboard.press("s");
  const show = page.getByRole("menuitemcheckbox", { name: "Show hidden" });
  await expect(show).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(show).toBeChecked();
  await expect(
    page.getByRole("menuitemradio", { name: "Sort by name" }),
  ).toBeChecked();
  await page.getByRole("menuitem", { name: /Share/ }).press("ArrowRight");
  await expect(page.getByRole("menuitem", { name: "Email" })).toBeFocused();
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(actions).toBeFocused();
});

test("toast announcements preserve focus", async ({ page }) => {
  const region = page.getByRole("region", { name: "Notifications" });
  await expect(region).toHaveAttribute("aria-live", "polite");
  const add = page.getByRole("button", { name: "Add notification" });
  await add.press("Enter");
  await expect(region).toContainText("Notification 2");
  await expect(add).toBeFocused();
  await audit(page);
  await region.getByRole("button", { name: "Dismiss" }).last().press("Enter");
  await expect(region).not.toContainText("Notification 2");
});

test("form validation, submission and reset", async ({ page }) => {
  const email = page.getByRole("textbox", { name: "Email" });
  const hint = "Native validity and submission, wired by the field.";
  await expect(email).toHaveAccessibleDescription(hint);
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription(
    hint + " Enter a valid email address.",
  );
  await audit(page);
  await email.fill("test@example.com");
  await expect(email).toHaveAccessibleDescription(hint);

  const terms = page.getByRole("checkbox", { name: "Accept the terms" });
  const notifications = page.getByRole("switch", {
    name: "Email notifications",
  });
  const plan = page.getByRole("checkbox", { name: /Pro plan/ });
  await terms.press("Space");
  await notifications.press("Space");
  await plan.press("Space");
  await expect(plan).toBeChecked();
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.locator("[data-form-demo-result]")).toHaveText(
    "email=test@example.com terms=accepted plan=pro",
  );
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(terms).not.toBeChecked();
  await expect(notifications).toBeChecked();
  await expect(email).toHaveValue("");
});

test("slider exposes native values and honors bounds", async ({ page }) => {
  const slider = page.getByRole("slider", { name: "Volume" });
  await expect(slider).toHaveValue("50");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("51");
  await slider.press("End");
  await expect(slider).toHaveValue("100");
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
  await audit(page);
});

test("context menu supports keyboard and pointer invocation", async ({
  page,
}) => {
  const draft = page.getByRole("group", { name: "Draft" });
  await draft.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Pin draft" })).toBeFocused();
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(draft).toBeFocused();
  await draft.click({ button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "Unpin draft" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(draft).toBeFocused();
});

test("context menu repositions on repeat right-click and dismisses cleanly", async ({
  page,
}) => {
  const draft = page.getByRole("group", { name: "Draft" });
  const menu = page.getByRole("menu", { name: "Draft options" });
  const item = page.getByRole("menuitem", { name: "Pin draft" });
  await draft.scrollIntoViewIfNeeded();
  const draftBox = await draft.boundingBox();
  if (!draftBox) throw new Error("Missing Draft bounding box");

  // Open at the left side of the trigger.
  await draft.click({ button: "right", position: { x: 20, y: 16 } });
  await expect(menu).toBeVisible();
  await expect(item).toBeFocused();
  const firstBox = await menu.boundingBox();
  if (!firstBox) throw new Error("Missing initial context menu bounding box");

  // Re-right-click at a second location while already open: stays open and moves.
  const secondX = Math.max(
    Math.round(draftBox.width - 24),
    Math.round(firstBox.width + 40),
  );
  await draft.click({
    button: "right",
    position: { x: Math.min(secondX, Math.round(draftBox.width - 8)), y: 16 },
  });
  await expect(menu).toBeVisible();
  await expect(item).toBeFocused();
  await expect
    .poll(async () => (await menu.boundingBox())?.x ?? 0)
    .toBeGreaterThan(firstBox.x + 40);

  // Outside click light-dismisses the menu.
  await page.getByRole("heading", { name: "Components" }).click();
  await expect(menu).toBeHidden();

  // Tab dismisses the menu.
  await draft.click({ button: "right", position: { x: 20, y: 16 } });
  await expect(menu).toBeVisible();
  await expect(item).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
});

test("command preserves the query and reports empty results", async ({
  page,
}) => {
  const input = page.getByRole("combobox", { name: "Find a command" });
  await expect(
    page.getByRole("option", { name: "Paste selection" }),
  ).toBeDisabled();
  await input.fill("und");
  await input.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Last command" }),
  ).toHaveText("Last command: Undo edit");
  await expect(input).toHaveValue("und");
  await expect(input).toBeFocused();
  await input.fill("xyz");
  await expect(
    page.getByRole("status").filter({ hasText: "No matching commands" }),
  ).toBeVisible();
  await audit(page);
});
