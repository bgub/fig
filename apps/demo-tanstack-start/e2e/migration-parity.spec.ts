import { expect, type Page, type Request, test } from "@playwright/test";
import { collectBrowserErrors } from "../../../tests/browser/browser-errors.ts";

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushBrowserFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

interface ServerFnGate {
  allPaused: Promise<void>;
  release: () => void;
  requests: string[];
  settled: Promise<void>;
  settledStatuses: Array<number | string>;
}

async function installServerFnGate(
  page: Page,
  expectedPausedCount: number,
): Promise<ServerFnGate> {
  const requests: string[] = [];
  const pausedRequests = new Set<Request>();
  const settledStatuses: Array<number | string> = [];
  const allPaused = deferred();
  const releaseGate = deferred();
  const settled = deferred();
  let capturedCount = 0;

  const recordSettlement = async (
    request: Request,
    outcome: Promise<number | string>,
  ) => {
    if (!pausedRequests.delete(request)) return;
    settledStatuses.push(await outcome);
    if (capturedCount >= expectedPausedCount && pausedRequests.size === 0) {
      settled.resolve();
    }
  };

  page.on("request", (request) => {
    if (request.headers()["x-tsr-serverfn"] === "true") {
      requests.push(request.url());
    }
  });
  page.on("requestfinished", (request) => {
    void recordSettlement(
      request,
      request.response().then((response) => response?.status() ?? "missing"),
    );
  });
  page.on("requestfailed", (request) => {
    void recordSettlement(
      request,
      Promise.resolve(request.failure()?.errorText ?? "failed"),
    );
  });

  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.headers()["x-tsr-serverfn"] !== "true") {
      await route.fallback();
      return;
    }
    pausedRequests.add(request);
    capturedCount += 1;
    if (capturedCount >= expectedPausedCount) allPaused.resolve();
    await releaseGate.promise;
    if (!pausedRequests.has(request)) return;
    await route.continue().catch(() => {});
  });

  return {
    allPaused: allPaused.promise,
    release: () => releaseGate.resolve(),
    requests,
    settled: settled.promise,
    settledStatuses,
  };
}

test("retains keyboard focus through full-document hydration and keyboard activation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const scriptRequested = deferred();
  const releaseScripts = deferred();

  await page.route("**/assets/*.js", async (route) => {
    scriptRequested.resolve();
    await releaseScripts.promise;
    await route.continue();
  });

  await page.goto("/", { waitUntil: "commit" });
  const dark = page.getByRole("button", { exact: true, name: "Dark" });
  const light = page.getByRole("button", { exact: true, name: "Light" });
  await expect(dark).toBeVisible();
  await scriptRequested.promise;

  // Before hydration: focus the SSR button and capture its exact DOM node.
  await expect(page.locator("[data-fig-tanstack-start-hydrated]")).toHaveCount(
    0,
  );
  await expect(dark).toHaveAttribute("aria-pressed", "false");
  const originalDark = await dark.elementHandle();
  if (originalDark === null) {
    throw new Error("Expected SSR Dark theme button.");
  }
  await dark.focus();
  await expect(dark).toBeFocused();

  // Release the client module bundle and wait for hydration to complete.
  releaseScripts.resolve();
  await page.locator("[data-fig-tanstack-start-hydrated]").waitFor();

  // The hydrated tree reuses the SSR button and retains keyboard focus.
  expect(
    await originalDark.evaluate(
      (element) => element.isConnected && element === document.activeElement,
    ),
  ).toBe(true);
  await expect(dark).toBeFocused();
  await expect(dark).toHaveAttribute("aria-pressed", "false");

  // Activate via keyboard Space without re-focusing or clicking via locator.
  await page.keyboard.press("Space");
  await expect(dark).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveClass(/(^| )dark( |$)/);
  expect(
    await originalDark.evaluate(
      (element) => element.isConnected && element === document.activeElement,
    ),
  ).toBe(true);
  await expect(dark).toBeFocused();

  // Move focus to the adjacent SSR button with Shift+Tab and activate via Enter.
  const originalLight = await light.elementHandle();
  if (originalLight === null) {
    throw new Error("Expected Light theme button.");
  }
  await page.keyboard.press("Shift+Tab");
  await expect(light).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(light).toHaveAttribute("aria-pressed", "true");
  await expect(dark).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("html")).toHaveClass(/(^| )light( |$)/);
  expect(
    await originalLight.evaluate(
      (element) => element.isConnected && element === document.activeElement,
    ),
  ).toBe(true);
  await expect(light).toBeFocused();

  expect(errors()).toEqual([]);
});

test("ignores delayed non-blocking route responses arriving after Back navigation", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);

  await page.goto("/posts");
  await page.locator("[data-fig-tanstack-start-hydrated]").waitFor();
  await expect(
    page.getByRole("heading", { level: 1, name: "Posts" }),
  ).toBeVisible();

  const gate = await installServerFnGate(page, 2);

  // Navigate A (/posts) -> B (/asset-lab) and pause B's server responses.
  await page.getByRole("link", { exact: true, name: "Assets" }).click();
  await expect(page).toHaveURL(/\/asset-lab$/);
  await expect(page.locator("[data-asset-lab-pending]")).toBeVisible();
  await gate.allPaused;
  expect(gate.requests).toHaveLength(2);

  // Navigate Back to A (/posts) while B's responses are still held.
  await page.goBack();
  await expect(page).toHaveURL(/\/posts$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Posts" }),
  ).toBeVisible();
  await expect(page.locator("[data-asset-lab-pending]")).toHaveCount(0);
  await expect(page.locator("[data-asset-lab]")).toHaveCount(0);

  const postLink = page.getByRole("link", { name: "Adapter-first routing" });
  await postLink.focus();
  await expect(postLink).toBeFocused();
  // No response succeeded before release (unmounted subscribers may abort cleanly).
  expect(gate.settledStatuses).not.toContain(200);

  // Release B's delayed responses and wait deterministically for settlement.
  gate.release();
  await gate.settled;
  await flushBrowserFrames(page);

  expect(gate.settledStatuses).toHaveLength(2);
  expect(gate.settledStatuses).toContain(200);
  await expect(page).toHaveURL(/\/posts$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Posts" }),
  ).toBeVisible();
  await expect(page.locator("[data-asset-lab]")).toHaveCount(0);
  await expect(page.locator("[data-asset-lab-pending]")).toHaveCount(0);
  await expect(postLink).toBeFocused();
  expect(gate.requests).toHaveLength(2);
  expect(errors()).toEqual([]);
});

for (const scenario of [
  {
    exact: false,
    forbiddenSelector: "[data-server-post]",
    label: "Payload route loader",
    linkName: "Adapter-first routing",
    targetUrl: /\/posts\/2$/,
  },
  {
    exact: true,
    forbiddenSelector: '[data-data-value="Remote server"]',
    label: "server-function route loader",
    linkName: "Data",
    targetUrl: /\/data$/,
  },
] as const) {
  test(`ignores delayed blocking ${scenario.label} response arriving after Back navigation`, async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);

    await page.goto("/posts");
    await page.locator("[data-fig-tanstack-start-hydrated]").waitFor();
    await expect(page).toHaveURL(/\/posts$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Posts" }),
    ).toBeVisible();

    const gate = await installServerFnGate(page, 1);

    // Navigate A (/posts) -> B whose ensureRouteData loader response is paused.
    await page
      .getByRole("link", { exact: scenario.exact, name: scenario.linkName })
      .click();
    await expect(page).toHaveURL(scenario.targetUrl);
    await gate.allPaused;
    expect(gate.requests).toHaveLength(1);

    // Navigate Back to A (/posts) while B's loader response is still held.
    await page.goBack();
    await expect(page).toHaveURL(/\/posts$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Posts" }),
    ).toBeVisible();
    await expect(page.locator(scenario.forbiddenSelector)).toHaveCount(0);

    const postLink = page.getByRole("link", { name: "Adapter-first routing" });
    await postLink.focus();
    await expect(postLink).toBeFocused();
    expect(gate.settledStatuses).toEqual([]);

    // Release B's delayed response and wait deterministically for settlement.
    gate.release();
    await gate.settled;
    await flushBrowserFrames(page);

    expect(gate.settledStatuses).toEqual([200]);
    await expect(page).toHaveURL(/\/posts$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Posts" }),
    ).toBeVisible();
    await expect(page.locator(scenario.forbiddenSelector)).toHaveCount(0);
    await expect(postLink).toBeFocused();
    expect(gate.requests).toHaveLength(1);
    expect(errors()).toEqual([]);
  });
}
