import { fileURLToPath } from "node:url";
import { defaultClientConditions, defaultServerConditions } from "vite";
import type { Plugin } from "vite";

const VIRTUAL_ID = "virtual:fig-refresh";
const RESOLVED_VIRTUAL_ID = "\0virtual:fig-refresh";
const DEVELOPMENT_CONDITION = "fig-development";
const FIG_PACKAGE_PATTERN = /^@bgub\/fig(?:$|[-/])/;
const REFRESH_RUNTIME_IMPORT = viteFileImport(
  import.meta.resolve("@bgub/fig-refresh"),
);
// Resolve the adapter from the app graph so it owns the same DOM renderer and
// reconciler as the application.
const DOM_REFRESH_IMPORT = "@bgub/fig-dom/refresh";

export interface FigRefreshOptions {
  // Files to consider for the refresh transform. Defaults to JS/TS(X).
  include?: RegExp;
}

// Kept as a named alias for compatibility with the original public surface.
export type FigRefreshPlugin = Plugin;

export function fig(
  options: FigRefreshOptions = {},
): [Plugin, FigRefreshPlugin] {
  return [figConfig(), figRefresh(options)];
}

function figConfig(): Plugin {
  return {
    name: "fig:config",
    config(config, environment) {
      return {
        ...(config.define?.__FIG_DEV__ === undefined
          ? {
              define: {
                __FIG_DEV__: JSON.stringify(environment.command === "serve"),
              },
            }
          : {}),
        // Fig's renderer, server, and framework adapters share ambient state.
        // Keeping sibling packages in one SSR graph prevents an SSR packager
        // from splitting that state across independently evaluated modules.
        ssr: { noExternal: [FIG_PACKAGE_PATTERN] },
      };
    },
    configEnvironment(name, config, environment) {
      if (!developmentGate(config.define?.__FIG_DEV__)) return null;

      const clientEnvironment =
        environment.isSsrTargetWebworker === true ||
        (config.consumer ?? (name === "client" ? "client" : "server")) ===
          "client";
      const defaults = clientEnvironment
        ? defaultClientConditions
        : defaultServerConditions;
      return {
        resolve: {
          conditions: [
            ...new Set([
              ...(config.resolve?.conditions ?? defaults),
              DEVELOPMENT_CONDITION,
            ]),
          ],
        },
      };
    },
  };
}

function developmentGate(value: unknown): boolean {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error(
    "Fig's __FIG_DEV__ definition must be the static value true or false.",
  );
}

export function figRefresh(options: FigRefreshOptions = {}): FigRefreshPlugin {
  const include = options.include ?? /\.[jt]sx?$/;

  return {
    apply: "serve",
    enforce: "pre",
    name: "fig:refresh",
    resolveId(id, importer) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
      // Respect Vite aliases / app-graph resolution for @bgub/fig-refresh when
      // available so aliased monorepo setups don't split runtime state, falling
      // back to @bgub/fig-vite's own resolved copy under strict node_modules.
      if (
        id === REFRESH_RUNTIME_IMPORT &&
        importer === RESOLVED_VIRTUAL_ID &&
        typeof this.resolve === "function"
      ) {
        return this.resolve("@bgub/fig-refresh", undefined, {
          skipSelf: true,
        }).then((resolved) => resolved ?? null);
      }
      return null;
    },
    load(id) {
      return id === RESOLVED_VIRTUAL_ID ? virtualModuleCode() : null;
    },
    async transform(code, id, transformOptions) {
      if (
        transformOptions?.ssr === true ||
        this.environment?.config?.consumer === "server"
      ) {
        return null;
      }
      const gate = this.environment?.config?.define?.__FIG_DEV__;
      if (gate !== undefined && !developmentGate(gate)) return null;

      const clean = id.split("?")[0];
      if (
        clean.includes("/node_modules/") ||
        !include.test(clean) ||
        !mayContainRefreshTarget(code)
      ) {
        return null;
      }
      const { transformModule } = await import("./transform.ts");
      return transformModule(code, clean, id);
    },
  };
}

// The virtual runtime module: wires the renderer to the refresh runtime once,
// and exposes register/setSignature/isRefreshBoundary plus a microtask-batched
// refresh trigger.
function virtualModuleCode(): string {
  return `import { injectRenderer, isRefreshBoundary, performRefresh, register, setSignature } from ${JSON.stringify(
    REFRESH_RUNTIME_IMPORT,
  )};
import { domRefreshAdapter } from ${JSON.stringify(DOM_REFRESH_IMPORT)};

injectRenderer(domRefreshAdapter);

let queued = false;
export function enqueueRefresh() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    performRefresh();
  });
}

export { isRefreshBoundary, register, setSignature };
`;
}

const HAS_FUNCTION_SYNTAX = /\bfunction\b|=>/;
const HAS_REFRESH_CANDIDATE = /\b(?:[A-Z]|use[A-Z])|\bexport\s+default\b/;

// Fast pre-filter: skip Babel completely for pure data/type/lowercase-helper
// modules that cannot contain a component, custom hook, or default-exported
// component declaration.
function mayContainRefreshTarget(code: string): boolean {
  return HAS_FUNCTION_SYNTAX.test(code) && HAS_REFRESH_CANDIDATE.test(code);
}

function viteFileImport(url: string): string {
  const filePath = fileURLToPath(url).replaceAll("\\", "/");
  return `/@fs/${filePath.replace(/^\/+/, "")}`;
}
