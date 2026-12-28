import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { before, describe, it } from "node:test";

const execFileAsync = promisify(execFile);
const workspaceRoot = fileURLToPath(new URL("..", import.meta.url));

void describe("bench-reconciler", () => {
  // The benchmarks need this build too, and then find it in the cache. It can
  // take most of a minute on a busy CI machine, so no test's timeout covers it.
  before(async () => {
    await execFileAsync(
      "pnpm",
      [
        "exec",
        "turbo",
        "run",
        "build",
        "--filter=@bgub/fig-server...",
        "--filter=@bgub/fig-reconciler...",
      ],
      {
        cwd: workspaceRoot,
        env: { ...process.env, NODE_ENV: "production" },
        maxBuffer: 1024 * 1024 * 10,
      },
    );
  });

  void it(
    "releases unmounted Suspense samples in both runtimes",
    { timeout: 60_000 },
    async () => {
      await execFileAsync(
        process.execPath,
        ["--expose-gc", "benchmarks/fixtures/suspense-retention.mjs"],
        {
          cwd: workspaceRoot,
          env: { ...process.env, NODE_ENV: "production" },
          timeout: 60_000,
        },
      );
    },
  );

  void it(
    "writes paired Fig and React runtime results",
    { timeout: 60_000 },
    async () => {
      const tempDir = await mkdtemp(join(tmpdir(), "fig-bench-"));
      const reportPath = join(tempDir, "report.json");

      try {
        const { stdout } = await execFileAsync(
          "pnpm",
          [
            "bench",
            "--rows=4",
            "--samples=1",
            "--target-ms=1",
            "--max-iterations=1",
            `--json=${reportPath}`,
          ],
          {
            cwd: workspaceRoot,
            env: { ...process.env, NODE_ENV: "production" },
            maxBuffer: 1024 * 1024 * 10,
            timeout: 60_000,
          },
        );

        assert.match(stdout, /Fig rows\.initial-mount \(4\)/);
        assert.match(stdout, /React rows\.initial-mount \(4\)/);
        assert.match(stdout, /Fig vs React/);

        const report = JSON.parse(await readFile(reportPath, "utf8"));
        assert.ok(report.metadata.runtimes.includes("fig"));
        assert.ok(report.metadata.runtimes.includes("react"));

        const initialMountRuntimes = report.results
          .filter((result) => result.name === "rows.initial-mount")
          .map((result) => result.runtime)
          .sort();
        assert.deepEqual(initialMountRuntimes, ["fig", "react"]);

        for (const result of report.results) {
          assert.equal(typeof result.runtime, "string");
          assert.equal(typeof result.group, "string");
          assert.equal(typeof result.median, "number");
          assert.equal(typeof result.metricsTotalPerIteration, "number");
          assert.equal(typeof result.operationTotalPerIteration, "number");
        }
      } finally {
        await rm(tempDir, { force: true, recursive: true });
      }
    },
  );

  void it(
    "can filter benchmark groups and scenarios",
    { timeout: 60_000 },
    async () => {
      const tempDir = await mkdtemp(join(tmpdir(), "fig-bench-"));
      const reportPath = join(tempDir, "report.json");

      try {
        await execFileAsync(
          "pnpm",
          [
            "bench",
            "--group=payload",
            "--scenario=nested",
            "--rows=4",
            "--samples=1",
            "--target-ms=1",
            "--max-iterations=1",
            `--json=${reportPath}`,
          ],
          {
            cwd: workspaceRoot,
            env: { ...process.env, NODE_ENV: "production" },
            maxBuffer: 1024 * 1024 * 10,
            timeout: 60_000,
          },
        );

        const report = JSON.parse(await readFile(reportPath, "utf8"));
        assert.ok(report.results.length > 0);
        assert.ok(report.results.every((result) => result.group === "payload"));
        assert.ok(
          report.results.every((result) =>
            result.name.includes("payload.nested"),
          ),
        );
      } finally {
        await rm(tempDir, { force: true, recursive: true });
      }
    },
  );
});
