import { expect, test } from "@playwright/test";
import { build } from "tsdown";
import {
  figSourceAliases,
  workspacePath,
} from "../../scripts/lib/fig-source-aliases.ts";
import { collectBrowserErrors } from "./browser-errors.ts";
import type {} from "./fixtures/hydration-loads.ts";

let fixture: string;

test.beforeAll(async () => {
  const [bundle] = await build({
    config: false,
    entry: [workspacePath("tests/browser/fixtures/hydration-loads.ts")],
    alias: figSourceAliases(),
    define: { __FIG_DEV__: "false" },
    deps: { alwaysBundle: [/^@bgub\/fig/] },
    format: "iife",
    platform: "browser",
    dts: false,
    write: false,
    clean: false,
    logLevel: "silent",
  });
  try {
    expect(bundle.chunks).toHaveLength(1);
    const chunk = bundle.chunks[0];
    if (chunk.type !== "chunk")
      throw new Error("Expected a JavaScript fixture bundle.");
    fixture = chunk.code;
  } finally {
    await bundle[Symbol.asyncDispose]();
  }
});

// Only a real browser reloads embedded content and normalizes line breaks.
test("matching server HTML hydrates without a write or a second load", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ content: fixture });
  const results = await page.evaluate(async () => {
    const { hydrate, names } = window.hydrationLoads;
    return Object.fromEntries(
      await Promise.all(names.map(async (name) => [name, await hydrate(name)])),
    );
  });
  const untouched = { errors: [], loads: 0, sameElement: true, writes: 0 };
  expect(Object.keys(results)).toHaveLength(9);
  for (const [name, result] of Object.entries(results))
    expect(result, name).toEqual(untouched);
  expect(errors()).toEqual([]);
});
