import { expect, type Page, test } from "@playwright/test";

test("reveals staged streaming arrival deterministically while preserving early client state", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const gates = {
    comments: "staged-comments",
    dashboard: "staged-dashboard",
    forecast: "staged-forecast",
    post: "staged-post",
    weather: "staged-weather",
  };

  const query = new URLSearchParams({
    "fig-e2e-comments-gate": gates.comments,
    "fig-e2e-dashboard-gate": gates.dashboard,
    "fig-e2e-forecast-gate": gates.forecast,
    "fig-e2e-post-gate": gates.post,
    "fig-e2e-weather-gate": gates.weather,
  });

  await page.goto(`/?${query.toString()}`, { waitUntil: "commit" });
  await expect(page.locator("body")).toHaveAttribute(
    "data-fig-resource-demo",
    "ready",
  );

  // Simulated timing is explicitly disclosed (never framed as a benchmark).
  await expect(page.locator("[data-simulated-timing]")).toContainText(
    "Simulated local delays",
  );
  await expect(page.locator("[data-simulated-timing]")).toContainText(
    "not a benchmark",
  );

  // Stage 1: App shell is interactive at 0ms before any server payload lands.
  await expect(stagePill(page, "shell")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(stagePill(page, "dashboard")).toHaveAttribute(
    "data-stage-status",
    "pending",
  );
  await expect(page.locator('[data-dashboard-state="loading"]')).toBeVisible();

  const shellNote = page.locator("[data-shell-note]");
  await shellNote.fill("Morning triage note");
  await expect(shellNote).toHaveValue("Morning triage note");

  // Stage 2: Release dashboard frame — nested regions remain dashed wireframes.
  await releaseGate(page, gates.dashboard);
  await expect(page.locator("[data-dashboard-render]")).toBeVisible();
  await expect(stagePill(page, "dashboard")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(page.locator('[data-resource-state="loading"]')).toBeVisible();
  await expect(page.locator('[data-weather-state="loading"]')).toBeVisible();
  await expect(shellNote).toHaveValue("Morning triage note");

  // Stage 3: Release post root — post + client island become interactive while
  // comments and weather are still streaming.
  await releaseGate(page, gates.post);
  await expect(page.locator('[data-resource-seed="1"]')).toBeVisible();
  await expect(stagePill(page, "post")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(
    page.locator('[data-resource-comments="pending"]'),
  ).toBeVisible();
  await expect(page.locator('[data-weather-state="loading"]')).toBeVisible();

  const likeButton = page.locator('[data-like-island="post-1"]');
  const pinButton = page.locator('[data-island-pin="post-1"]');
  const islandNote = page.locator('[data-island-note="post-1"]');
  await likeButton.click();
  await likeButton.click();
  await pinButton.click();
  await islandNote.fill("Keep during stream");

  await expect(likeButton).toHaveText("Like (2)");
  await expect(pinButton).toHaveAttribute("data-pinned", "true");
  await expect(islandNote).toHaveValue("Keep during stream");

  // Stage 4: Release comments hole — fills in-place without disturbing island.
  await releaseGate(page, gates.comments);
  await expect(page.locator('[data-resource-comments="ready"]')).toContainText(
    "First comment 1",
  );
  await expect(stagePill(page, "comments")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(likeButton).toHaveText("Like (2)");
  await expect(pinButton).toHaveAttribute("data-pinned", "true");
  await expect(islandNote).toHaveValue("Keep during stream");

  // Stage 5: Release weather root — deterministic reading + unit island arrive
  // while the hourly outlook hole is still pending.
  await releaseGate(page, gates.weather);
  await expect(page.locator("[data-weather-reading]")).toBeVisible();
  await expect(stagePill(page, "weather")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(page.locator('[data-weather-forecast="pending"]')).toBeVisible();

  const unitToggle = page.locator("[data-weather-unit-toggle]");
  await expect(unitToggle).toHaveAttribute("data-unit", "C");
  await unitToggle.click();
  await expect(unitToggle).toHaveAttribute("data-unit", "F");
  await expect(page.locator('[data-weather-converted="F"]')).toContainText(
    "°F",
  );

  // Stage 6: Release weather outlook hole — every stage ready, all client
  // state preserved across every layer.
  await releaseGate(page, gates.forecast);
  await expect(page.locator('[data-weather-forecast="ready"]')).toContainText(
    "+1h",
  );
  await expect(stagePill(page, "forecast")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );

  await expect(shellNote).toHaveValue("Morning triage note");
  await expect(likeButton).toHaveText("Like (2)");
  await expect(pinButton).toHaveAttribute("data-pinned", "true");
  await expect(islandNote).toHaveValue("Keep during stream");
  await expect(unitToggle).toHaveAttribute("data-unit", "F");
  expect(errors()).toEqual([]);
});

test("refreshes each region independently with deterministic data while retaining all interactive state", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const requests = {
    dashboard: 0,
    post: 0,
    weather: 0,
  };

  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname === "/dashboard-payload") requests.dashboard += 1;
    if (pathname === "/resource-payload") requests.post += 1;
    if (pathname === "/weather-payload") requests.weather += 1;
  });

  await page.goto("/", { waitUntil: "commit" });
  await expect(stagePill(page, "comments")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(stagePill(page, "forecast")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );

  const shellNote = page.locator("[data-shell-note]");
  const likeButton = page.locator('[data-like-island="post-1"]');
  const pinButton = page.locator('[data-island-pin="post-1"]');
  const islandNote = page.locator('[data-island-note="post-1"]');
  const unitToggle = page.locator("[data-weather-unit-toggle]");
  const convertedTemp = page.locator("[data-weather-converted]");

  // Populate interactive state in all three layers.
  await shellNote.fill("Daily queue review");
  await likeButton.click();
  await likeButton.click();
  await likeButton.click();
  await pinButton.click();
  await islandNote.fill("Post draft survives");
  await unitToggle.click();

  await expect(likeButton).toHaveText("Like (3)");
  await expect(unitToggle).toHaveAttribute("data-unit", "F");

  const dashboardBefore = Number(
    await page
      .locator("[data-dashboard-render]")
      .getAttribute("data-dashboard-render"),
  );
  const postBefore = Number(
    await page.locator("[data-post-render]").getAttribute("data-post-render"),
  );
  const weatherBefore = Number(
    await page
      .locator("[data-weather-reading]")
      .getAttribute("data-weather-reading"),
  );
  const tempBefore = await convertedTemp.textContent();
  const countsBeforeWeather = { ...requests };

  // 1. Refresh weather alone: only /weather-payload fires, weather advances
  //    deterministically, °F preference stays active, post & dashboard untouched.
  const refreshWeather = page.locator('[data-resource-refresh="weather"]');
  await refreshWeather.click();
  await expect(refreshWeather).toHaveAttribute("data-refresh-state", "idle");
  await expect(page.locator('[data-weather-forecast="ready"]')).toBeVisible();

  expect(requests.weather).toBe(countsBeforeWeather.weather + 1);
  expect(requests.post).toBe(countsBeforeWeather.post);
  expect(requests.dashboard).toBe(countsBeforeWeather.dashboard);

  await expect(page.locator("[data-weather-reading]")).toHaveAttribute(
    "data-weather-reading",
    String(weatherBefore + 1),
  );
  await expect(unitToggle).toHaveAttribute("data-unit", "F");
  await expect(convertedTemp).toContainText("°F");
  await expect(convertedTemp).not.toHaveText(tempBefore ?? "");
  await expect(page.locator("[data-post-render]")).toHaveAttribute(
    "data-post-render",
    String(postBefore),
  );
  await expect(page.locator("[data-dashboard-render]")).toHaveAttribute(
    "data-dashboard-render",
    String(dashboardBefore),
  );

  // 2. Refresh post alone: only /resource-payload fires, post server render
  //    advances while its own client island keeps likes, pin, and typed note.
  const countsBeforePost = { ...requests };
  const refreshPost = page.locator('[data-resource-refresh="post"]');
  await refreshPost.click();
  await expect(refreshPost).toHaveAttribute("data-refresh-state", "idle");
  await expect(page.locator('[data-resource-comments="ready"]')).toBeVisible();

  expect(requests.post).toBe(countsBeforePost.post + 1);
  expect(requests.weather).toBe(countsBeforePost.weather);
  expect(requests.dashboard).toBe(countsBeforePost.dashboard);

  await expect(page.locator("[data-post-render]")).toHaveAttribute(
    "data-post-render",
    String(postBefore + 1),
  );
  await expect(likeButton).toHaveText("Like (3)");
  await expect(pinButton).toHaveAttribute("data-pinned", "true");
  await expect(islandNote).toHaveValue("Post draft survives");
  await expect(page.locator("[data-weather-reading]")).toHaveAttribute(
    "data-weather-reading",
    String(weatherBefore + 1),
  );

  // 3. Refresh dashboard frame alone: only /dashboard-payload fires, outer
  //    render advances while both inner regions & all client state survive.
  const countsBeforeDashboard = { ...requests };
  const refreshDashboard = page.locator('[data-resource-refresh="dashboard"]');
  await refreshDashboard.click();
  await expect(refreshDashboard).toHaveAttribute("data-refresh-state", "idle");

  expect(requests.dashboard).toBe(countsBeforeDashboard.dashboard + 1);
  expect(requests.post).toBe(countsBeforeDashboard.post);
  expect(requests.weather).toBe(countsBeforeDashboard.weather);

  await expect(page.locator("[data-dashboard-render]")).toHaveAttribute(
    "data-dashboard-render",
    String(dashboardBefore + 1),
  );
  await expect(shellNote).toHaveValue("Daily queue review");
  await expect(likeButton).toHaveText("Like (3)");
  await expect(pinButton).toHaveAttribute("data-pinned", "true");
  await expect(islandNote).toHaveValue("Post draft survives");
  await expect(unitToggle).toHaveAttribute("data-unit", "F");
  expect(errors()).toEqual([]);
});

test("replays the full staged arrival while keeping the shell scratchpad live", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);

  await page.goto("/", { waitUntil: "commit" });
  await expect(stagePill(page, "forecast")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );

  const shellNote = page.locator("[data-shell-note]");
  await shellNote.fill("Survives full replay");

  await page.locator('[data-resource-nav="replay"]').click();
  await expect(page.locator('[data-dashboard-state="loading"]')).toBeVisible();
  await expect(shellNote).toHaveValue("Survives full replay");

  await expect(stagePill(page, "dashboard")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(stagePill(page, "comments")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(stagePill(page, "forecast")).toHaveAttribute(
    "data-stage-status",
    "ready",
  );
  await expect(shellNote).toHaveValue("Survives full replay");
  expect(errors()).toEqual([]);
});

test("streams real codec=json2 arrivals incrementally, respects manual selection, and matches network bytes verbatim", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const requestCounts = new Map<string, number>();

  await page.request.delete("/fig-e2e/sent-payloads");
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      pathname === "/dashboard-payload" ||
      pathname === "/resource-payload" ||
      pathname === "/weather-payload"
    ) {
      requestCounts.set(pathname, (requestCounts.get(pathname) ?? 0) + 1);
    }
  });

  const gates = {
    comments: "wire-comments",
    dashboard: "wire-dashboard",
    forecast: "wire-forecast",
    post: "wire-post",
    weather: "wire-weather",
  };

  const query = new URLSearchParams({
    "fig-e2e-comments-gate": gates.comments,
    "fig-e2e-dashboard-gate": gates.dashboard,
    "fig-e2e-forecast-gate": gates.forecast,
    "fig-e2e-post-gate": gates.post,
    "fig-e2e-weather-gate": gates.weather,
  });

  await page.goto(`/?${query.toString()}`, { waitUntil: "commit" });
  await expect(page.locator("[data-wire-inspector]")).toBeVisible();

  // Release dashboard & post roots while keeping comments & weather held open.
  await releaseGate(page, gates.dashboard);
  await releaseGate(page, gates.post);

  const postRow = page.locator('[data-wire-correlates="post"]').first();
  // Early Post arrival appears BEFORE late Comments hole resolves.
  await expect(postRow).toBeVisible();
  await expect(page.locator('[data-wire-correlates="comments"]')).toHaveCount(
    0,
  );
  await expect(page.locator("[data-wire-content-type]")).toContainText("json2");
  await expect(page.locator("[data-wire-selected-label]")).toHaveText("Post");

  // Pin Post by clicking it: subsequent arrivals must NOT steal selection.
  await postRow.click();
  await expect(postRow).toHaveAttribute("data-wire-selected", "true");

  // Release Comments, Weather, and Outlook while Post is pinned.
  await releaseGate(page, gates.comments);
  await expect(page.locator('[data-wire-correlates="comments"]')).toBeVisible();
  await expect(postRow).toHaveAttribute("data-wire-selected", "true");
  await expect(page.locator("[data-wire-selected-label]")).toHaveText("Post");
  await expect(page.locator("[data-wire-follow-latest]")).toBeVisible();

  await releaseGate(page, gates.weather);
  await expect(page.locator('[data-wire-correlates="weather"]')).toBeVisible();
  await expect(page.locator('[data-wire-correlates="forecast"]')).toHaveCount(
    0,
  );

  await releaseGate(page, gates.forecast);
  await expect(page.locator('[data-wire-correlates="forecast"]')).toBeVisible();
  // Still pinned on Post until user opts back into following latest.
  await expect(page.locator("[data-wire-selected-label]")).toHaveText("Post");

  // Clicking "Follow latest" jumps to Outlook and resumes auto-follow.
  await page.locator("[data-wire-follow-latest]").click();
  await expect(page.locator("[data-wire-selected-label]")).toHaveText(
    "Outlook",
  );
  await expect(page.locator("[data-wire-follow-latest]")).toHaveCount(0);

  // Verify zero extra fetches and byte-for-byte match against exact server wire bytes.
  await page.locator("[data-wire-format-toggle]").click();
  await expect(page.locator("[data-wire-inspector]")).toHaveAttribute(
    "data-wire-mode",
    "raw",
  );

  const sentInitial = await fetchSentPayloads(page);
  for (const [region, pathname] of [
    ["dashboard", "/dashboard-payload"],
    ["post", "/resource-payload"],
    ["weather", "/weather-payload"],
  ] as const) {
    expect(requestCounts.get(pathname)).toBe(1);
    const matches = sentInitial.filter((entry) => entry.pathname === pathname);
    expect(matches).toHaveLength(1);
    expect(matches[0]!.contentType).toBe(
      "text/x-fig-payload; codec=json2; charset=utf-8",
    );
    const displayed = await collectRawStreamText(page, region, "initial");
    expect(displayed).toBe(matches[0]!.body.trimEnd());
  }

  // Return to auto-follow, then trigger an isolated Weather refresh.
  await page.locator('[data-wire-correlates="dashboard"]').first().click();
  await page.locator("[data-wire-follow-latest]").click();
  await page.locator('[data-resource-refresh="weather"]').click();
  const refreshedWeatherRow = page.locator(
    '[data-wire-correlates="weather"][data-wire-trigger="refresh"]',
  );
  const refreshedOutlookRow = page.locator(
    '[data-wire-correlates="forecast"][data-wire-trigger="refresh"]',
  );
  await expect(refreshedWeatherRow).toBeVisible();
  await expect(refreshedOutlookRow).toBeVisible();
  // Auto-follow lands on the refreshed Outlook arrival without touching Post/Dashboard.
  await expect(refreshedOutlookRow).toHaveAttribute(
    "data-wire-selected",
    "true",
  );
  await expect(page.locator('[data-wire-region="post"]')).toHaveCount(2);
  await expect(page.locator('[data-wire-region="dashboard"]')).toHaveCount(1);

  const sentAfterRefresh = await fetchSentPayloads(page);
  const weatherSent = sentAfterRefresh.filter(
    (entry) => entry.pathname === "/weather-payload",
  );
  expect(weatherSent).toHaveLength(2);
  const refreshedDisplayed = await collectRawStreamText(
    page,
    "weather",
    "refresh",
  );
  expect(refreshedDisplayed).toBe(weatherSent[1]!.body.trimEnd());

  // Replay clears previous run's rows with no stale arrivals remaining.
  await page.locator('[data-resource-nav="replay"]').click();
  await expect(page.locator("[data-wire-inspector]")).toHaveAttribute(
    "data-wire-epoch",
    "1",
  );
  await expect(page.locator('[data-wire-trigger="initial"]')).toHaveCount(0);
  await expect(page.locator('[data-wire-trigger="refresh"]')).toHaveCount(0);
  await expect(
    page.locator(
      '[data-wire-correlates="forecast"][data-wire-trigger="replay"]',
    ),
  ).toBeVisible();
  await expect(
    page.locator(
      '[data-wire-correlates="comments"][data-wire-trigger="replay"]',
    ),
  ).toBeVisible();
  expect(errors()).toEqual([]);
});

test("handles split chunks and multi-byte UTF-8 boundaries safely without corrupting wire JSON", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.request.delete("/fig-e2e/sent-payloads");

  // 19-byte chunks intentionally slice JSON records and multi-byte UTF-8
  // characters (°C, —, ·, …) across arbitrary chunk boundaries.
  await page.goto("/?fig-e2e-chunk-bytes=19", { waitUntil: "commit" });
  await expect(page.locator('[data-wire-correlates="comments"]')).toBeVisible();
  await expect(page.locator('[data-wire-correlates="forecast"]')).toBeVisible();

  await page.locator("[data-wire-format-toggle]").click();
  await expect(page.locator("[data-wire-inspector]")).toHaveAttribute(
    "data-wire-mode",
    "raw",
  );

  const sent = await fetchSentPayloads(page);
  for (const [region, pathname] of [
    ["dashboard", "/dashboard-payload"],
    ["post", "/resource-payload"],
    ["weather", "/weather-payload"],
  ] as const) {
    const matches = sent.filter((entry) => entry.pathname === pathname);
    expect(matches).toHaveLength(1);
    const displayed = await collectRawStreamText(page, region, "initial");
    expect(displayed).toBe(matches[0]!.body.trimEnd());
    for (const line of displayed.split("\n")) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  }

  // Confirm multi-byte UTF-8 strings rendered cleanly in both UI and wire JSON.
  await expect(page.locator("[data-weather-report]")).toContainText("°C");
  await expect(page.locator("[data-resource-audit]")).toContainText("—");
  expect(errors()).toEqual([]);
});

async function collectRawStreamText(
  page: Page,
  region: "dashboard" | "post" | "weather",
  trigger: string,
): Promise<string> {
  const rows = page.locator(
    `[data-wire-region="${region}"][data-wire-trigger="${trigger}"]`,
  );
  const count = await rows.count();
  const chunks: string[] = [];
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    await row.click();
    await expect(row).toHaveAttribute("data-wire-selected", "true");
    chunks.push(await page.locator("[data-wire-json]").innerText());
  }
  return chunks.join("\n");
}

interface SentPayloadRecord {
  body: string;
  contentType: string;
  pathname: string;
  url: string;
}

async function fetchSentPayloads(page: Page): Promise<SentPayloadRecord[]> {
  const response = await page.request.get("/fig-e2e/sent-payloads");
  expect(response.ok()).toBe(true);
  return (await response.json()) as SentPayloadRecord[];
}

function stagePill(page: Page, stage: string) {
  return page.locator(`[data-stage="${stage}"]`);
}

async function releaseGate(page: Page, gate: string): Promise<void> {
  const response = await page.request.post(`/fig-e2e/release?gate=${gate}`);
  expect(response.ok()).toBe(true);
}

function collectBrowserErrors(page: Page): () => string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(String(error));
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return () => errors;
}
