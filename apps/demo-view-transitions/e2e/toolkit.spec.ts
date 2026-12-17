import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { collectBrowserErrors } from "../../../tests/browser/browser-errors.ts";

const button = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
async function go(p: Page, name: string) {
  await p.getByRole("link", { name, exact: true }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText(name);
}
async function idle(p: Page) {
  await p.waitForFunction(
    () => !document.querySelector(":active-view-transition"),
  );
}
test("maps the six portraits and labels between layouts at either speed", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.goto("/");
  await expect(page.locator(".portrait")).toHaveCount(6);
  await expect
    .poll(() =>
      page
        .locator(".vt-team ul")
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
        ),
    )
    .toBe(3);
  await button(page, "Inspect").click();
  for (const [next, ms] of [
    ["List", 480],
    ["Grid", 1800],
  ] as const) {
    if (ms === 1800) await page.getByRole("switch").click();
    await button(page, next).click();
    const progress = page.getByRole("slider");
    await expect(progress).toBeVisible();
    await progress.fill("50");
    const snapshots = await page.evaluate(() =>
      document.getAnimations().flatMap((a) => {
        if (!(a.effect instanceof KeyframeEffect)) return [];
        const id = a.effect.pseudoElement?.match(/group\((avatar|name|role)-/);
        if (!id) return [];
        const frames = a.effect.getKeyframes();
        return [
          {
            id: id[1],
            time: a.currentTime,
            moves: frames[0].transform !== frames.at(-1)?.transform,
            paused: a.playState === "paused",
          },
        ];
      }),
    );
    for (const id of ["avatar", "name", "role"]) {
      expect(
        snapshots.filter(
          (x) => x.id === id && x.time === ms / 2 && x.moves && x.paused,
        ),
      ).toHaveLength(6);
    }
    await page.getByLabel("Captured surface").selectOption("avatar-maya");
    await button(page, "Play").click();
    await idle(page);
  }
  expect(errors()).toEqual([]);
});

test("each example captures its own surface and exposes the running source files", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.goto("/");
  for (const [name, action, target, file] of [
    ["Grid to list", "List", "avatar-maya", "GridToList"],
    ["Reorder", "Reverse queue", "track-0", "Reorder"],
    ["Shared element", /Maya Chen/, "photo-0", "SharedElement"],
    ["Tabs", "Engineering", "indicator", "Tabs"],
    ["Accordion", /What is a view/, "question-0", "Accordion"],
    ["Image carousel", "Next", "slide", "ImageCarousel"],
    ["Navigation", /Design/, "files", "Navigation"],
    ["Theme switch", "Dark mode", "theme", "ThemeSwitch"],
  ] as const) {
    await go(page, name);
    await button(page, "Inspect").click();
    await (
      name === "Tabs"
        ? page.getByRole("tab", { name: action })
        : button(page, action)
    ).click();
    await expect(
      page
        .getByLabel("Captured surface")
        .locator('option[value="' + target + '"]'),
    ).toHaveCount(1);
    await button(page, "Code").click();
    await expect(page.getByRole("slider")).toHaveCount(0);
    await expect(page.locator("#file-content")).toContainText(
      "export function " + file + "(",
    );
    await button(page, "Preview").click();
    await idle(page);
  }
  expect(errors()).toEqual([]);
});
test("every demo offers its actual component, styles and shared motion files", async ({
  page,
}) => {
  const folder = new URL("../src/toolkit/examples/", import.meta.url);
  const components = readdirSync(folder)
    .filter((file) => file.endsWith(".tsx"))
    .sort();
  await page.goto("/");
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links).toHaveCount(components.length);
  const offered: string[] = [];
  for (const link of await links.all()) {
    const title = await link.innerText();
    await link.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await button(page, "Code").click();
    const files = page
      .getByRole("group", { name: "Source files" })
      .getByRole("button");
    await expect(files).toHaveCount(4);
    const [file] = await files.allTextContents();
    offered.push(file);
    const source = page.locator("#file-content");
    for (const name of [
      file,
      file.replace(".tsx", ".css"),
      "motion.ts",
      "motion.css",
    ]) {
      await button(page, name).click();
      const expected = readFileSync(new URL(name, folder), "utf8");
      await expect(source).toHaveJSProperty("textContent", expected);
    }
  }
  expect(offered.sort()).toEqual(components);
});

test("supports direct links, keyboard input, theme persistence, and copying", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#tabs");
  await page.getByRole("tab", { name: "Design" }).press("ArrowRight");
  await expect(page.getByRole("tabpanel")).toContainText("Noah");
  await expect(page.getByRole("tab", { name: "Engineering" })).toBeFocused();
  await button(page, "Code").click();
  await button(page, "Copy").click();
  await expect(button(page, "Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await page.locator("#file-content").textContent(),
  );
  await button(page, "Preview").click();
  await expect(page.getByRole("tabpanel")).toContainText("Noah");
  await button(page, "Use dark theme").click();
  await expect(button(page, "Use light theme")).toBeVisible();
  await page.reload();
  await expect(button(page, "Use light theme")).toBeVisible();
  await go(page, "Shared element");
  await button(page, /Noah Park/).click();
  await expect(button(page, "Back to team")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, /Noah Park/)).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("tablist")).toBeVisible();
});
// Keep the native animation objects alive in the page. A replacement capture
// can look correct at the same percentage, but it cannot reuse these objects.
for (const [example, forward, back] of [
  ["Grid to list", "List", "Grid"],
  ["Reorder", "Reverse queue", "Reverse queue"],
  ["Reorder", "Move Midnight Drive down", "Move Midnight Drive up"],
  ["Shared element", /Maya Chen/, "Back to team"],
  ["Tabs", "Engineering", "Design"],
  ["Accordion", /How does Fig/, /What is a view/],
  ["Image carousel", "Next", "Previous"],
  ["Navigation", /Research/, "Back"],
  ["Theme switch", "Dark mode", "Light mode"],
] as const) {
  test(`${example} reverses ${forward} on the same timeline`, async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    await page.goto("/");
    await go(page, example);
    const control = (name: string | RegExp) =>
      example === "Tabs" ? page.getByRole("tab", { name }) : button(page, name);
    const reverse = button(page, "Reverse animation");
    const component = page.locator(".vt-example");
    const before = await component.ariaSnapshot();
    await expect(reverse).toBeDisabled();
    await button(page, "Inspect").click();
    await control(forward).click();
    await page.getByRole("slider").fill("45");
    const original = await page.evaluateHandle(() =>
      document.getAnimations().filter((a) => {
        const effect = a.effect;
        return (
          effect instanceof KeyframeEffect &&
          effect.pseudoElement?.startsWith("::view-transition-") &&
          !effect.pseudoElement.endsWith("(root)") &&
          Number(effect.getComputedTiming().endTime) > 0
        );
      }),
    );
    const check = async (rate: number) => {
      const frames = await original.evaluate((animations) => {
        const current = new Set(document.getAnimations());
        return animations.map((a) => ({
          active: current.has(a),
          rate: a.playbackRate,
          time: a.currentTime,
          state: a.playState,
        }));
      });
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) {
        expect(frame).toEqual({
          active: true,
          rate,
          time: 480 * 0.45,
          state: "paused",
        });
      }
    };
    await check(1);
    await control(back).click({ timeout: 2000 });
    await check(-1);
    await reverse.click();
    await check(1);
    await reverse.click();
    await check(-1);
    await button(page, "Play").click();
    await idle(page);
    await expect(reverse).toBeDisabled();
    await expect.poll(() => component.ariaSnapshot()).toBe(before);
    expect(errors()).toEqual([]);
  });
}

test("a new destination supersedes a reversed tab transition", async ({
  page,
}) => {
  await page.goto("/#tabs");
  await button(page, "Inspect").click();
  const tab = (name: string) => page.getByRole("tab", { name });
  await tab("Engineering").click();
  await page.getByRole("slider").fill("50");
  await tab("Design").click();
  await tab("Business").click();
  await expect(page.getByRole("tabpanel")).toContainText("James");
  await button(page, "Play").click();
  await idle(page);
  await expect(tab("Business")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("James");
});

test("repeated clicks reverse the same theme reveal at the current frame", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.goto("/#theme-switch");
  await page.getByRole("switch").click();
  await button(page, "Inspect").click();
  await button(page, "Dark mode").click({ position: { x: 10, y: 15 } });
  const slider = page.getByRole("slider");
  await slider.fill("50");
  const reveal = await page.evaluateHandle(() =>
    document
      .getAnimations()
      .find(
        (a) =>
          a.effect instanceof KeyframeEffect &&
          a.effect.pseudoElement === "::view-transition-new(theme)",
      )!,
  );
  const frame = () =>
    reveal.evaluate((a) => ({
      active: document.getAnimations().includes(a),
      time: a.currentTime,
      clip: getComputedStyle(
        document.documentElement,
        "::view-transition-new(theme)",
      ).clipPath,
      state: a.playState,
      rate: a.playbackRate,
    }));
  const halfway = await frame();
  expect(halfway).toMatchObject({
    active: true,
    time: 900,
    state: "paused",
    rate: 1,
  });

  for (const rate of [-1, 1, -1]) {
    await button(page, rate < 0 ? "Light mode" : "Dark mode").click();
    expect(await frame()).toEqual({ ...halfway, rate });
  }
  await button(page, "Play").click();
  await expect.poll(async () => (await frame()).time).toBeLessThan(900);
  await idle(page);
  await expect(page.locator(".vt-reader article")).toHaveAttribute(
    "data-night",
    "no",
  );
  await expect(button(page, "Dark mode")).toBeVisible();
  expect(errors()).toEqual([]);
});

test("the circle stays visible while a running theme reveal reverses", async ({
  page,
}) => {
  await page.goto("/#theme-switch");
  await page.evaluate(() => document.fonts.ready);
  // Sample a blank patch just below the button. The clock and computed
  // clip can look correct even when the browser stops painting the reveal.
  const box = (await button(page, "Dark mode").boundingBox())!;
  const sample = () =>
    page.screenshot({
      clip: {
        x: Math.floor(box.x + box.width / 2),
        y: Math.ceil(box.y + box.height) + 10,
        width: 4,
        height: 4,
      },
    });
  const light = await sample();
  await button(page, "Dark mode").click();
  await expect(button(page, "Light mode")).toBeVisible();
  await idle(page);

  await page.getByRole("switch").click();
  await button(page, "Light mode").click();
  const reveal = await page.waitForFunction(() =>
    document
      .getAnimations()
      .find(
        (a) =>
          a.effect instanceof KeyframeEffect &&
          a.effect.pseudoElement === "::view-transition-new(theme)" &&
          Number(a.currentTime) > 950,
      ),
  );
  await button(page, "Dark mode").click();
  await expect.poll(() => reveal.evaluate((a) => a?.playbackRate)).toBe(-1);
  expect(await sample()).toEqual(light);
  await idle(page);
  expect(await sample()).not.toEqual(light);
  await expect(page.locator(".vt-reader article")).toHaveAttribute(
    "data-night",
    "yes",
  );
  await expect(button(page, "Light mode")).toBeVisible();
});

test("works with reduced motion and without browser support", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(button(page, "Inspect")).toHaveCount(0);
  await button(page, "List").click();
  await expect(page.locator(".vt-team")).toHaveAttribute("data-layout", "list");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(button(page, "Inspect")).toBeVisible();
  await page.addInitScript(() =>
    Object.defineProperty(Document.prototype, "startViewTransition", {
      value: undefined,
      configurable: true,
    }),
  );
  await page.goto("/#navigation");
  await page.reload();
  await expect(page.getByRole("switch")).toHaveCount(0);
  await button(page, /Research/).click();
  await expect(page.getByText("Survey.csv")).toBeVisible();
  await button(page, "Back").click();
  await expect(button(page, /Research/)).toBeFocused();
});
test("fits all examples on a phone and supports a swipe", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 360, height: 800 },
    hasTouch: true,
  });
  try {
    const errors = collectBrowserErrors(page);
    await page.goto("/");
    for (const name of [
      "Grid to list",
      "Shared element",
      "Theme switch",
      "Navigation",
      "Accordion",
      "Reorder",
      "Tabs",
      "Calendar zoom",
      "Kanban board",
      "Music player",
      "Command palette",
      "Photo stack",
      "Spatial navigation",
      "Code editor",
      "Back gesture",
      "Async transitions",
      "Choreography",
      "Image carousel",
    ]) {
      await button(page, "Examples").tap();
      await go(page, name);
      await expect(page.getByRole("navigation")).toBeHidden();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(360);
    }
    const rect = (await page.locator(".slides").boundingBox())!;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(rect.x + rect.width - 10, y);
    await page.mouse.down();
    await page.mouse.move(rect.x + 10, y, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole("img", { name: "Noah Park" })).toBeVisible();
    await button(page, "Previous").tap();
    await expect(page.getByRole("img", { name: "Maya Chen" })).toBeVisible();
    expect(errors()).toEqual([]);
  } finally {
    await page.close();
  }
});

test("queue titles follow distinct paths during reversal", async ({ page }) => {
  await page.goto("/#reorder");
  await button(page, "Inspect").click();
  await button(page, "Reverse queue").click();
  for (const time of [20, 28, 35, 50, 65, 72, 80]) {
    await page.getByRole("slider").fill(String(time));
    const collisions = await page.evaluate(() => {
      const boxes = Array.from({ length: 5 }, (_, i) => {
        const s = getComputedStyle(
          document.documentElement,
          "::view-transition-group(track-" + i + ")",
        );
        const m = new DOMMatrix(s.transform);
        return new DOMRect(
          m.e,
          m.f,
          parseFloat(s.width) * m.a,
          parseFloat(s.height) * m.d,
        );
      });
      return boxes.flatMap((a, i) =>
        boxes.flatMap((b, j) =>
          j > i &&
          a.right > b.left &&
          b.right > a.left &&
          a.bottom > b.top &&
          b.bottom > a.top
            ? [[i, j]]
            : [],
        ),
      );
    });
    expect(collisions, "labels overlap at " + time + "%").toEqual([]);
  }
});
