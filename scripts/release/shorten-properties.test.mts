import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";

import { workspacePath } from "../lib/fig-source-aliases.ts";
import { reconcilerProperties } from "../lib/shorten-properties.ts";

const names = new RegExp(`\\b(?:${reconcilerProperties.join("|")})\\b`);

// They have other names in the published reconciler.
void test("only the reconciler uses the properties that its build shortens", () => {
  const packages = workspacePath("packages/");
  // The others have no access to its objects.
  const files = globSync(
    "fig{,-dom,-devtools,-reconciler,-refresh}/{src,dist}/**/*.{ts,tsx}",
    { cwd: packages },
  );
  const outside = files.filter(
    (file) =>
      !/\.test\.|test-utils/.test(file) &&
      (file.endsWith(".d.ts") || !file.startsWith("fig-reconciler/")),
  );
  assert(outside.length > 50);

  for (const file of outside) {
    const code = readFileSync(packages + file, "utf8")
      .replaceAll(/\/\*[^]*?\*\//g, "")
      .replaceAll(/\/\/.*$/gm, "");
    const used = code.split("\n").filter((line) => names.test(line));
    assert.deepEqual(used, [], file);
  }
});
