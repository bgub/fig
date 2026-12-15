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

for (const order of ["field-first", "number-first"] as const) {
  test(`number field blur normalization preserves submit and async blur errors (${order})`, async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    const input = page.locator(`[data-blur-input="${order}"]`);
    const next = page.locator(`[data-blur-next="${order}"]`);
    const error = page.locator(`[data-blur-error="${order}"]`);
    const output = page.locator(`[data-blur-output="${order}"]`);

    // 1a. Type 1.00, Enter (starts submit validation), Tab while pending -> resolves valid -> submits without stealing focus.
    await input.click();
    await input.pressSequentially("1.00");
    await input.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.__headlessFormTest.blurResolvers[key].length,
          order,
        ),
      )
      .toBe(1);
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    await expect(input).toHaveValue("1");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.__headlessFormTest.blurResolvers[key].length,
          order,
        ),
      )
      .toBe(2);
    await page.evaluate((key) => {
      window.__headlessFormTest.blurResolvers[key][1]!(null);
    }, order);
    await expect(output).toHaveText("1:amount=1.00");
    await expect(next).toBeFocused();

    // 1b. Type 1.00, Enter, Tab while pending -> resolves invalid -> focuses input and displays error.
    await input.click();
    await input.selectText();
    await input.pressSequentially("1.00");
    await input.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.__headlessFormTest.blurResolvers[key].length,
          order,
        ),
      )
      .toBe(3);
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    await expect(input).toHaveValue("1");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.__headlessFormTest.blurResolvers[key].length,
          order,
        ),
      )
      .toBe(4);
    await page.evaluate((key) => {
      window.__headlessFormTest.blurResolvers[key][3]!("Must be even");
    }, order);
    await expect(output).toHaveText("1:amount=1.00");
    await expect(input).toBeFocused();
    await expect(error).toHaveText("Must be even");

    // 2. Ordinary blur after typing 1.00 with async error displays the error.
    await input.selectText();
    await input.pressSequentially("2.00");
    await expect(error).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(input).toHaveValue("2");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => window.__headlessFormTest.blurResolvers[key].length,
          order,
        ),
      )
      .toBe(5);
    await page.evaluate((key) => {
      window.__headlessFormTest.blurResolvers[key][4]!("Async blur error");
    }, order);
    await expect(error).toHaveText("Async blur error");
    expect(errors()).toEqual([]);
  });
}

test("select and combobox changes cancel in-flight form validation without aborting onSubmit", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submit = page.locator("[data-selection-submit]");
  const output = page.locator("[data-selection-output]");

  // 1. Submit with ["a"], toggle "b" on multi-Select while validation is pending -> stale ["a"] is not submitted.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.getByRole("combobox", { name: "Choices" }).click();
  await page.getByRole("option", { name: "Beta" }).click();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.selectionSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.selectionResolvers[0]!(null);
  });
  await expect(output).toHaveText("0:");

  // 2. Submit again, toggle "t2" on multi-Combobox while validation is pending -> stale ["t1"] is not submitted.
  await submit.click();
  await expect(submit).toBeDisabled();
  const tags = page.getByRole("combobox", { name: "Labels" });
  await tags.click();
  await page.getByRole("option", { name: "t2" }).click();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.selectionSignals[1]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.selectionResolvers[1]!(null);
  });
  await expect(output).toHaveText("0:");

  // 3. Submit cleanly with fresh selections, and keep in-flight onSubmit alive when toggling during submitting.
  await page.evaluate(() => {
    window.__headlessFormTest.selectionSubmitAsync = true;
  });
  await submit.click();
  await page.evaluate(() => {
    window.__headlessFormTest.selectionResolvers[2]!(null);
  });
  await expect(output).toHaveText("1:fruit=a&fruit=b&tag=t1&tag=t2");
  await expect(submit).toBeDisabled();
  await tags.click();
  await page.getByRole("option", { name: "t1" }).click();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.selectionSubmitSignals[0]!.aborted,
    ),
  ).toBe(false);
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.__headlessFormTest.selectionSubmitResolvers[0]!();
  });
  await expect(submit).toBeEnabled();
  expect(errors()).toEqual([]);
});

test("synchronous form.reset races validation safely while honoring preventDefault", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submit = page.locator("[data-reset-submit]");
  const output = page.locator("[data-reset-output]");

  // 1. resolveValidation(null); form.reset() synchronously -> onSubmit is NOT called.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.__headlessFormTest.resolveResetAndReset(false);
  });
  await expect(submit).toBeEnabled();
  await expect(output).toHaveText("0:");

  // 2. Prevented reset + resolveValidation(null); form.reset() -> onSubmit IS called.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.__headlessFormTest.resolveResetAndReset(true);
  });
  await expect(output).toHaveText("1:item=initial");
  await expect(submit).toBeEnabled();

  // 3. Prevented vs uncanceled reset during async submitting.
  await page.evaluate(() => {
    window.__headlessFormTest.resetSubmitAsync = true;
  });
  await submit.click();
  await expect(output).toHaveText("2:item=initial");
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-reset-race-form]",
    )!;
    form.addEventListener("reset", (e) => e.preventDefault(), { once: true });
    form.reset();
  });
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetSubmitSignals.at(-1)!.aborted,
    ),
  ).toBe(false);

  await page.evaluate(() => {
    document.querySelector<HTMLFormElement>("[data-reset-race-form]")!.reset();
  });
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetSubmitSignals.at(-1)!.aborted,
    ),
  ).toBe(true);
  expect(errors()).toEqual([]);
});

test("external form-associated combobox and cleared controlled multi-select cancel pending validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submit = page.locator("[data-ext-submit]");
  const output = page.locator("[data-ext-output]");
  const comboInput = page.locator("[data-ext-combo-input]");

  // 1. External Combobox (form="owner" outside <form>): submit "a", type to clear during async validation -> stale "a" is NOT submitted.
  await submit.click();
  await expect(submit).toBeDisabled();
  await comboInput.click();
  await comboInput.press("Backspace");
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.extValidationSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.extValidationResolvers[0]!(null);
  });
  await expect(output).toHaveText("0:");

  // 2. Controlled multi-Select with trigger outside <form> and only hidden inputs associated via form="owner":
  // submit ["one"], change controlled value to [] during async validation -> stale "one" is NOT submitted.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.locator("[data-ext-clear-select]").click();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.extValidationSignals[1]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.extValidationResolvers[1]!(null);
  });
  await expect(output).toHaveText("0:");

  // 3. Re-select "b" and verify typing to clear during an already-running onSubmit does NOT abort onSubmit.
  await comboInput.click();
  await page.getByRole("option", { name: "Beta" }).click();
  await page.evaluate(() => {
    window.__headlessFormTest.extSubmitAsync = true;
  });
  await submit.click();
  await page.evaluate(() => {
    window.__headlessFormTest.extValidationResolvers[2]!(null);
  });
  await expect(output).toHaveText("1:extCombo=b");
  await expect(submit).toBeDisabled();
  await comboInput.click();
  await comboInput.press("Backspace");
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.extSubmitSignals[0]!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.extSubmitResolvers[0]!();
  });
  await expect(submit).toBeEnabled();
  expect(errors()).toEqual([]);
});

test("stopped resets and native reset-button clicks honor preventDefault and cancel validation accurately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const qty = page.locator("[data-reset-qty]");
  const qtyValue = page.locator("[data-reset-qty-value]");
  const submit = page.locator("[data-reset-btn-submit]");
  const resetBtn = page.locator("[data-reset-btn-reset]");
  const output = page.locator("[data-reset-btn-output]");

  // 3. Native form.addEventListener("reset", e => e.stopPropagation()): reset during validation blocks onSubmit.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-reset-btn-form]",
    )!;
    form.addEventListener("reset", (e) => e.stopPropagation(), { once: true });
    form.reset();
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(submit).toBeEnabled();
  await expect(output).toHaveText("0:");

  // 4. Fig on("reset", e => e.stopPropagation()) + resolveValidation(null); queueMicrotask(() => form.reset()) -> onSubmit NOT called.
  await page.evaluate(() => {
    window.__headlessFormTest.figStopProp = true;
  });
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.__headlessFormTest.resolveBtnValidationAndQueuedReset();
  });
  await expect(submit).toBeEnabled();
  await expect(output).toHaveText("0:");
  await page.evaluate(() => {
    window.__headlessFormTest.figStopProp = false;
  });

  // 5. Edit NumberField 1 -> 5, prevent reset via Fig on("reset", e => e.preventDefault()),
  // click native <button type="reset"> -> NumberField stays 5 and pending validation is NOT aborted.
  await qty.fill("5");
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await page.evaluate(() => {
    window.__headlessFormTest.figPreventReset = true;
  });
  await submit.click();
  await expect(submit).toBeDisabled();
  await resetBtn.click();
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("1:qty=5");
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await page.evaluate(() => {
    window.__headlessFormTest.figPreventReset = false;
  });

  // 6. Prevent reset via window.addEventListener("reset", e => e.preventDefault()) + click native <button type="reset">
  // -> NumberField stays 5 AND pending validation/submission is NOT aborted.
  await page.evaluate(() => {
    window.addEventListener("reset", (e) => e.preventDefault(), { once: true });
  });
  await submit.click();
  await expect(submit).toBeDisabled();
  await resetBtn.click();
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("2:qty=5");
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");

  // Also verify in-flight onSubmit is NOT aborted by a window-prevented <button type="reset"> click.
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnSubmitAsync = true;
    window.addEventListener("reset", (e) => e.preventDefault(), { once: true });
  });
  await submit.click();
  await expect(output).toHaveText("3:qty=5");
  await expect(submit).toBeDisabled();
  await resetBtn.click();
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSubmitSignals.at(-1)!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnSubmitResolvers.pop()!();
    window.__headlessFormTest.resetBtnSubmitAsync = false;
  });
  await expect(submit).toBeEnabled();

  // 7a. Unprevented <button type="reset"> click (without stopPropagation) -> NumberField resets to 1 & validation canceled.
  await submit.click();
  await expect(submit).toBeDisabled();
  await resetBtn.click();
  await expect(qty).toHaveValue("1");
  await expect(qtyValue).toHaveText("1");
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("3:qty=5");

  // 7b. Unprevented <button type="reset"> click WITH native stopPropagation -> NumberField resets to 1 & validation canceled.
  await qty.fill("5");
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-reset-btn-form]",
    )!;
    form.addEventListener("reset", (e) => e.stopPropagation(), { once: true });
  });
  await resetBtn.click();
  await expect(qty).toHaveValue("1");
  await expect(qtyValue).toHaveText("1");
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("3:qty=5");

  // 7c. Unprevented <button type="reset"> click WITH Fig on("reset", stopPropagation) -> NumberField resets to 1 & validation canceled.
  await qty.fill("5");
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await page.evaluate(() => {
    window.__headlessFormTest.figStopProp = true;
  });
  await submit.click();
  await expect(submit).toBeDisabled();
  await resetBtn.click();
  await expect(qty).toHaveValue("1");
  await expect(qtyValue).toHaveText("1");
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
    window.__headlessFormTest.figStopProp = false;
  });
  await expect(output).toHaveText("3:qty=5");
  expect(errors()).toEqual([]);
});

test("adding first selection to empty external Select or Multi-Combobox cancels stale validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submit = page.locator("[data-empty-ext-submit]");
  const output = page.locator("[data-empty-ext-output]");

  // 1. Empty external multi-Select -> select first item during async validation -> stale empty submission canceled.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.locator("[data-empty-ext-select-trigger]").click();
  await page.locator("[data-empty-ext-opt-one]").click();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.emptyExtSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.emptyExtResolvers[0]!(null);
  });
  await expect(output).toHaveText("0:");

  // 2. Empty external multi-Combobox -> select first item during async validation -> stale submission canceled.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.locator("[data-empty-ext-combo-input]").click();
  await page.locator("[data-empty-ext-opt-t1]").click();
  await expect(submit).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.emptyExtSignals[1]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.emptyExtResolvers[1]!(null);
  });
  await expect(output).toHaveText("0:");
  expect(errors()).toEqual([]);
});

test("deferred resets do not overwrite post-reset clicks, max-bound steps, or synchronous edits", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const count = page.getByRole("spinbutton", { name: "Count" });
  const countValue = page.locator("[data-main-count-value]");
  const more = page.getByRole("button", { name: "More" });
  const reset = page.getByRole("button", { name: "Reset" });

  // 1. Reset button click handler scheduling setTimeout(() => more.click(), 0) keeps 0.3.
  await count.fill("0.5");
  await expect(countValue).toHaveText("0.5");
  await page.evaluate(() => {
    const resetBtn = document.querySelector<HTMLButtonElement>(
      '[data-main-form] button[type="reset"]',
    )!;
    const moreBtn = [
      ...document.querySelectorAll<HTMLButtonElement>(
        "[data-main-form] button",
      ),
    ].find((button) => button.textContent === "More")!;
    resetBtn.addEventListener(
      "click",
      () => {
        setTimeout(() => moreBtn.click(), 0);
      },
      { once: true },
    );
  });
  await reset.click();
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");
  // Wait a couple ticks to ensure no deferred reset reverts 0.3 back to 0.2.
  await page.waitForTimeout(50);
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");

  // 2. Same when Count was at max (1) so More was aria-disabled="true" before reset.
  await count.fill("1");
  await expect(more).toHaveAttribute("aria-disabled", "true");
  await page.evaluate(() => {
    const resetBtn = document.querySelector<HTMLButtonElement>(
      '[data-main-form] button[type="reset"]',
    )!;
    const moreBtn = [
      ...document.querySelectorAll<HTMLButtonElement>(
        "[data-main-form] button",
      ),
    ].find((button) => button.textContent === "More")!;
    resetBtn.addEventListener(
      "click",
      () => {
        setTimeout(() => moreBtn.click(), 0);
      },
      { once: true },
    );
  });
  await reset.click();
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");
  await expect(more).not.toHaveAttribute("aria-disabled", "true");
  await page.waitForTimeout(50);
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");

  // 3. Synchronous edit immediately after form.reset() keeps 0.3.
  await count.fill("0.5");
  await expect(countValue).toHaveText("0.5");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    form.reset();
    window.__headlessFormTest.setMainCountValue(0.3);
  });
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");
  await page.waitForTimeout(50);
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");
  expect(errors()).toEqual([]);
});

test("immediate form.reset() followed by form.requestSubmit() omits cleared selections", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const fruit = page.getByRole("combobox", { name: "Fruit" });
  await fruit.click();
  await page.getByRole("option", { name: "Apple" }).click();
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    form.reset();
    form.requestSubmit();
  });
  await expect(page.locator("output")).toHaveText("count=0.2");
  expect(errors()).toEqual([]);
});

test("prevented resets do not suppress earlier unprevented resets or pending onChange validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const count = page.getByRole("spinbutton", { name: "Count" });
  const save = page.getByRole("button", { name: "Save" });
  const countError = page.locator("[data-main-count-error]");

  // 1. Expose error on Count "0", then synchronously reset twice preventing only the 2nd reset.
  await count.fill("0");
  await save.click();
  await expect(count).toHaveAttribute("aria-invalid", "true");
  await expect(countError).toHaveText("Choose more than zero");

  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    form.reset();
    form.addEventListener("reset", (e) => e.preventDefault(), { once: true });
    form.reset();
  });
  await expect(count).toHaveValue("0.2");
  await expect(count).not.toHaveAttribute("aria-invalid", "true");
  await expect(countError).toHaveCount(0);

  // 2. Prevented reset during a pending onChange check does not suppress Field validation.
  const liveInput = page.locator("[data-onchange-reset-input]");
  const liveError = page.locator("[data-onchange-reset-error]");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-onchange-reset-form]",
    )!;
    const input = document.querySelector<HTMLInputElement>(
      "[data-onchange-reset-input]",
    )!;
    input.value = "bad";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    form.addEventListener("reset", (e) => e.preventDefault(), { once: true });
    form.reset();
  });
  await expect(liveInput).toHaveValue("bad");
  await expect(liveInput).toHaveAttribute("aria-invalid", "true");
  await expect(liveError).toHaveText("Bad value");
  expect(errors()).toEqual([]);
});

test("form reset listener dynamically registering window reset preventer preserves edits and validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const qty = page.locator("[data-reset-qty]");
  const qtyValue = page.locator("[data-reset-qty-value]");
  const submit = page.locator("[data-reset-btn-submit]");
  const resetBtn = page.locator("[data-reset-btn-reset]");
  const output = page.locator("[data-reset-btn-output]");

  // 1. Native <button type="reset"> click with dynamically registered window preventer during dispatch.
  await qty.fill("5");
  await expect(qtyValue).toHaveText("5");
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-reset-btn-form]",
    )!;
    form.addEventListener(
      "reset",
      () => {
        window.addEventListener("reset", (e) => e.preventDefault(), {
          once: true,
        });
      },
      { once: true },
    );
  });
  await resetBtn.click();
  await page.waitForTimeout(50);
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("1:qty=5");
  await expect(submit).toBeEnabled();

  // 2. Programmatic form.reset() with dynamically registered window preventer during dispatch.
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-reset-btn-form]",
    )!;
    form.addEventListener(
      "reset",
      () => {
        window.addEventListener("reset", (e) => e.preventDefault(), {
          once: true,
        });
      },
      { once: true },
    );
    form.reset();
  });
  await expect(qty).toHaveValue("5");
  await expect(qtyValue).toHaveText("5");
  await expect(submit).toBeDisabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.resetBtnSignals.at(-1)!.aborted,
    ),
  ).toBe(false);
  await page.evaluate(() => {
    window.__headlessFormTest.resetBtnResolvers.pop()!(null);
  });
  await expect(output).toHaveText("2:qty=5");
  await expect(submit).toBeEnabled();
  expect(errors()).toEqual([]);
});

test("delayed microtask form.reset after validation never lets onSubmit start after reset completes", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submit = page.locator("[data-reset-submit]");
  const item = page.getByLabel("Race Item");

  for (const ticks of [0, 1, 2, 3]) {
    await item.fill(`edited-${ticks}`);
    await page.evaluate(() => {
      window.__headlessFormTest.resetRaceEvents.length = 0;
    });
    await submit.click();
    await expect(submit).toBeDisabled();
    await page.evaluate(
      (n) => window.__headlessFormTest.resolveResetAfterTicks(n),
      ticks,
    );
    await expect(submit).toBeEnabled();
    await page.waitForTimeout(20);
    const events = await page.evaluate(() => [
      ...window.__headlessFormTest.resetRaceEvents,
    ]);
    const submitIdx = events.findIndex((entry) => entry.startsWith("submit:"));
    const resetIdx = events.indexOf("reset-start");
    expect(resetIdx).toBeGreaterThanOrEqual(0);
    if (submitIdx !== -1) {
      expect(submitIdx).toBeLessThan(resetIdx);
    }
    if (ticks <= 1) {
      expect(submitIdx).toBe(-1);
    }
  }
  expect(errors()).toEqual([]);
});

test("immediate post-reset Select and Combobox edits drop cleared selections", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const fruit = page.getByRole("combobox", { name: "Fruit" });
  const tags = page.locator("[data-main-tag-input]");
  const output = page.locator("output");

  // 1. Multi-Select: select Apple, then synchronously reset, select Pear, and submit -> ONLY Pear submits.
  await fruit.click();
  await page.locator("[data-main-fruit-apple]").click();
  await expect(page.locator("[data-main-fruit-apple]")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    const pear = document.querySelector<HTMLElement>("[data-main-fruit-pear]")!;
    form.reset();
    pear.click();
    form.requestSubmit();
  });
  await expect(output).toHaveText("count=0.2&fruit=pear");
  await page.keyboard.press("Escape");

  // 2. Multi-Combobox: select red, then synchronously reset and type -> previous tag red is NOT retained.
  await tags.fill("re");
  await page.locator('[data-main-tag="red"]').click();
  await expect(page.getByRole("button", { name: "Remove red" })).toBeVisible();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    const input = document.querySelector<HTMLInputElement>(
      "[data-main-tag-input]",
    )!;
    form.reset();
    input.value = "ri";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await expect(tags).toHaveValue("ri");
  await expect(page.getByRole("button", { name: "Remove red" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(output).toHaveText("count=0.2");
  expect(errors()).toEqual([]);
});

test("synchronous form.reset followed by NumberField setValue submits and validates the new value", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const count = page.getByRole("spinbutton", { name: "Count" });
  const countValue = page.locator("[data-main-count-value]");
  const countError = page.locator("[data-main-count-error]");
  const output = page.locator("output");

  // 1. Edit default 0.2 -> 0.8, then form.reset(); count.setValue(0.3); form.requestSubmit() -> submits 0.3.
  await count.fill("0.8");
  await expect(countValue).toHaveText("0.8");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    form.reset();
    window.__headlessFormTest.setMainCountValue(0.3);
    form.requestSubmit();
  });
  await expect(count).toHaveValue("0.3");
  await expect(countValue).toHaveText("0.3");
  await expect(output).toHaveText("count=0.3");

  // 2. Edit -> 0.8, then form.reset(); count.setValue(0); form.requestSubmit() -> caught by zero-value validation.
  await count.fill("0.8");
  await expect(countValue).toHaveText("0.8");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("[data-main-form]")!;
    form.reset();
    window.__headlessFormTest.setMainCountValue(0);
    form.requestSubmit();
  });
  await expect(count).toHaveValue("0");
  await expect(countValue).toHaveText("0");
  await expect(count).toHaveAttribute("aria-invalid", "true");
  await expect(countError).toHaveText("Choose more than zero");
  await expect(output).toHaveText("count=0.3");
  expect(errors()).toEqual([]);
});

test("first selection cancels validation on Form B when trigger/input belongs to Form A", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submitB = page.locator("[data-split-form-b-submit]");
  const outputB = page.locator("[data-split-form-b-output]");

  // 1. Select trigger is inside Form A; hidden inputs target Form B -> first selection aborts Form B validation.
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.locator("[data-split-select-trigger]").click();
  await page.locator("[data-split-select-opt-one]").click();
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitFormBSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.splitFormBResolvers[0]!(null);
  });
  await expect(outputB).toHaveText("0:");

  // 2. Combobox input is inside Form A; hidden inputs target Form B -> first selection aborts Form B validation.
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.locator("[data-split-combo-input]").click();
  await page.locator("[data-split-combo-opt-t1]").click();
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitFormBSignals[1]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.splitFormBResolvers[1]!(null);
  });
  await expect(outputB).toHaveText("0:");

  // 3. Subsequent Form B submission includes both mounted hidden inputs cleanly.
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.evaluate(() => {
    window.__headlessFormTest.splitFormBResolvers[2]!(null);
  });
  await expect(outputB).toHaveText("1:splitSelect=one&splitTag=t1");

  // 4. Resetting Form A while Form B is validating aborts Form B so stale splitSelect/splitTag are never submitted.
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.evaluate(() => {
    document.querySelector<HTMLFormElement>("[data-split-form-a]")!.reset();
  });
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitFormBSignals[3]!.aborted,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    window.__headlessFormTest.splitFormBResolvers[3]!(null);
  });
  await expect(outputB).toHaveText("1:splitSelect=one&splitTag=t1");

  // 5. Resolving Form B validation then resetting Form A a microtask later still aborts Form B before onSubmit.
  await page.locator("[data-split-select-trigger]").click();
  await page.locator("[data-split-select-opt-one]").click();
  await page.locator("[data-split-combo-input]").click();
  await page.locator("[data-split-combo-opt-t1]").click();
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.evaluate(async () => {
    window.__headlessFormTest.splitFormBResolvers[4]!(null);
    await Promise.resolve();
    document.querySelector<HTMLFormElement>("[data-split-form-a]")!.reset();
  });
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitFormBSignals[4]!.aborted,
    ),
  ).toBe(true);
  await page.waitForTimeout(30);
  await expect(outputB).toHaveText("1:splitSelect=one&splitTag=t1");

  // 6. Synchronous formA.reset() followed immediately by formB.requestSubmit(skipValidationButton) submits empty.
  await page.locator("[data-split-select-trigger]").click();
  await page.locator("[data-split-select-opt-one]").click();
  await page.locator("[data-split-combo-input]").click();
  await page.locator("[data-split-combo-opt-t1]").click();
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-split-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-split-form-b]",
    )!;
    const skipButton = document.querySelector<HTMLButtonElement>(
      "[data-split-form-b-skip]",
    )!;
    formA.reset();
    formB.requestSubmit(skipButton);
  });
  await expect(outputB).toHaveText("2:");
  expect(errors()).toEqual([]);
});

test("immediate submission after remove() and select() reflects synchronous hidden-input updates", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const output = page.locator("[data-immediate-remove-output]");

  // 1. Without reset: remove() followed synchronously by form.requestSubmit() omits removed defaults.
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-immediate-remove-form]",
    )!;
    window.__headlessFormTest.removeImmediateFruit("apple");
    window.__headlessFormTest.removeImmediateTag("red");
    form.requestSubmit();
  });
  await expect(output).toHaveText("1:");

  // 2. With reset: form.reset(); remove(); form.requestSubmit() omits removed defaults.
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-immediate-remove-form]",
    )!;
    form.reset();
    window.__headlessFormTest.removeImmediateFruit("apple");
    window.__headlessFormTest.removeImmediateTag("red");
    form.requestSubmit();
  });
  await expect(output).toHaveText("2:");

  // 3. Without reset: option click followed synchronously by form.requestSubmit() includes newly selected values.
  await page.locator("[data-immediate-fruit-trigger]").click();
  await page.locator("[data-immediate-tag-input]").click();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-immediate-remove-form]",
    )!;
    document.querySelector<HTMLElement>("[data-immediate-fruit-pear]")!.click();
    document.querySelector<HTMLElement>("[data-immediate-tag-ripe]")!.click();
    form.requestSubmit();
  });
  await expect(output).toHaveText("3:fruit=pear&tag=ripe");
  expect(errors()).toEqual([]);
});

test("form.reset() inside formdata cancels submission on forms without validators", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const input = page.locator("[data-formdata-reset-input]");
  const output = page.locator("[data-formdata-reset-output]");

  // 1. Unprevented form.reset() inside formdata cancels submission and resets the input.
  await input.fill("edited");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-formdata-reset-form]",
    )!;
    form.addEventListener("formdata", () => form.reset(), { once: true });
    form.requestSubmit();
  });
  await expect(input).toHaveValue("initial");
  await page.waitForTimeout(30);
  await expect(output).toHaveText("0:");

  // 2. Prevented form.reset() inside formdata allows submission to proceed.
  await input.fill("edited");
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-formdata-reset-form]",
    )!;
    form.addEventListener(
      "formdata",
      () => {
        form.addEventListener("reset", (event) => event.preventDefault(), {
          once: true,
        });
        form.reset();
      },
      { once: true },
    );
    form.requestSubmit();
  });
  await expect(output).toHaveText("1:item=edited");
  expect(errors()).toEqual([]);
});

test("edits and selection removals inside formdata cancel stale submissions", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const input = page.locator("[data-formdata-edit-input]");
  const output = page.locator("[data-formdata-edit-output]");

  // 1. Mutating an empty required input and dispatching input inside formdata cancels stale item= submission.
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-formdata-edit-form]",
    )!;
    const field = document.querySelector<HTMLInputElement>(
      "[data-formdata-edit-input]",
    )!;
    form.addEventListener(
      "formdata",
      () => {
        field.value = "valid";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      },
      { once: true },
    );
    form.requestSubmit();
  });
  await expect(input).toHaveValue("valid");
  await page.waitForTimeout(30);
  await expect(output).toHaveText("0:");

  // 2. Removing a selection inside formdata cancels stale fruit=apple submission (including formnovalidate).
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(
      "[data-formdata-edit-form]",
    )!;
    const skip = document.querySelector<HTMLButtonElement>(
      "[data-formdata-edit-skip]",
    )!;
    form.addEventListener(
      "formdata",
      () => {
        window.__headlessFormTest.removeFormDataFruit("apple");
      },
      { once: true },
    );
    form.requestSubmit(skip);
  });
  await page.waitForTimeout(30);
  await expect(output).toHaveText("0:");

  // 3. Clean submit after those edits submits the current state cleanly.
  await page.locator("[data-formdata-edit-submit]").click();
  await expect(output).toHaveText("1:item=valid");
  expect(errors()).toEqual([]);
});

test("split-owner Combobox reset followed immediately by input commits Form B and aborts queued validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submitB = page.locator("[data-split-form-b-submit]");
  const outputB = page.locator("[data-split-form-b-output]");
  const comboInput = page.locator("[data-split-combo-input]");

  // 1. Select t1, then synchronously formA.reset() + input + formB.requestSubmit(skip) -> submits empty.
  await comboInput.click();
  await page.locator("[data-split-combo-opt-t1]").click();
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-split-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-split-form-b]",
    )!;
    const skipB = document.querySelector<HTMLButtonElement>(
      "[data-split-form-b-skip]",
    )!;
    const input = document.querySelector<HTMLInputElement>(
      "[data-split-combo-input]",
    )!;
    formA.reset();
    input.value = "x";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    formB.requestSubmit(skipB);
  });
  await expect(comboInput).toHaveValue("x");
  await expect(outputB).toHaveText("1:");

  // 2. Select t1, start Form B validation, resolve + microtask + formA.reset() + input -> aborts without onSubmit.
  await comboInput.fill("");
  await comboInput.click();
  await page.locator("[data-split-combo-opt-t1]").click();
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.evaluate(async () => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-split-form-a]",
    )!;
    const input = document.querySelector<HTMLInputElement>(
      "[data-split-combo-input]",
    )!;
    window.__headlessFormTest.splitFormBResolvers[0]!(null);
    await Promise.resolve();
    formA.reset();
    input.value = "y";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitFormBSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.waitForTimeout(30);
  await expect(outputB).toHaveText("1:");
  expect(errors()).toEqual([]);
});

test("split-owner Combobox with defaultValue restores Form B after removal on immediate submit and queued validation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const submitB = page.locator("[data-split-default-submit]");
  const outputB = page.locator("[data-split-default-output]");

  // 1. Remove default "red" (unmounting Form B hidden input), then formA.reset() + immediate submit B -> submits tag=red.
  await page.evaluate(() => {
    window.__headlessFormTest.removeSplitDefaultTag("red");
  });
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-split-default-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-split-default-form-b]",
    )!;
    const skipB = document.querySelector<HTMLButtonElement>(
      "[data-split-default-skip]",
    )!;
    formA.reset();
    formB.requestSubmit(skipB);
  });
  await expect(outputB).toHaveText("1:tag=red");

  // 2. Remove default "red", start Form B validation, resolve + microtask + formA.reset() -> aborts without onSubmit.
  await page.evaluate(() => {
    window.__headlessFormTest.removeSplitDefaultTag("red");
  });
  await submitB.click();
  await expect(submitB).toBeDisabled();
  await page.evaluate(async () => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-split-default-form-a]",
    )!;
    window.__headlessFormTest.splitDefaultResolvers[0]!(null);
    await Promise.resolve();
    formA.reset();
  });
  await expect(submitB).toBeEnabled();
  expect(
    await page.evaluate(
      () => window.__headlessFormTest.splitDefaultSignals[0]!.aborted,
    ),
  ).toBe(true);
  await page.waitForTimeout(30);
  await expect(outputB).toHaveText("1:tag=red");
  expect(errors()).toEqual([]);
});

test("single-select Combobox autosave submits empty tag on first real keystroke", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const input = page.locator("[data-autosave-input]");
  const output = page.locator("[data-autosave-output]");

  await input.click();
  await input.press("Backspace");
  await expect(input).toHaveValue("Re");
  await expect(output).toHaveText("1:tag=");

  await input.pressSequentially("a");
  await expect(input).toHaveValue("Rea");
  await expect(output).toHaveText("2:tag=");
  expect(errors()).toEqual([]);
});

for (const mode of ["uncontrolled", "controlled"] as const) {
  test(`mix={[combo.input(), field.control()]} triggers Field onChange validation on first edit (${mode})`, async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    const input = page.locator(`[data-combo-field-input="${mode}"]`);
    const error = page.locator(`[data-combo-field-error="${mode}"]`);

    await expect(input).toHaveValue("Red");
    await expect(error).toHaveCount(0);

    await input.click();
    await input.press("Backspace");
    await expect(input).toHaveValue("Re");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(error).toHaveText("Invalid: Re");
    expect(errors()).toEqual([]);
  });
}

test("unrelated form reset does not delay an independent form submission or drop its submitter", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-indep-form-b-output]");

  // 1. Unprevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-indep-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-indep-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-indep-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-indep-form-b-submit]",
    )!;
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("1:note=before&intent=save");

  // 2. Prevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-indep-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-indep-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-indep-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-indep-form-b-submit]",
    )!;
    inputB.value = "before-prevented";
    buttonB.disabled = false;
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  expect(errors()).toEqual([]);
});

test("reassigned Field and selection triggers release former form owner immediately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-reassigned-form-b-output]");

  await expect(page.locator("[data-reassigned-field]")).toHaveAttribute(
    "form",
    "reassigned-b",
  );
  await page.locator("[data-reassigned-move]").click();
  await expect(page.locator("[data-reassigned-field]")).toHaveAttribute(
    "form",
    "reassigned-a",
  );
  await expect(page.locator("[data-reassigned-select]")).toHaveAttribute(
    "form",
    "reassigned-a",
  );
  await expect(page.locator("[data-reassigned-combo]")).toHaveAttribute(
    "form",
    "reassigned-a",
  );

  // 1. Unprevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-reassigned-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-reassigned-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-reassigned-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-reassigned-form-b-submit]",
    )!;
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("1:note=before&intent=save");

  // 2. Prevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-reassigned-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-reassigned-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-reassigned-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-reassigned-form-b-submit]",
    )!;
    inputB.value = "before-prevented";
    buttonB.disabled = false;
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  expect(errors()).toEqual([]);
});

test("keyed visible Select and Combobox controls moved from form B to form A release form B immediately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-keyed-form-b-output]");

  await expect(page.locator("[data-keyed-select]")).toHaveAttribute(
    "form",
    "keyed-b",
  );
  await expect(page.locator("[data-keyed-combo]")).toHaveAttribute(
    "form",
    "keyed-b",
  );
  await page.locator("[data-keyed-move]").click();
  await expect(page.locator("[data-keyed-select]")).toHaveAttribute(
    "form",
    "keyed-a",
  );
  await expect(page.locator("[data-keyed-combo]")).toHaveAttribute(
    "form",
    "keyed-a",
  );

  // 1. Unprevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-keyed-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-keyed-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-keyed-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-keyed-form-b-submit]",
    )!;
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("1:note=before&intent=save");

  // 2. Prevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-keyed-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-keyed-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-keyed-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-keyed-form-b-submit]",
    )!;
    inputB.value = "before-prevented";
    buttonB.disabled = false;
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  expect(errors()).toEqual([]);
});

test("removed defaultValue hidden inputs keep Form B retained when only visible Select and Combobox controls move to Form A", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-kept-form-b-output]");

  await expect(page.locator("[data-kept-select]")).toHaveAttribute(
    "form",
    "kept-b",
  );
  await expect(page.locator("[data-kept-combo]")).toHaveAttribute(
    "form",
    "kept-b",
  );

  // 1. Remove "red" while both visible controls and hidden inputs are on Form B.
  await page.locator("[data-kept-remove]").click();
  // 2. Move ONLY the visible controls from Form B to Form A.
  await page.locator("[data-kept-move]").click();
  await expect(page.locator("[data-kept-select]")).toHaveAttribute(
    "form",
    "kept-a",
  );
  await expect(page.locator("[data-kept-combo]")).toHaveAttribute(
    "form",
    "kept-a",
  );

  // 3. Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits red for both.
  await page.evaluate(() => {
    const formA =
      document.querySelector<HTMLFormElement>("[data-kept-form-a]")!;
    const formB =
      document.querySelector<HTMLFormElement>("[data-kept-form-b]")!;
    formA.reset();
    formB.requestSubmit();
  });
  await expect(outputB).toHaveText("1:fruit=red&tag=red");
  expect(errors()).toEqual([]);
});

test("removed default hidden inputs keep Form B retained after reassigning a remaining hidden input to Form A", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);

  for (const mode of ["inplace", "keyed"] as const) {
    const outputB = page.locator(`[data-partial-form-b-output="${mode}"]`);

    await expect(
      page.locator(`[data-partial-select-hidden="${mode}-blue"]`),
    ).toHaveAttribute("form", `partial-${mode}-b`);
    await expect(
      page.locator(`[data-partial-combo-hidden="${mode}-blue"]`),
    ).toHaveAttribute("form", `partial-${mode}-b`);

    // 1. Remove "red" while both hidden inputs belong to Form B.
    await page.locator(`[data-partial-remove="${mode}"]`).click();
    await expect(
      page.locator(`[data-partial-select-hidden="${mode}-red"]`),
    ).toHaveCount(0);
    await expect(
      page.locator(`[data-partial-combo-hidden="${mode}-red"]`),
    ).toHaveCount(0);

    // 2. Reassign remaining "blue" hidden input from Form B to Form A.
    await page.locator(`[data-partial-move="${mode}"]`).click();
    await expect(
      page.locator(`[data-partial-select-hidden="${mode}-blue"]`),
    ).toHaveAttribute("form", `partial-${mode}-a`);
    await expect(
      page.locator(`[data-partial-combo-hidden="${mode}-blue"]`),
    ).toHaveAttribute("form", `partial-${mode}-a`);

    // 3. Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits red.
    await page.evaluate((currentMode) => {
      const formA = document.querySelector<HTMLFormElement>(
        `[data-partial-form-a="${currentMode}"]`,
      )!;
      const formB = document.querySelector<HTMLFormElement>(
        `[data-partial-form-b="${currentMode}"]`,
      )!;
      formA.reset();
      formB.requestSubmit();
    }, mode);
    await expect(outputB).toHaveText("1:fruit=red&tag=red");
  }
  expect(errors()).toEqual([]);
});

test("keyed sole selected hidden inputs moved from Form B to Form A release Form B immediately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);

  for (const mode of ["default", "non-default"] as const) {
    const outputB = page.locator(`[data-kh-form-b-output="${mode}"]`);

    if (mode === "non-default") {
      await page.locator(`[data-kh-select-trigger="${mode}"]`).click();
      await page.locator(`[data-kh-select-red="${mode}"]`).click();
      await page.locator(`[data-kh-combo-input="${mode}"]`).click();
      await page.locator(`[data-kh-combo-red="${mode}"]`).click();
    }

    await expect(
      page.locator(`[data-kh-select-hidden="${mode}-red"]`),
    ).toHaveAttribute("form", `kh-${mode}-b`);
    await expect(
      page.locator(`[data-kh-combo-hidden="${mode}-red"]`),
    ).toHaveAttribute("form", `kh-${mode}-b`);

    // Move sole selected hidden inputs from Form B to Form A via key={item + owner}.
    await page.locator(`[data-kh-move="${mode}"]`).click();
    await expect(
      page.locator(`[data-kh-select-hidden="${mode}-red"]`),
    ).toHaveAttribute("form", `kh-${mode}-a`);
    await expect(
      page.locator(`[data-kh-combo-hidden="${mode}-red"]`),
    ).toHaveAttribute("form", `kh-${mode}-a`);

    // 1. Unprevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
    await page.evaluate((currentMode) => {
      const formA = document.querySelector<HTMLFormElement>(
        `[data-kh-form-a="${currentMode}"]`,
      )!;
      const formB = document.querySelector<HTMLFormElement>(
        `[data-kh-form-b="${currentMode}"]`,
      )!;
      const inputB = document.querySelector<HTMLInputElement>(
        `[data-kh-form-b-input="${currentMode}"]`,
      )!;
      const buttonB = document.querySelector<HTMLButtonElement>(
        `[data-kh-form-b-submit="${currentMode}"]`,
      )!;
      formA.reset();
      formB.requestSubmit(buttonB);
      inputB.value = "after";
      inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
      buttonB.disabled = true;
    }, mode);
    await expect(outputB).toHaveText("1:note=before&intent=save");

    // 2. Prevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
    await page.evaluate((currentMode) => {
      const formA = document.querySelector<HTMLFormElement>(
        `[data-kh-form-a="${currentMode}"]`,
      )!;
      const formB = document.querySelector<HTMLFormElement>(
        `[data-kh-form-b="${currentMode}"]`,
      )!;
      const inputB = document.querySelector<HTMLInputElement>(
        `[data-kh-form-b-input="${currentMode}"]`,
      )!;
      const buttonB = document.querySelector<HTMLButtonElement>(
        `[data-kh-form-b-submit="${currentMode}"]`,
      )!;
      inputB.value = "before-prevented";
      buttonB.disabled = false;
      formA.addEventListener("reset", (event) => event.preventDefault(), {
        once: true,
      });
      formA.reset();
      formB.requestSubmit(buttonB);
      inputB.value = "after-prevented";
      inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
      buttonB.disabled = true;
    }, mode);
    await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  }
  expect(errors()).toEqual([]);
});

test("removing a non-default multi-selection item on Form B while another remains on Form A releases Form B immediately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-r13-nondef-form-b-output]");

  // Select "red" (Form B) and "blue" (Form A) on both Select and Combobox.
  await page.locator("[data-r13-nondef-select-trigger]").click();
  await page.locator("[data-r13-nondef-select-red]").click();
  await page.locator("[data-r13-nondef-select-blue]").click();
  await page.keyboard.press("Escape");
  await page.locator("[data-r13-nondef-combo-input]").click();
  await page.locator("[data-r13-nondef-combo-red]").click();
  await page.locator("[data-r13-nondef-combo-blue]").click();
  await page.keyboard.press("Escape");

  await expect(
    page.locator('[data-r13-nondef-select-hidden="red"]'),
  ).toHaveAttribute("form", "r13-nondef-b");
  await expect(
    page.locator('[data-r13-nondef-combo-hidden="red"]'),
  ).toHaveAttribute("form", "r13-nondef-b");

  // Remove "red" -> leaves non-default ["blue"] on Form A.
  await page.locator("[data-r13-nondef-remove]").click();
  await expect(
    page.locator('[data-r13-nondef-select-hidden="red"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-r13-nondef-combo-hidden="red"]'),
  ).toHaveCount(0);

  // 1. Unprevented A.reset() followed synchronously by B.requestSubmit(button), then edit B + disable button.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r13-nondef-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r13-nondef-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-r13-nondef-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-r13-nondef-form-b-submit]",
    )!;
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("1:note=before&intent=save");

  // 2. Repeat select/remove then prevented A.reset() + synchronous B.requestSubmit(button).
  await page.locator("[data-r13-nondef-select-trigger]").click();
  await page.locator("[data-r13-nondef-select-red]").click();
  await page.locator("[data-r13-nondef-select-blue]").click();
  await page.keyboard.press("Escape");
  await page.locator("[data-r13-nondef-combo-input]").click();
  await page.locator("[data-r13-nondef-combo-red]").click();
  await page.locator("[data-r13-nondef-combo-blue]").click();
  await page.keyboard.press("Escape");
  await page.locator("[data-r13-nondef-remove]").click();

  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r13-nondef-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r13-nondef-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-r13-nondef-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-r13-nondef-form-b-submit]",
    )!;
    inputB.value = "before-prevented";
    buttonB.disabled = false;
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  expect(errors()).toEqual([]);
});

test("key={index} hidden input reuse after removing a default item keeps Form B retained across Form A reset", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-r13-idx-form-b-output]");

  await expect(page.locator('[data-r13-idx-select-slot="0"]')).toHaveAttribute(
    "form",
    "r13-idx-b",
  );
  await expect(page.locator('[data-r13-idx-combo-slot="0"]')).toHaveAttribute(
    "form",
    "r13-idx-b",
  );

  // Mark slot 0 DOM nodes to verify in-place reuse when "red" is removed.
  await page.evaluate(() => {
    (
      document.querySelector<HTMLInputElement>(
        '[data-r13-idx-select-slot="0"]',
      )! as HTMLInputElement & { __sameNode?: boolean }
    ).__sameNode = true;
    (
      document.querySelector<HTMLInputElement>(
        '[data-r13-idx-combo-slot="0"]',
      )! as HTMLInputElement & { __sameNode?: boolean }
    ).__sameNode = true;
  });

  await page.locator("[data-r13-idx-remove]").click();
  await expect(page.locator('[data-r13-idx-select-slot="0"]')).toHaveAttribute(
    "form",
    "r13-idx-a",
  );
  await expect(page.locator('[data-r13-idx-combo-slot="0"]')).toHaveAttribute(
    "form",
    "r13-idx-a",
  );
  expect(
    await page.evaluate(() => ({
      selectReused:
        (
          document.querySelector<HTMLInputElement>(
            '[data-r13-idx-select-slot="0"]',
          )! as HTMLInputElement & { __sameNode?: boolean }
        ).__sameNode === true,
      comboReused:
        (
          document.querySelector<HTMLInputElement>(
            '[data-r13-idx-combo-slot="0"]',
          )! as HTMLInputElement & { __sameNode?: boolean }
        ).__sameNode === true,
    })),
  ).toEqual({ selectReused: true, comboReused: true });

  // Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits red.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r13-idx-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r13-idx-form-b]",
    )!;
    formA.reset();
    formB.requestSubmit();
  });
  await expect(outputB).toHaveText("1:fruit=red&tag=red");
  expect(errors()).toEqual([]);
});

test("single Combobox conditional hidden input on Form B stays retained after typing to clear", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const input = page.locator("[data-r15-s1-input]");
  const outputB = page.locator("[data-r15-s1-form-b-output]");

  await expect(page.locator("[data-r15-s1-hidden]")).toHaveAttribute(
    "form",
    "r15-s1-b",
  );
  await input.click();
  await input.fill("");
  await expect(page.locator("[data-r15-s1-hidden]")).toHaveCount(0);

  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r15-s1-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r15-s1-form-b]",
    )!;
    formA.reset();
    formB.requestSubmit();
  });
  await expect(outputB).toHaveText("1:tag=red");
  expect(errors()).toEqual([]);
});

test("single Select keyed hidden input switching owners retains Form B across Form A reset", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const outputB = page.locator("[data-r15-s2-form-b-output]");

  await expect(page.locator('[data-r15-s2-hidden="red"]')).toHaveAttribute(
    "form",
    "r15-s2-b",
  );
  await page.locator("[data-r15-s2-trigger]").click();
  await page.locator("[data-r15-s2-blue]").click();
  await expect(page.locator('[data-r15-s2-hidden="blue"]')).toHaveAttribute(
    "form",
    "r15-s2-a",
  );

  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r15-s2-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r15-s2-form-b]",
    )!;
    formA.reset();
    formB.requestSubmit();
  });
  await expect(outputB).toHaveText("1:fruit=red");
  expect(errors()).toEqual([]);
});

test("moving an always-mounted empty single Combobox hidden input B to A releases Form B immediately", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const comboInput = page.locator("[data-r15-s3-input]");
  const outputB = page.locator("[data-r15-s3-form-b-output]");

  await expect(page.locator("[data-r15-s3-hidden]")).toHaveAttribute(
    "form",
    "r15-s3-b",
  );
  await comboInput.click();
  await comboInput.fill("");
  await page.locator("[data-r15-s3-move-a]").click();
  await expect(page.locator("[data-r15-s3-hidden]")).toHaveAttribute(
    "form",
    "r15-s3-a",
  );

  // 1. Unprevented A.reset(); B.requestSubmit(button); edit B; disable button -> B submits synchronously.
  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r15-s3-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r15-s3-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-r15-s3-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-r15-s3-form-b-submit]",
    )!;
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("1:note=before&intent=save");

  // 2. Repeat flow with prevented A.reset() -> B still submits synchronously.
  await page.locator("[data-r15-s3-move-b]").click();
  await expect(page.locator("[data-r15-s3-hidden]")).toHaveAttribute(
    "form",
    "r15-s3-b",
  );
  await comboInput.click();
  await comboInput.fill("");
  await page.locator("[data-r15-s3-move-a]").click();
  await expect(page.locator("[data-r15-s3-hidden]")).toHaveAttribute(
    "form",
    "r15-s3-a",
  );

  await page.evaluate(() => {
    const formA = document.querySelector<HTMLFormElement>(
      "[data-r15-s3-form-a]",
    )!;
    const formB = document.querySelector<HTMLFormElement>(
      "[data-r15-s3-form-b]",
    )!;
    const inputB = document.querySelector<HTMLInputElement>(
      "[data-r15-s3-form-b-input]",
    )!;
    const buttonB = document.querySelector<HTMLButtonElement>(
      "[data-r15-s3-form-b-submit]",
    )!;
    inputB.value = "before-prevented";
    buttonB.disabled = false;
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.requestSubmit(buttonB);
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  await expect(outputB).toHaveText("2:note=before-prevented&intent=save");
  expect(errors()).toEqual([]);
});
