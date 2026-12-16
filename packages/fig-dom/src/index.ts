/**
 * Browser DOM rendering APIs for Fig applications.
 *
 * @module
 */
import type { FigNode, FigPortal, Key } from "@bgub/fig";
import {
  createPortalNode,
  type FigDataStore,
  readBrowser as readBrowserDuringRender,
} from "@bgub/fig/internal";
import type {
  FigRoot,
  FigRootOptions,
  RecoverableErrorInfo,
} from "@bgub/fig-reconciler";
import { composeBind, hostBinding } from "./bind.ts";
import {
  type EventCallback,
  type EventOptions,
  on,
} from "./event-descriptor.ts";
import { type Container, registerRoot, unregisterRoot } from "./events.ts";
import { attachHydration, registerHydrationRoot } from "./hydration.ts";
import { getDomRenderer } from "./renderer.ts";
import { adoptStreamedData } from "./streamed-data.ts";

export { insertAssetResources } from "./asset-resources.ts";
export type { Bind, Binding, HostBinding } from "./bind.ts";
export { composeBind, hostBinding };
export { type EventCallback, type EventOptions, on };
export type {
  EmptyPropValue,
  HostIntrinsicElements,
  HostProps,
  HostStyle,
} from "./jsx.ts";
export {
  createPayloadComponent,
  type PayloadComponent,
  type PayloadComponentLoadContext,
  type PayloadComponentLoader,
  type PayloadComponentOptions,
  type PayloadSource,
} from "./payload-component.ts";

export type { Container, FigRoot, FigRootOptions, RecoverableErrorInfo };

/** Describes why a component requires browser rendering. */
export type BrowserRenderReason = string | (() => unknown);

/**
 * Leaves the closest server-rendered Suspense boundary in its fallback state
 * so this component can render in the browser. This is a no-op during browser
 * rendering. A lazy reason is evaluated only by the server.
 */
export function readBrowser(reason?: BrowserRenderReason): void {
  readBrowserDuringRender(reason);
}

/** The flush sync. */
export function flushSync<T>(this: void, callback: () => T): T {
  return getDomRenderer().flushSync(callback);
}

/** Creates root. */
export function createRoot(
  container: Container,
  options?: FigRootOptions,
): FigRoot {
  const root = getDomRenderer().createRoot(container, options);
  registerRoot(container, (callback) => root.data.run(callback));
  return withEventTeardown(root, container);
}

/** Hydrates root. */
export function hydrateRoot(
  container: Container,
  children: FigNode,
  options?: FigRootOptions,
): FigRoot {
  attachHydration();
  const renderer = getDomRenderer();
  const root = renderer.hydrateRoot(container, children, options);
  registerRoot(container, (callback) => root.data.run(callback));
  registerHydrationRoot(container, (target, priority) =>
    renderer.hydrateTarget(container, target, priority),
  );
  // The root's handle is its renderer store, which accepts streamed rows.
  return withEventTeardown(
    root,
    container,
    adoptStreamedData(
      container,
      options?.identifierPrefix ?? "",
      root.data as FigDataStore,
    ),
  );
}

/** Creates portal. */
export function createPortal(
  children: FigNode,
  container: Container,
  key: Key | null = null,
): FigPortal<Container> {
  return createPortalNode(children, container, key);
}

// Event routing lives outside the reconciler, so root teardown owns both.
function withEventTeardown(
  root: FigRoot,
  container: Container,
  release?: () => void,
): FigRoot {
  return {
    ...root,
    unmount: () => {
      release?.();
      root.unmount();
      unregisterRoot(container);
    },
  };
}
