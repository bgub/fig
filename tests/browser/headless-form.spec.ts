import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { figSourceResolveAliases } from "../../scripts/lib/fig-source-aliases.ts";
import { collectBrowserErrors } from "./browser-errors.ts";

let fixture: string;

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    resolve: { alias: figSourceResolveAliases() },
    define: { __FIG_DEV__: "true", "process.env.NODE_ENV": '"development"' },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/headless-form.tsx", import.meta.url),
        ),
        name: "HeadlessFormFixture",
        formats: ["iife"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (output === undefined || !("output" in output))
    throw new Error("Missing bundle");
  const entry = output.output.find(
    (item) => item.type === "chunk" && item.isEntry,
  );
  if (entry?.type !== "chunk") throw new Error("Missing entry");
  fixture = entry.code;
});

test.beforeEach(async ({ page }) => {
  await page.setContent('<div id="fixture"></div>');
  await page.addScriptTag({ content: fixture });
});

test("decimal steps, native constraints and async field errors", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const count = page.getByRole("spinbutton", { name: "Count" });
  const save = page.getByRole("button", { name: "Save" });
  const less = page.getByRole("button", { name: "Less" });
  await page.getByRole("button", { name: "More" }).click();
  await expect(count).toHaveValue("0.3");
  await less.click();
  await expect(count).toHaveValue("0.2");
  // Stepping to min bound sets aria-disabled="true" and preserves focus on the button.
  await less.focus();
  await less.press("Enter");
  await expect(count).toHaveValue("0.1");
  await less.press("Enter");
  await expect(count).toHaveValue("0");
  await expect(less).toHaveAttribute("aria-disabled", "true");
  expect(await less.evaluate((el: HTMLButtonElement) => el.disabled)).toBe(
    false,
  );
  await expect(less).toBeFocused();
  await less.press("Enter");
  await expect(count).toHaveValue("0");
  await count.fill("");
  await save.click();
  await expect(count).toBeFocused();
  await expect(count).toHaveAttribute("aria-invalid", "true");
  await count.fill("0");
  await save.click();
  await expect(count).toHaveAccessibleDescription("Choose more than zero");
  await count.fill("0.5");
  await save.click();
  await expect(page.locator("output")).toHaveText("count=0.5");
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(count).toHaveValue("0.2");
  expect(errors()).toEqual([]);
});

test("multiple choice popups preserve focus and submit each selected value", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const fruit = page.getByRole("combobox", { name: "Fruit" });
  await fruit.press("Enter");
  await expect(page.getByRole("listbox", { name: "Fruit" })).toHaveAttribute(
    "aria-multiselectable",
    "true",
  );
  const apple = page.getByRole("option", { name: "Apple" });
  const pear = page.getByRole("option", { name: "Pear" });
  await expect(apple).toHaveAttribute("data-highlighted", "");
  await page.keyboard.press("Enter");
  await expect(apple).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(pear).toHaveAttribute("data-highlighted", "");
  await page.keyboard.press("Space");
  await expect(fruit).toBeFocused();
  await expect(page.getByRole("option", { selected: true })).toHaveCount(2);
  await page.keyboard.press("Escape");
  const tags = page.getByRole("combobox", { name: "Tags" });
  for (const query of ["re", "ri"]) {
    await tags.fill(query);
    await expect(
      page.getByRole("option", { name: query === "re" ? "red" : "ripe" }),
    ).toHaveAttribute("data-highlighted", "");
    await tags.press("Enter");
    await expect(tags).toHaveValue("");
    await expect(tags).toBeFocused();
    await expect(tags).toHaveAttribute("aria-expanded", "true");
  }
  await tags.press("Escape");
  await page.getByRole("button", { name: "Remove red" }).click();
  const save = page.getByRole("button", { name: "Save" });
  await save.click();
  await expect(page.locator("output")).toHaveText(
    "count=0.2&fruit=apple&fruit=pear&tag=ripe",
  );
  await page.getByRole("button", { name: "Reset" }).click();
  await save.click();
  await expect(page.locator("output")).toHaveText("count=0.2");
  expect(errors()).toEqual([]);
});

test("number field preserves decimal and negative typing and clears badInput", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const price = page.getByRole("spinbutton", { name: "Price" });
  await price.click();
  await price.pressSequentially("0.05");
  await expect(price).toHaveValue("0.05");
  await expect(page.locator("[data-price-value]")).toHaveText("0.05");
  // No spurious null emitted when typing "."
  await expect(page.locator("[data-price-log]")).not.toContainText("null");

  await price.selectText();
  await price.pressSequentially("1.05");
  await expect(price).toHaveValue("1.05");
  await expect(page.locator("[data-price-value]")).toHaveText("1.05");

  await price.selectText();
  await price.pressSequentially("-5");
  await expect(price).toHaveValue("-5");
  await expect(page.locator("[data-price-value]")).toHaveText("-5");

  await price.selectText();
  await price.pressSequentially("-.5");
  await expect(price).toHaveValue("-.5");
  await expect(page.locator("[data-price-value]")).toHaveText("-0.5");
  // Blur canonicalizes "-.5" to "-0.5".
  await price.blur();
  await expect(price).toHaveValue("-0.5");

  // Unparseable badInput blocks submit via native constraint validation, and setValue(null) clears it
  // both when owner had a prior number ("1e") and when owner is already null ("-").
  const bad = page.getByRole("spinbutton", { name: "Bad Input" });
  const isBadInput = () =>
    bad.evaluate((el: HTMLInputElement) => el.validity.badInput);
  await bad.click();
  await bad.pressSequentially("1e");
  await expect.poll(isBadInput).toBe(true);
  await page.getByRole("button", { name: "Submit Bad" }).click();
  await expect(bad).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("[data-bad-error]")).toBeVisible();
  await expect.poll(isBadInput).toBe(true);
  await page.getByRole("button", { name: "Clear Bad" }).click();
  await expect.poll(isBadInput).toBe(false);
  await expect(bad).toHaveValue("");

  // Now owner.current() is already null; typing "-" sets badInput while node.value is "".
  await bad.click();
  await bad.pressSequentially("-");
  await expect.poll(isBadInput).toBe(true);
  await page.getByRole("button", { name: "Clear Bad" }).click();
  await expect.poll(isBadInput).toBe(false);
  await expect(bad).toHaveValue("");
  expect(errors()).toEqual([]);
});
