import type { FigNode } from "@bgub/fig";
import type { ServerPreloadHeaderOptions } from "@bgub/fig-server";
import {
  renderToPayloadStream,
  type PayloadRenderOptions,
} from "@bgub/fig-server/payload";
import type { Register } from "@tanstack/router-core";
import {
  createServerEntry as createCoreServerEntry,
  createStartHandler,
  type CreateStartHandlerOptions,
  type RequestHandler,
} from "@tanstack/start-server-core";
import { compiledPayloadAssets } from "./payload-assets.ts";
import {
  renderRouterToStream,
  type RenderRouterToStreamOptions,
} from "./server-renderer.tsx";
import { getStartContext } from "./start-context.ts";
import { compiledIsomorphicReferenceAssets } from "virtual:fig-tanstack-start/payload-manifest";

export { renderRouterToStream };
export type { RenderRouterToStreamOptions };
export { handleStartError } from "@tanstack/start-server-core";

export interface ServerEntry {
  fetch: RequestHandler<Register>;
}

export const createServerEntry: (entry: ServerEntry) => ServerEntry =
  createCoreServerEntry<Register>;

export interface CreateFigStartHandlerOptions extends Omit<
  CreateStartHandlerOptions,
  "handler"
> {
  preloadHeader?: boolean | ServerPreloadHeaderOptions;
}

export function createFigStartHandler({
  preloadHeader = false,
  ...options
}: CreateFigStartHandlerOptions = {}): RequestHandler<Register> {
  const fetch = createStartHandler({
    ...options,
    handler:
      preloadHeader === false
        ? renderRouterToStream
        : (context) => renderRouterToStream({ ...context, preloadHeader }),
  });
  return createServerEntry({ fetch }).fetch;
}

export function renderPayloadResponse(
  node: FigNode,
  options: Omit<
    PayloadRenderOptions,
    "clientReferenceAssets" | "componentAssets"
  > = {},
): Response {
  const payload = renderToPayloadStream(node, {
    ...options,
    clientReferenceAssets: compiledIsomorphicReferenceAssets,
    componentAssets: compiledPayloadAssets,
    signal: options.signal ?? requestAbortSignal(),
  });
  void payload.allReady.catch(() => undefined);
  return new Response(payload.stream, {
    headers: { "content-type": payload.contentType },
  });
}

// TanStack server-function handlers receive no abort signal; the incoming
// request in Start's storage context is the render's abort authority.
function requestAbortSignal(): AbortSignal | undefined {
  const context = getStartContext({ throwIfNotFound: false });
  const request =
    (typeof context === "object" || typeof context === "function") &&
    context !== null
      ? (context as { request?: unknown }).request
      : undefined;
  return request instanceof Request ? request.signal : undefined;
}
