import { describe, expect, it } from "vitest";
import { defaultClientConditions, defaultServerConditions } from "vite";
import type { ConfigEnv, Plugin } from "vite";
import * as figVite from "./index.ts";

const { fig, figRefresh } = figVite;
const serveEnvironment: ConfigEnv = { command: "serve", mode: "development" };
const buildEnvironment: ConfigEnv = { command: "build", mode: "production" };

function requireFunction<T extends (...args: never[]) => unknown>(
  hook: T | { handler: T } | undefined,
): T {
  if (typeof hook === "function") return hook;
  if (hook !== undefined) return hook.handler;
  throw new Error("Expected a function plugin hook.");
}

function configHooks(plugin: Plugin) {
  return {
    config: requireFunction(plugin.config),
    environment: requireFunction(plugin.configEnvironment),
  };
}

describe("@bgub/fig-vite plugin", () => {
  it("exposes the complete integration and the focused refresh plugin", () => {
    expect(Object.keys(figVite)).toEqual(["fig", "figRefresh"]);
  });

  it("sets the Fig development gate from the Vite command", async () => {
    const [plugin] = fig();
    const hooks = configHooks(plugin);
    const serve = await hooks.config.call({} as never, {}, serveEnvironment);
    const build = await hooks.config.call({} as never, {}, buildEnvironment);

    expect(serve).toEqual({
      define: { __FIG_DEV__: "true" },
      ssr: { noExternal: [/^@bgub\/fig(?:$|[-/])/] },
    });
    expect(
      await hooks.environment.call(
        {} as never,
        "client",
        {
          consumer: "client",
          define: serve?.define,
        },
        serveEnvironment,
      ),
    ).toEqual({
      resolve: {
        conditions: [...defaultClientConditions, "fig-development"],
      },
    });
    expect(
      await hooks.environment.call(
        {} as never,
        "ssr",
        {
          consumer: "server",
          define: serve?.define,
        },
        serveEnvironment,
      ),
    ).toEqual({
      resolve: {
        conditions: [...defaultServerConditions, "fig-development"],
      },
    });
    expect(build).toEqual({
      define: { __FIG_DEV__: "false" },
      ssr: { noExternal: [/^@bgub\/fig(?:$|[-/])/] },
    });
    expect(
      await hooks.environment.call(
        {} as never,
        "client",
        {
          consumer: "client",
          define: build?.define,
        },
        buildEnvironment,
      ),
    ).toBeNull();

    const noExternal = serve?.ssr?.noExternal;
    expect(noExternal).toHaveLength(1);
    if (!Array.isArray(noExternal) || !(noExternal[0] instanceof RegExp)) {
      throw new Error(
        "Expected Fig's SSR exclusion to be a regular expression.",
      );
    }
    expect(noExternal[0].test("@bgub/fig")).toBe(true);
    expect(noExternal[0].test("@bgub/fig-dom/refresh")).toBe(true);
    expect(noExternal[0].test("@bgub/figure")).toBe(false);
  });

  it("preserves an explicit application development gate", async () => {
    const [plugin] = fig();
    const hooks = configHooks(plugin);

    expect(
      await hooks.config.call(
        {} as never,
        { define: { __FIG_DEV__: "true" } },
        buildEnvironment,
      ),
    ).toEqual({ ssr: { noExternal: [/^@bgub\/fig(?:$|[-/])/] } });
    expect(
      await hooks.environment.call(
        {} as never,
        "client",
        { define: { __FIG_DEV__: "true" } },
        buildEnvironment,
      ),
    ).toEqual({
      resolve: {
        conditions: [...defaultClientConditions, "fig-development"],
      },
    });

    await hooks.config.call(
      {} as never,
      { define: { __FIG_DEV__: "false" } },
      serveEnvironment,
    );
    expect(
      await hooks.environment.call(
        {} as never,
        "client",
        { define: { __FIG_DEV__: "false" } },
        serveEnvironment,
      ),
    ).toBeNull();
  });

  it("uses browser conditions for worker SSR environments", async () => {
    const [plugin] = fig();
    const hooks = configHooks(plugin);

    expect(
      await hooks.environment.call(
        {} as never,
        "ssr",
        { consumer: "server", define: { __FIG_DEV__: "true" } },
        { ...serveEnvironment, isSsrTargetWebworker: true },
      ),
    ).toEqual({
      resolve: {
        conditions: [...defaultClientConditions, "fig-development"],
      },
    });
  });

  it("rejects a development gate that cannot select a package artifact", () => {
    const [plugin] = fig();
    const hooks = configHooks(plugin);

    expect(() =>
      hooks.environment.call(
        {} as never,
        "client",
        { define: { __FIG_DEV__: "customDevelopmentGate" } },
        serveEnvironment,
      ),
    ).toThrow("must be the static value true or false");
  });

  it("connects the file-loaded runtime to the app's DOM adapter", () => {
    const [, plugin] = fig();
    const id = requireFunction(plugin.resolveId).call(
      {} as never,
      "virtual:fig-refresh",
      undefined,
      {} as never,
    );
    const code =
      typeof id !== "string"
        ? null
        : requireFunction(plugin.load).call({} as never, id);

    expect(code).toContain('from "/@fs/');
    expect(code).not.toContain('from "/@fs//');
    expect(code).not.toContain("\\");
    expect(code).toContain("fig-refresh");
    expect(code).toContain("isRefreshBoundary");
    expect(code).toContain(
      'import { domRefreshAdapter } from "@bgub/fig-dom/refresh"',
    );
    expect(code).toContain("injectRenderer(domRefreshAdapter)");
  });

  it("delegates the virtual runtime import to Vite resolution when aliased", async () => {
    const [, plugin] = fig();
    const resolveId = requireFunction(plugin.resolveId);
    const virtualId = resolveId.call(
      {} as never,
      "virtual:fig-refresh",
      undefined,
      {} as never,
    );
    const code = requireFunction(plugin.load).call(
      {} as never,
      virtualId as string,
    ) as string;
    const match = code.match(/from "(\/@fs\/[^"]+)"/);
    expect(match).not.toBeNull();
    const runtimeImport = match![1]!;

    const aliased = await resolveId.call(
      {
        resolve: async (source: string) =>
          source === "@bgub/fig-refresh"
            ? { id: "/workspace/packages/fig-refresh/src/index.ts" }
            : null,
      } as never,
      runtimeImport,
      virtualId as string,
      {} as never,
    );
    expect(aliased).toEqual({
      id: "/workspace/packages/fig-refresh/src/index.ts",
    });

    const fallback = await resolveId.call(
      { resolve: async () => null } as never,
      runtimeImport,
      virtualId as string,
      {} as never,
    );
    expect(fallback).toBeNull();
  });

  it("skips refresh transforms during SSR evaluation", async () => {
    const plugin = figRefresh();
    const transform = requireFunction(plugin.transform).bind({
      environment: { config: {} },
    } as never);
    const source = `export function Counter() {
  return <div />;
}`;

    expect(
      await transform(source, "/app/src/Counter.tsx", {
        moduleType: "js",
        ssr: true,
      }),
    ).toBeNull();
  });

  it("skips refresh transforms in server environments", async () => {
    const plugin = figRefresh();
    const transform = requireFunction(plugin.transform).bind({
      environment: { config: { consumer: "server" } },
    } as never);
    const source = `export function Counter() {
  return <div />;
}`;

    expect(await transform(source, "/app/src/Counter.tsx")).toBeNull();
  });

  it("preserves query strings in component family ids", async () => {
    const plugin = figRefresh();
    const transform = requireFunction(plugin.transform).bind({
      environment: { config: { consumer: "client" } },
    } as never);
    const source = `const SplitComponent = () => <div />;
export { SplitComponent as component };`;

    const result = await transform(
      source,
      "/app/src/routes/index.tsx?tsr-split=component",
    );
    expect(result).not.toBeNull();
    const code = typeof result === "string" ? result : result?.code;
    expect(code).toContain(
      '"/app/src/routes/index.tsx?tsr-split=component#SplitComponent"',
    );
    expect(code).toContain('__figBoundary(nextModule, ["component"])');
  });

  it("pre-filters pure helper/type modules while still instrumenting custom hooks", async () => {
    const plugin = figRefresh();
    const transform = requireFunction(plugin.transform).bind({
      environment: { config: { consumer: "client" } },
    } as never);

    expect(
      await transform(
        `export interface Config { ok: boolean }\nexport const answer = 42;`,
        "/app/src/types.ts",
      ),
    ).toBeNull();
    expect(
      await transform(
        `export function add(a: number, b: number) { return a + b; }`,
        "/app/src/math.ts",
      ),
    ).toBeNull();

    const hookResult = await transform(
      `import { useState } from "@bgub/fig";\nexport function useFlag() { return useState(false); }`,
      "/app/src/useFlag.ts",
    );
    expect(hookResult).not.toBeNull();
    const hookCode =
      typeof hookResult === "string" ? hookResult : hookResult?.code;
    expect(hookCode).toContain('__figSig(useFlag, "useState")');
  });

  it("skips refresh transforms when development behavior is disabled", async () => {
    const [, plugin] = fig();
    const transform = requireFunction(plugin.transform).bind({
      environment: { config: { define: { __FIG_DEV__: "false" } } },
    } as never);
    const source = `export function Counter() {
  return <div />;
}`;

    expect(await transform(source, "/app/src/Counter.tsx")).toBeNull();
  });
});
