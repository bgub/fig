/**
 * Streaming and prerendering APIs for rendering Fig trees on servers.
 *
 * @module
 */
import type { FigNode } from "@bgub/fig";
import {
  createServerRenderRequest,
  renderedHead,
  renderHtml,
} from "./renderer.ts";
import type {
  ServerDocumentRenderResult,
  ServerFragmentRenderResult,
  ServerPrerenderOptions,
  ServerPrerenderResult,
  ServerRenderOptions,
} from "./types.ts";

export {
  createRenderTreeCollector,
  type RenderTreeCollector,
  type RenderTreeKind,
  type RenderTreeNode,
} from "./render-tree.ts";

// The four render entry points form one grid: render + To + (Document?) +
// output form. Stream results are returned synchronously — a shell failure
// rejects `shellReady` (and the stream); there is no callback channel.

/** Renders to stream. */
export function renderToStream(
  node: FigNode,
  options: ServerRenderOptions = {},
): ServerFragmentRenderResult {
  return createServerRenderRequest(node, options);
}

/** Renders to document stream. */
export function renderToDocumentStream(
  node: FigNode,
  options: ServerRenderOptions = {},
): ServerDocumentRenderResult {
  const {
    getHead: _getHead,
    headReady: _headReady,
    ...result
  } = createServerRenderRequest(node, options, {
    document: true,
  });
  return result;
}

/**
 * The streamed output, buffered: awaits `allReady` and returns exactly what a
 * streaming client that keeps up would have received — including the inline
 * streaming runtime and boundary-reveal scripts when the tree suspends past
 * the shell. Right for caching responses and snapshotting wire output; it is
 * NOT React's `renderToString` (use `prerender` for settled, script-free
 * static markup).
 */
export async function renderToHtml(
  node: FigNode,
  options: ServerRenderOptions = {},
): Promise<string> {
  return (await renderHtml(node, options)).html;
}

/** Document-mode {@link renderToHtml}: the streamed document, buffered. */
export async function renderToDocumentHtml(
  node: FigNode,
  options: ServerRenderOptions = {},
): Promise<string> {
  return (await renderHtml(node, options, { document: true })).html;
}

/**
 * Settled static HTML: waits for all async work before flushing, so completed
 * Suspense content is emitted in logical position without streaming scripts.
 */
export async function prerender(
  node: FigNode,
  options: ServerPrerenderOptions = {},
): Promise<ServerPrerenderResult> {
  const document = options.document === true;
  const { html, request } = await renderHtml(node, options, {
    document,
    prerender: true,
  });

  return {
    data: request.dataStore.snapshot(),
    head: document ? "" : renderedHead(request),
    html,
  };
}

export type {
  ServerDocumentRenderResult,
  ServerErrorInfo,
  ServerErrorPayload,
  ServerFragmentRenderResult,
  ServerPreloadHeaderOptions,
  ServerPreloadHeaderResource,
  ServerPrerenderOptions,
  ServerPrerenderResult,
  ServerRenderOptions,
  ServerStreamDataOptions,
} from "./types.ts";
