import { expect, test } from "@playwright/test";
import { build } from "tsdown";
import {
  figSourceAliases,
  workspacePath,
} from "../../scripts/lib/fig-source-aliases.ts";
import { collectBrowserErrors } from "./browser-errors.ts";
import type {} from "./fixtures/streamed-suspense-context.ts";

let renderStreamedContextDocument: () => Promise<string>;

test.beforeAll(async () => {
  const [bundle] = await build({
    config: false,
    entry: [
      workspacePath("tests/browser/fixtures/streamed-suspense-context.ts"),
    ],
    alias: figSourceAliases(),
    define: { __FIG_DEV__: "false" },
    deps: { alwaysBundle: [/^@bgub\/fig/] },
    format: "esm",
    platform: "node",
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
    const mod = (await import(
      `data:text/javascript;base64,${Buffer.from(chunk.code).toString("base64")}`
    )) as { renderStreamedContextDocument: () => Promise<string> };
    renderStreamedContextDocument = mod.renderStreamedContextDocument;
  } finally {
    await bundle[Symbol.asyncDispose]();
  }
});

test("browser HTML parser preserves table, SVG, and MathML insertion contexts for streamed Suspense", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);

  const html = await renderStreamedContextDocument();
  await page.setContent(html);

  const snapshot = await page.evaluate(() => ({
    directBody: document.querySelector("#t-direct > #resolved-tbody td")
      ?.textContent,
    afterBody: document.querySelector("#t-direct > #after-tbody td")
      ?.textContent,
    beforeBare: document.querySelector("#t-bare #before-bare-tr td")
      ?.textContent,
    bareRow: document.querySelector("#t-bare #resolved-bare-tr td")
      ?.textContent,
    afterBare: document.querySelector("#t-bare > #after-bare-tbody td")
      ?.textContent,
    partialRow: document.querySelector(
      "#partial-table-host table tbody #resolved-partial-tr td",
    )?.textContent,
    partialDirectTbody: document.querySelector(
      "#partial-direct-table > #resolved-partial-tbody td",
    )?.textContent,
    rowText: document.querySelector("#t-parts tbody #resolved-tr td")
      ?.textContent,
    cellText: document.querySelector("#host-tr #resolved-td")?.textContent,
    colSpan: document
      .querySelector("#t-parts colgroup #resolved-col")
      ?.getAttribute("span"),
    circleNs: document.querySelector(
      "#svg-host #resolved-svg-g #resolved-circle",
    )?.namespaceURI,
    mathNs: document.querySelector("#math-host mrow #resolved-mi")
      ?.namespaceURI,
    mtextSpanNs: document.querySelector("#mtext-host #resolved-mtext-span")
      ?.namespaceURI,
    mtextGlyphNs: document.querySelector("#mtext-host #resolved-mglyph")
      ?.namespaceURI,
    leftoverStaging: document.querySelectorAll(
      "[id^='s-'], table[hidden], svg[aria-hidden], math[aria-hidden]",
    ).length,
  }));

  expect(snapshot).toEqual({
    directBody: "body:Ready",
    afterBody: "after",
    beforeBare: "before",
    bareRow: "bare:Ready",
    afterBare: "after-bare",
    partialRow: "partial:Ready",
    partialDirectTbody: "partial-tbody:Ready",
    rowText: "row:Ready",
    cellText: "cell:Ready",
    colSpan: "2",
    circleNs: "http://www.w3.org/2000/svg",
    mathNs: "http://www.w3.org/1998/Math/MathML",
    mtextSpanNs: "http://www.w3.org/1999/xhtml",
    mtextGlyphNs: "http://www.w3.org/1998/Math/MathML",
    leftoverStaging: 0,
  });
  expect(errors()).toEqual([]);
});
