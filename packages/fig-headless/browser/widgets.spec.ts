import { fileURLToPath } from "node:url";
import { expect, test, type Page, type Locator } from "@playwright/test";
import { build } from "vite";
import { figSourceResolveAliases } from "../../../scripts/lib/fig-source-aliases.ts";

let fixture: string;
test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    resolve: { alias: figSourceResolveAliases() },
    define: { __FIG_DEV__: "true", "process.env.NODE_ENV": '"development"' },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("./fixture.tsx", import.meta.url)),
        formats: ["iife"],
        name: "Widgets",
      },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!bundle || !("output" in bundle))
    throw new Error("Missing widget bundle");
  fixture = bundle.output[0].code;
});
async function mount(page: Page, name: string) {
  await page.setContent(
    `<style>.positioner{overflow:visible;padding:0;border:0}.surface{max-height:var(--available-height);overflow:auto}</style><main id="${name}"></main>`,
  );
  await page.addScriptTag({ content: fixture });
}
async function rapidKeys(node: Locator) {
  await node.evaluate((element) => {
    for (const key of ["End", "Home", "ArrowDown", "ArrowDown"])
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
  });
}

test("numeric commit, bad input, page steps, bounds and explicit invalid state", async ({
  page,
}) => {
  await mount(page, "Numbers");
  const count = page.getByLabel("Count");
  for (const [text, expected] of [
    ["999", "20"],
    ["-5", "0"],
    ["2.5", "3"],
  ]) {
    await count.fill(text);
    await expect(count).toHaveValue(text);
    await count.blur();
    await expect(count).toHaveValue(expected);
  }
  for (const [key, expected] of [
    ["PageUp", "13"],
    ["End", "20"],
    ["PageDown", "10"],
    ["Home", "0"],
  ]) {
    await count.press(key);
    await expect(count).toHaveValue(expected);
  }
  await count.fill("");
  await count.pressSequentially("1e");
  await count.blur();
  expect(
    await count.evaluate((node: HTMLInputElement) => node.validity.badInput),
  ).toBe(true);
  const raw = page.getByLabel("Raw");
  await expect(raw).toHaveAttribute("aria-invalid", "true");
  await raw.fill("7.5");
  await raw.blur();
  await expect(raw).toHaveValue("7.5");
  await raw.press("Home");
  await raw.press("PageUp");
  await expect(raw).toHaveValue("2");
});

test("native arrows and increment follow the default value step base", async ({
  page,
}) => {
  await mount(page, "NumericDefaults");
  const offset = page.getByLabel("Offset");
  await expect(offset).toHaveValue("7");
  await offset.press("ArrowUp");
  await expect(offset).toHaveValue("12");
  await offset.press("ArrowUp");
  await expect(offset).toHaveValue("17");
  await offset.press("ArrowDown");
  await offset.press("ArrowDown");
  await expect(offset).toHaveValue("7");
  await page.getByText("Increment").click();
  await offset.focus();
  await offset.blur();
  await expect(offset).toHaveValue("12");
});

test("tabbing past untouched controlled numbers makes no change requests", async ({
  page,
}) => {
  await mount(page, "NumericDefaults");
  const amount = page.getByLabel("Amount");
  const overflow = page.getByLabel("Overflow");
  await amount.press("Tab");
  await expect(overflow).toBeFocused();
  await overflow.press("Tab");
  await expect(amount).toHaveValue("9.99");
  await expect(overflow).toHaveValue("99");
  await expect(page.locator("output")).toHaveText("0");
  expect(
    await overflow.evaluate(
      (input: HTMLInputElement) => input.validity.rangeOverflow,
    ),
  ).toBe(true);
});

test("holding a stepper repeats until release, with no trailing click", async ({
  page,
}) => {
  await mount(page, "Numbers");
  const count = page.getByLabel("Count");
  await page.getByText("More").hover();
  await page.mouse.down();
  await expect
    .poll(async () => Number(await count.inputValue()))
    .toBeGreaterThanOrEqual(7);
  await page.mouse.up();
  const stopped = await count.inputValue();
  await page.waitForTimeout(180);
  await expect(count).toHaveValue(stopped);
  await page.getByText("Less").click();
  await expect(count).toHaveValue(String(Number(stopped) - 1));
});

test("Select and Listbox compose rapid keys and reopen from selection after Escape and Tab", async ({
  page,
}) => {
  await mount(page, "Choices");
  const single = page.getByRole("combobox").first();
  await expect(single).toHaveAttribute("data-placeholder", "");
  await single.press("Enter");
  await rapidKeys(single);
  const active = page.locator("[popover]:popover-open [data-highlighted]");
  await expect(active).toHaveText("C");
  await single.press("ArrowUp");
  await single.press("Enter");
  await expect(single).toHaveText("B");
  await expect(single).not.toHaveAttribute("data-placeholder", "");
  await single.press("Home");
  await expect(active).toHaveText("A");
  await single.press("Escape");
  await expect(single).toHaveAttribute("aria-expanded", "false");
  await single.press("Enter");
  await expect(active).toHaveText("B");
  await single.press("Tab");
  await expect(page.getByLabel("Next")).toBeFocused();
  await expect(single).toHaveAttribute("aria-expanded", "false");
  const list = page.getByRole("listbox", { name: "List" });
  await rapidKeys(list);
  await expect(list.locator("[data-highlighted]")).toHaveText("C");
});

test("disabled triggers and roots omit single and multiple values", async ({
  page,
}) => {
  await mount(page, "Choices");
  const [single, multi] = await page.getByRole("combobox").all();
  await expect(multi).toHaveAttribute("data-placeholder", "");
  for (const trigger of [single, multi]) {
    await trigger.press("Enter");
    await trigger.press("Enter");
    await expect(trigger).not.toHaveAttribute("data-placeholder", "");
  }
  await multi.press("Escape");
  const entries = () =>
    page
      .locator("form")
      .evaluate((form) =>
        Array.from(new FormData(form as HTMLFormElement).values()),
      );
  expect(await entries()).toEqual(["A", "A"]);
  for (const name of ["trigger", "root"]) {
    await page.getByRole("button", { name }).click();
    await expect.poll(entries).toEqual([]);
    await page.getByText("enable").click();
    await expect.poll(entries).toEqual(["A", "A"]);
  }
});

test("context navigation skips disabled actions and hover preserves keyboard focus", async ({
  page,
}) => {
  await mount(page, "Actions");
  await page.getByText("History").click({ button: "right" });
  await expect(page.getByText("Back")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("Reload")).toBeFocused();
  await page.getByText("Forward").hover();
  await expect(page.getByText("Reload")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByText("Back")).toBeFocused();
  await page.getByText("Reload").hover();
  await expect(page.getByText("Back")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("Reload")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("output")).toHaveText("reload");
  await page.getByText("Actions").press("ArrowDown");
  await page.getByText("Pin").hover();
  await expect(page.getByText("Copy")).toBeFocused();
  await expect(page.locator("[data-highlighted]")).toHaveText("Copy");
  await page.keyboard.press("Enter");
  await expect(page.locator("output")).toHaveText("copy");

  await page.getByText("Actions").press("ArrowDown");
  for (const label of ["Pin", "Sort", "Copy"]) {
    await page.getByText(label, { exact: true }).click();
    await expect(page.locator("output")).toHaveText(label.toLowerCase());
  }
});

test("menubar roving, open switching, submenu precedence and dismissal", async ({
  page,
}) => {
  await mount(page, "Bar");
  const bar = page.getByRole("menubar");
  const file = bar.getByRole("menuitem", { name: "File" });
  const edit = bar.getByRole("menuitem", { name: "Edit" });
  await expect(file).toHaveAttribute("tabindex", "0");
  await expect(file).toHaveAttribute("aria-haspopup", "menu");
  await edit.hover();
  await expect(edit).toHaveAttribute("aria-expanded", "false");
  await file.press("ArrowRight");
  await expect(edit).toBeFocused();
  await edit.press("ArrowDown");
  await expect(page.getByText("Undo")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("New")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Document")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Recent")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Undo")).toBeFocused();
  await file.hover();
  await expect(file).toHaveAttribute("aria-expanded", "true");
  await expect(edit).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(file).toBeFocused();
  await expect(file).toHaveAttribute("aria-expanded", "false");
  await file.press("ArrowDown");
  await expect(page.getByText("New", { exact: true })).toBeFocused();
  await page.getByLabel("Next").click();
  await expect(file).toHaveAttribute("aria-expanded", "false");
  await file.press("ArrowDown");
  await expect(page.getByText("New", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(file).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Next")).toBeFocused();
});

test("native autofocus in a portaled child keeps both popovers open", async ({
  page,
}) => {
  await mount(page, "Nested");
  const panel = page.getByRole("button", { name: "Panel" });
  const edit = page.getByRole("button", { name: "Edit", includeHidden: true });
  const outside = page.getByLabel("Outside");
  const open = page.locator(":popover-open");
  await panel.click();
  await edit.click();
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(panel).toHaveAttribute("aria-expanded", "true");
  await expect(edit).toHaveAttribute("aria-expanded", "true");
  await expect(open).toHaveCount(2);

  await outside.focus();
  await expect(open).toHaveCount(0);
  await expect(panel).toHaveAttribute("aria-expanded", "false");
  await expect(edit).toHaveAttribute("aria-expanded", "false");
  await expect(outside).toBeFocused();

  const help = page.getByRole("button", { name: "Help" });
  for (let i = 0; i < 2; i++) {
    await help.click();
    await expect(help).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByLabel("Search")).toBeFocused();
    await expect(open).toHaveCount(1);
    await outside.focus();
    await expect(help).toHaveAttribute("aria-expanded", "false");
    await expect(open).toHaveCount(0);
    await expect(outside).toBeFocused();
  }
});

for (const action of ["click", "ArrowDown"]) {
  test(`popover keeps focus in a portaled menu opened by ${action}`, async ({
    page,
  }) => {
    await mount(page, "Nested");
    const panel = page.getByRole("button", { name: "Panel" });
    const menu = page.getByRole("button", { name: "Actions" });
    await panel.click();
    if (action === "click") await menu.click();
    else await menu.press(action);
    await expect(page.getByText("Copy")).toBeFocused();
    await expect(panel).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(":popover-open")).toHaveCount(2);
    await page.getByLabel("Outside").focus();
    await expect(panel).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel("Outside")).toBeFocused();
  });
}

test("popover labels, autofocus, tab in both directions, dismissal and nested scrolling", async ({
  page,
}) => {
  await mount(page, "Panel");
  const trigger = page.getByText("Filters");
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Title" });
  await expect(dialog).toHaveAccessibleDescription("Description");
  await expect(page.getByLabel("Filter", { exact: true })).toBeFocused();
  await expect(dialog).toHaveCSS("overflow", "visible");
  await expect(dialog).toHaveAttribute("data-side", "bottom");
  expect(
    await dialog.evaluate(
      (node) => node.getBoundingClientRect().bottom <= innerHeight,
    ),
  ).toBe(true);
  expect(
    await page
      .locator(".surface")
      .evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("After")).toBeFocused();
  await expect(dialog).toBeHidden();
  await trigger.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Filter", { exact: true })).toBeFocused();
  // Firefox includes the scrollable surface in sequential navigation.
  for (
    let step = 0;
    step < 3 &&
    !(await page
      .getByLabel("Before")
      .evaluate((node) => node.matches(":focus")));
    step++
  )
    await page.keyboard.press("Shift+Tab");
  await expect(page.getByLabel("Before")).toBeFocused();
  await expect(dialog).toBeHidden();
  const plain = page.getByRole("button", { name: "Plain" });
  await plain.press("Enter");
  const panel = page.getByRole("dialog", { name: "Plain" });
  await expect(panel).toBeVisible();
  await expect(plain).toBeFocused();
  await panel.focus();
  await expect(panel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(plain).toBeFocused();
});

test("static commands filter, skip disabled matches and restore visible edge navigation", async ({
  page,
}) => {
  await mount(page, "Commands");
  const input = page.getByRole("combobox");
  await input.fill("s");
  await expect(page.getByText("Copy")).toBeHidden();
  await input.press("End");
  await expect(page.locator("[data-highlighted]")).toHaveText("Save as");
  await input.press("Home");
  await expect(page.locator("[data-highlighted]")).toHaveText("Save");
  await input.press("ArrowUp");
  await input.press("Enter");
  await expect(page.locator("output")).toHaveText("Save as");
  await input.fill("zz");
  await expect(page.locator("[data-highlighted]")).toHaveCount(0);
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.+/);
});
