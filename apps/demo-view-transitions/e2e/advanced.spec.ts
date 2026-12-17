import { expect, test, type Page } from "@playwright/test";
import { collectBrowserErrors } from "../../../tests/browser/browser-errors.ts";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
async function idle(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector(":active-view-transition"),
  );
}
async function click(page: Page, name: string | RegExp) {
  await button(page, name).click();
  await expect(button(page, "Reverse animation")).toBeEnabled();
  await idle(page);
}
async function drag(page: Page, amount: number) {
  const box = (await page.locator(".mail-frame").boundingBox())!;
  const x = box.x + 12,
    y = box.y + 80;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + amount * box.width, y, { steps: 6 });
  const progress = () =>
    page.evaluate(() => {
      const frame = document
        .getAnimations()
        .find(
          (a) =>
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement === "::view-transition-new(mail)",
        );
      return frame?.playState === "paused"
        ? Number(frame.currentTime) /
            Number(frame.effect!.getComputedTiming().endTime)
        : -1;
    });
  await expect.poll(progress).toBeCloseTo(amount, 1);
  // Hold long enough that this tests distance, not flick velocity.
  await page.waitForTimeout(110);
  await page.mouse.up();
  await idle(page);
}

test("calendar tracks a date and its three events through zoom and back", async ({
  page,
}) => {
  await page.goto("/#calendar-zoom");
  await button(page, "June 10").click({ position: { x: 9, y: 10 } });
  await expect(page.locator(".schedule")).toHaveAttribute("data-scale", "Week");
  await idle(page);
  await click(page, /Standup/);
  await expect(page.locator(".appointment")).toHaveCount(3);
  await expect(page.locator(".vt-calendar h2")).toHaveText("June 10, 2026");
  await click(page, "Month");
  await expect(page.locator(".date")).toHaveCount(30);
});
test("kanban supports a pointer drop, details and a keyboard move", async ({
  page,
}) => {
  await page.goto("/#kanban-board");
  const task = page.locator(".task").first();
  const done = page.locator('[data-lane="2"]');
  await task.dragTo(done);
  await expect(done).toContainText("Polish icons");
  await idle(page);
  await click(page, /Polish icons$/);
  await expect(page.getByRole("dialog")).toContainText("stroke weights");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await idle(page);
  await button(page, "Move Polish icons to To do").press("Enter");
  await expect(page.locator('[data-lane="0"]')).toContainText("Polish icons");
});
test("player keeps time during expansion and stops in Code", async ({
  page,
}) => {
  await page.goto("/#music-player");
  await button(page, "Play track").click();
  await click(page, "Expand player");
  const seek = page.getByRole("slider", { name: "Seek" });
  await expect(seek).not.toHaveValue("0");
  await seek.fill("9");
  await expect(page.locator("[data-now=yes]")).toContainText("line of gold");
  await button(page, "Code").click();
  await expect(page.getByRole("link", { name: "ocean.webp" })).toBeVisible();
  await button(page, "Preview").click();
  await expect(button(page, "Play track")).toBeVisible();
});
test("command palette filters, accepts Enter and returns home", async ({
  page,
}) => {
  await page.goto("/#command-palette");
  await expect(button(page, /Search workspace/)).toBeVisible();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox");
  await expect(search).toBeFocused();
  await search.fill("team");
  await expect(page.getByRole("option")).toHaveCount(1);
  await search.press("Enter");
  await expect(page.locator(".vt-palette")).toContainText("Ada Brooks");
  await idle(page);
  await page.keyboard.press("Escape");
  await expect(button(page, /Search workspace/)).toBeVisible();
});
test("photos open, swipe, step with keys and return to the stack", async ({
  page,
}) => {
  await page.goto("/#photo-stack");
  await click(page, "Open gallery");
  await click(page, "High country");
  const box = (await button(page, "High country").boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(".vt-photos h2")).toHaveText("Sandstone");
  await idle(page);
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".vt-photos h2")).toHaveText("High country");
  await idle(page);
  await page.keyboard.press("Escape");
  await expect(button(page, "Stack photos")).toBeVisible();
  await click(page, "Stack photos");
  await expect(button(page, "Open gallery")).toBeVisible();
});
test("nested zoom returns through multiple levels", async ({ page }) => {
  await page.goto("/#spatial-navigation");
  for (const name of ["Photography", "Landscape", "Mountains"])
    await click(page, name);
  await expect(page.getByRole("img", { name: "Mountains" })).toBeVisible();
  await click(page, "Library");
  await expect(button(page, "Design")).toBeVisible();
});
test("editor preserves the same source line across layouts", async ({
  page,
}) => {
  await page.goto("/#code-editor");
  const edited = page.locator("code").filter({ hasText: "x.qty" });
  const line = await edited.elementHandle();
  await click(page, "Split");
  await expect(page.locator(".buffer code")).toHaveCount(16);
  await click(page, "Diff");
  await expect(page.locator(".buffer code")).toHaveCount(9);
  expect(
    await edited.evaluate((node, original) => node === original, line),
  ).toBe(true);
  await expect(edited).toHaveAttribute("data-mark", "+");
});
test("back gesture tracks the pointer, cancels and commits", async ({
  page,
}) => {
  await page.goto("/#back-gesture");
  await drag(page, 0.24);
  await expect(button(page, "← Inbox")).toBeVisible();
  await drag(page, 0.66);
  await expect(button(page, "Open message")).toBeVisible();
});
test("Suspense reveals each streamed section and cancels a second run", async ({
  page,
}) => {
  await page.goto("/#async-transitions");
  await click(page, "View profile");
  const chunks = page.locator(".chunk p");
  await expect(page.locator(".chunk [role=status]")).toHaveCount(3);
  for (const n of [1, 2, 3]) await expect(chunks).toHaveCount(n);
  await idle(page);
  await click(page, "Close");
  await click(page, "View profile");
  await click(page, "Close");
  await expect(chunks).toHaveCount(0);
});
test("choreography staggers all six prints and starts a third layout from the held pose", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.goto("/#choreography");
  await button(page, "Inspect").click();
  await button(page, "Orbit").click();
  await expect(page.getByRole("slider")).toBeVisible();
  const moving = () =>
    page.evaluate(() =>
      document.getAnimations().flatMap((a) => {
        const effect = a.effect;
        if (
          !(effect instanceof KeyframeEffect) ||
          !effect.pseudoElement?.startsWith("::view-transition-group(pose-")
        )
          return [];
        return [
          {
            id: effect.pseudoElement,
            delay: effect.getTiming().delay,
            from: effect.getKeyframes()[0].transform,
            current: getComputedStyle(
              document.documentElement,
              effect.pseudoElement,
            ).transform,
          },
        ];
      }),
    );
  const first = await moving();
  expect(new Set(first.map((f) => f.delay)).size).toBe(6);
  const pose = first.find((f) => f.delay === 0)!;
  expect(pose.current).not.toBe(pose.from);
  await button(page, "Mosaic").click();
  await expect
    .poll(async () => (await moving()).find((f) => f.id === pose.id)?.from)
    .toBe(pose.current);
  await button(page, "Reverse animation").click();
  await button(page, "Play").click();
  await expect(button(page, "Orbit")).toHaveAttribute("aria-pressed", "true");
  await idle(page);
  expect(errors()).toEqual([]);
});

test("calendar carries one opaque label per shared event as its bounds change", async ({
  page,
}) => {
  await page.goto("/#calendar-zoom");
  await button(page, "Inspect").click();
  for (const [mode, axis] of [
    ["Week", "height"],
    ["Day", "width"],
    ["Month", "width"],
  ] as const) {
    await button(page, mode).click();
    const slider = page.getByRole("slider");
    await expect(slider).toBeVisible();
    await slider.fill("50");
    const surfaces = await page.evaluate(() =>
      document.getAnimations().flatMap(({ effect }) => {
        if (
          !(effect instanceof KeyframeEffect) ||
          !effect.pseudoElement?.match(/\(event-[567]\)$/)
        )
          return [];
        const style = getComputedStyle(
          document.documentElement,
          effect.pseudoElement,
        );
        return [
          {
            name: effect.pseudoElement,
            opacity: style.opacity,
            width: parseFloat(style.width),
            height: parseFloat(style.height),
          },
        ];
      }),
    );
    expect(surfaces).toHaveLength(3);
    for (const surface of surfaces) {
      expect(surface.name).toContain("::view-transition-group");
      expect(surface.opacity).toBe("1");
      expect(surface[axis]).toBeGreaterThan(axis === "width" ? 100 : 15);
      expect(surface[axis]).toBeLessThan(axis === "width" ? 640 : 43);
    }
    await button(page, "Play").click();
    await idle(page);
  }
});

test("dropping a card skips its flight but still moves its neighbors", async ({
  page,
}) => {
  await page.goto("/#kanban-board");
  await button(page, "Inspect").click();
  const task = page.locator(".task").first();
  const done = page.locator('[data-lane="2"]');
  await task.dragTo(done.locator(".task"));
  const slider = page.getByRole("slider");
  await expect(slider).toBeVisible();
  await expect(done.locator(".task").first()).toContainText("Polish icons");
  const animations = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .flatMap(({ effect }) =>
          effect instanceof KeyframeEffect && effect.pseudoElement
            ? [effect.pseudoElement]
            : [],
        ),
    );
  const playing = await animations();
  expect(playing.filter((name) => name.endsWith("(task-0)"))).toEqual([]);
  expect(playing).toContain("::view-transition-group(task-4)");
  expect(playing).toContain("::view-transition-group(task-1)");
  await expect(page.locator(".held")).toHaveCount(0);
  await button(page, "Play").click();
  await idle(page);
  await button(page, "Move Polish icons to To do").click();
  await expect(slider).toBeVisible();
  expect(await animations()).toContain("::view-transition-group(task-0)");
});

for (const width of [390, 1280]) {
  test(
    "Kanban grows down without shifting headers at " + width + "px",
    async ({ page }) => {
      await page.setViewportSize({ width, height: 920 });
      await page.goto("/#kanban-board");
      const lanes = page.locator(".vt-board [data-lane]");
      const tops = () =>
        lanes.evaluateAll((nodes) =>
          nodes.map((n) => [
            n.getBoundingClientRect().top,
            n.querySelector("h3")!.getBoundingClientRect().top,
          ]),
        );
      await expect(lanes).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      await button(page, "Inspect").click();
      const before = await tops();
      await button(page, "Move Polish icons to Doing").click();
      const slider = page.getByRole("slider");
      const heights: number[] = [];
      for (const time of ["10", "50", "90"]) {
        await slider.fill(time);
        expect(await tops()).toEqual(before);
        heights.push(
          await page.evaluate(() =>
            parseFloat(
              getComputedStyle(
                document.documentElement,
                "::view-transition-group(column-1)",
              ).height,
            ),
          ),
        );
      }
      expect(heights[1]).toBeGreaterThan(heights[0]);
      expect(heights[2]).toBeGreaterThan(heights[1]);
      await button(page, "Play").click();
      await idle(page);
      expect(await tops()).toEqual(before);
      await button(page, "Move Polish icons to Done").click();
      await expect(slider).toBeVisible();
      expect(await tops()).toEqual(before);
      await button(page, "Reverse animation").click();
      await button(page, "Play").click();
      await idle(page);
      expect(await tops()).toEqual(before);
    },
  );
}
