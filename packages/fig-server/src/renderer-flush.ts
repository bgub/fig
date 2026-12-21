import type { FigDataHydrationEntry } from "@bgub/fig";
import {
  decodePayloadDataEntries,
  encodePayloadDataEntries,
  normalizeDataResourceKey,
  type PayloadDataHydrationEntry,
  type StreamedDataMarker,
  SUSPENSE_BROWSER_MARKER,
  SUSPENSE_CLIENT_MARKER,
  SUSPENSE_COMPLETED_MARKER,
  SUSPENSE_END_MARKER,
  SUSPENSE_PENDING_PREFIX,
} from "@bgub/fig/internal";
import { escapeAttribute, escapeScriptJson } from "./escaping.ts";
import {
  boundaryId,
  boundaryPlaceholderMarkup,
  jsString,
  placeholderId,
  placeholderMarkup,
  segmentContainerEndMarkup,
  segmentContainerStartMarkup,
  segmentId,
  writeRuntime as writeProtocolRuntime,
  writeScript as writeProtocolScript,
} from "./protocol.ts";
import type { Request, Segment, SuspenseBoundary } from "./renderer.ts";
import { streamFlowBlocked } from "./shared.ts";

export const documentHeadMarker = Symbol("fig.document-head");
export const shellDataMarkersSlot = Symbol("fig.shell-data-markers-slot");
export const leadingNewlineStartMarker = Symbol("fig.leading-newline-start");
export const leadingNewlineEndMarker = Symbol("fig.leading-newline-end");

export type SegmentChunk =
  | string
  | typeof documentHeadMarker
  | typeof shellDataMarkersSlot
  | typeof leadingNewlineStartMarker
  | typeof leadingNewlineEndMarker
  | { value: string };

const RUNTIME_REF = "__figSSR";
const textEncoder = new TextEncoder();

export function flushCompletedQueues(request: Request): void {
  const controller = request.controller;
  if (controller === null || request.status === "closed") return;
  if (request.pendingRootTasks > 0) return;
  if (request.prerender && request.abortableTasks.size > 0) return;
  if (request.flushing) return;

  request.flushing = true;
  try {
    sealHead(request);

    // The shell flushes ungated: the queue is empty before the first enqueue,
    // and shell latency outranks flow control.
    if (request.rootSegment.status !== "flushed") {
      request.shellDataRows = claimShellDependencies(request);
      // A document writes the markers from its <head>; a fragment has none,
      // so they precede it.
      if (request.documentHasHead === null) writeShellDataMarkers(request);
      flushSegment(request, request.rootSegment);
      // The document's snapshot (`takeData()`) delivers the shell's reads.
      request.pendingDataKeys?.clear();
      writeDataRows(request, request.shellDataRows.splice(0));
      flushWriteBuffer(request, controller);
    }

    // Stop at the first blocked drain; the stream's pull handler re-enters
    // here when the consumer makes room.
    if (
      !drainBoundaryQueue(
        request,
        controller,
        request.clientRenderedBoundaries,
        flushClientRenderedBoundary,
      ) &&
      !drainBoundaryQueue(
        request,
        controller,
        request.completedBoundaries,
        flushCompletedBoundary,
      )
    ) {
      drainBoundaryQueue(
        request,
        controller,
        request.partialBoundaries,
        flushPartialBoundary,
      );
    }

    flushWriteBuffer(request, controller);
  } finally {
    request.flushing = false;
  }

  // Deliberately not conditioned on flow: close() only marks the end of the
  // queue, so a full queue with nothing left to write still closes here.
  if (
    request.abortableTasks.size === 0 &&
    request.completedBoundaries.size === 0 &&
    request.clientRenderedBoundaries.size === 0 &&
    request.partialBoundaries.size === 0
  ) {
    request.status = "closed";
    try {
      request.dispose();
    } catch (error) {
      controller.error(error);
      return;
    }
    controller.close();
  }
}

export function sealHead(request: Request): void {
  if (request.headSnapshot !== null) return;

  activateVisibleMetadata(request, request.rootSegment);
  const metadata = request.assetRegistry.headMetadataHtml(
    !request.prerender && request.abortableTasks.size > 0,
  );
  request.headSnapshot = {
    ...metadata,
    preloadHeader: {
      kind: "resources",
      resources: request.assetRegistry.preloadHeaderResources(),
    },
  };
  request.headReady.resolve(metadata.preamble + metadata.metadata);
}

function flushSegment(request: Request, segment: Segment): void {
  if (segment.status === "flushed") return;
  if (segment.boundary !== null) {
    flushSuspenseBoundary(request, segment, segment.boundary);
    return;
  }

  flushSubtree(request, segment);
}

function flushSubtree(request: Request, segment: Segment): void {
  segment.parentFlushed = true;

  if (segment.status === "pending" || segment.status === "rendering") {
    if (segment.insertionContext === "table") {
      request.write("</tbody></colgroup>");
    }
    request.write(
      placeholderMarkup(request, ensureSegmentId(request, segment)),
    );
    return;
  }

  segment.status = "flushed";
  if (segment.dataKeys !== null) {
    for (const key of segment.dataKeys) request.pendingDataKeys?.add(key);
    segment.dataKeys = null;
  }
  if (request.documentHasHead === null || segment !== request.rootSegment) {
    collectSegmentAssets(request, segment, null);
  }
  let chunkIndex = 0;

  for (const child of segment.children) {
    for (; chunkIndex < child.index; chunkIndex += 1) {
      writeChunk(request, segment.chunks[chunkIndex], segment);
    }
    flushSegment(request, child);
  }

  for (; chunkIndex < segment.chunks.length; chunkIndex += 1) {
    writeChunk(request, segment.chunks[chunkIndex], segment);
  }

  // A flushed segment never needs its serialized fragments again. Releasing
  // them here keeps a completed render from retaining a second copy of the
  // response while the encoded stream chunk is consumed.
  segment.chunks.length = 0;
}

function flushSuspenseBoundary(
  request: Request,
  segment: Segment,
  boundary: SuspenseBoundary,
): void {
  boundary.parentFlushed = true;
  // Bare rows or columns directly inside <table> open implicit <tbody> or
  // <colgroup> containers in the HTML parser. Closing them before both markers
  // keeps the markers direct children of <table>; when no container is open the
  // parser ignores the end tags.
  const closeTableImplicit =
    boundary.contentSegment.insertionContext === "table"
      ? "</tbody></colgroup>"
      : "";

  if (boundary.status === "completed") {
    request.write(`${closeTableImplicit}<!--${SUSPENSE_COMPLETED_MARKER}-->`);
    for (const completedSegment of boundary.completedSegments) {
      flushSegment(request, completedSegment);
    }
    boundary.completedSegments.length = 0;
    request.write(`${closeTableImplicit}<!--${SUSPENSE_END_MARKER}-->`);
    segment.status = "flushed";
    segment.chunks.length = 0;
    return;
  }

  if (
    request.prerender &&
    (boundary.status === "browser-rendered" ||
      boundary.status === "client-rendered")
  ) {
    // Static prerender does not hoist assets discovered only in failed content:
    // the retry path loads them on demand, and pure-static consumers see only
    // the fallback.
    const marker =
      boundary.status === "browser-rendered"
        ? SUSPENSE_BROWSER_MARKER
        : SUSPENSE_CLIENT_MARKER;
    request.write(`${closeTableImplicit}<!--${marker}-->`);
    request.write(clientRenderedBoundaryPlaceholderMarkup(request, boundary));
    flushSubtree(request, segment);
    request.write(`${closeTableImplicit}<!--${SUSPENSE_END_MARKER}-->`);
    return;
  }

  const boundaryIdValue = ensureBoundaryId(request, boundary);
  collectSegmentAssets(request, boundary.contentSegment, null);
  request.write(
    `${closeTableImplicit}<!--${SUSPENSE_PENDING_PREFIX}${boundaryIdValue}-->`,
  );
  request.write(boundaryPlaceholderMarkup(request, boundaryIdValue));
  flushSubtree(request, segment);
  request.write(`${closeTableImplicit}<!--${SUSPENSE_END_MARKER}-->`);

  if (
    boundary.status === "browser-rendered" ||
    boundary.status === "client-rendered"
  ) {
    request.clientRenderedBoundaries.add(boundary);
  } else if (boundary.completedSegments.length > 0) {
    request.partialBoundaries.add(boundary);
  }
}

function clientRenderedBoundaryPlaceholderMarkup(
  request: Request,
  boundary: SuspenseBoundary,
): string {
  const id = escapeAttribute(
    boundaryId(request, ensureBoundaryId(request, boundary)),
  );
  const digest = boundary.error?.digest;
  const message = boundary.error?.message;
  const digestAttr =
    digest === undefined || digest === ""
      ? ""
      : ` data-dgst="${escapeAttribute(digest)}"`;
  const messageAttr =
    message === undefined || message === ""
      ? ""
      : ` data-msg="${escapeAttribute(message)}"`;

  return `<template id="${id}"${digestAttr}${messageAttr}></template>`;
}

function flushCompletedBoundary(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  flushPartialBoundary(request, boundary);
  writeBoundaryRevealScript(request, boundary);
}

function flushPartialBoundary(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  for (const segment of boundary.completedSegments) {
    flushBoundarySegment(request, boundary, segment);
  }
  boundary.completedSegments.length = 0;
}

function flushBoundarySegment(
  request: Request,
  boundary: SuspenseBoundary,
  segment: Segment,
): void {
  const blockingIds = flushSegmentAssets(request, segment);
  const id = ensureSegmentId(request, segment);
  boundary.stagedSegmentIds.add(id);
  request.write(
    segmentContainerStartMarkup(request, id, segment.insertionContext),
  );
  flushSegment(request, segment);
  request.write(segmentContainerEndMarkup(segment.insertionContext));

  if (segment !== boundary.contentSegment) {
    writeSegmentRevealScript(request, boundary, id, blockingIds);
  }
}

function writeSegmentRevealScript(
  request: Request,
  boundary: SuspenseBoundary,
  id: number,
  blockingIds: string,
): void {
  writeProtocolRuntime(request);
  writeDataOperation(request, boundary);
  // Partial segments — including those of a hidden-Activity boundary — stage and
  // fill in light-DOM hidden divs; only the boundary's final reveal (`ac`) moves
  // the assembled content into the inert activity template.
  writeScript(
    request,
    withAssetGate(
      blockingIds,
      `${RUNTIME_REF}.s(${jsString(placeholderId(request, id))},${jsString(
        segmentId(request, id),
      )})`,
    ),
  );
}

function writeBoundaryRevealScript(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  const blockingIds = flushSegmentAssets(request, boundary.contentSegment);
  const metadata = switchBoundaryMetadata(request, boundary);
  const metadataArgument = metadata === null ? "" : `,${metadata}`;
  writeProtocolRuntime(request);
  writeDataOperation(request, boundary);
  const boundaryRef = jsString(
    boundaryId(request, ensureBoundaryId(request, boundary)),
  );
  const contentRef = jsString(
    segmentId(request, ensureSegmentId(request, boundary.contentSegment)),
  );
  // Inside a hidden Activity the boundary markers live in the activity
  // template's inert content; reveal the completion there with `ac`.
  const call =
    boundary.activityId === null
      ? `${RUNTIME_REF}.c(${boundaryRef},${contentRef}${metadataArgument})`
      : `${RUNTIME_REF}.ac(${jsString(boundary.activityId)},${boundaryRef},${contentRef}${metadataArgument})`;
  writeScript(request, withAssetGate(blockingIds, call));
  writeLateDataOperations(request, boundary);
}

// The shell has no reveal for its data to precede, so the document's
// snapshot (`takeData()`) delivers its reads ahead of the client bootstrap.
// Their opted-in dependencies (a client's collection) are not needed to
// hydrate those rows: like a boundary's, they follow the shell, behind
// markers ahead of it that hold the browser's loads for them. Claiming them
// now keeps them out of `takeData()`.
function claimShellDependencies(request: Request): PayloadDataHydrationEntry[] {
  if (request.pendingDataKeys === null) return [];
  const reads = new Set<string>();
  collectShellReads(request.rootSegment, reads);
  const rows = encodeDataRows(
    unqueuedData(request, request.dataStore.snapshotDependencies(reads)),
  );
  for (const row of rows) {
    request.writtenDataKeys.add(normalizeDataResourceKey(row.key));
  }
  return rows;
}

// The keys read by what the shell flush writes inline, following
// flushSuspenseBoundary: a completed boundary's content, or another
// boundary's fallback. Pending content streams its own reads later.
function collectShellReads(segment: Segment, reads: Set<string>): void {
  if (segment.boundary?.status === "completed") {
    for (const completed of segment.boundary.completedSegments) {
      collectShellReads(completed, reads);
    }
    return;
  }
  for (const key of segment.dataKeys ?? []) reads.add(key);
  for (const child of segment.children) collectShellReads(child, reads);
}

function writeShellDataMarkers(request: Request): void {
  const rows = request.shellDataRows;
  if (rows.length === 0) return;
  writeProtocolRuntime(request);
  writeDataRows(
    request,
    rows.map((row): StreamedDataMarker => ({ key: row.key, pending: true })),
  );
}

// Shell reads have no reveal to precede, so the document's own snapshot
// delivers them; claiming them keeps later data operations from repeating
// them.
export function takeData(request: Request): FigDataHydrationEntry[] {
  const queued = [...new Set(request.queuedDataRows.values())].flatMap(
    (batch) => decodePayloadDataEntries(takeQueuedDataBatch(request, batch)),
  );
  return [...queued, ...claimData(request, request.dataStore.snapshot())];
}

// Each key reaches the client once per request, through either path.
function claimData(
  request: Request,
  entries: readonly FigDataHydrationEntry[],
): FigDataHydrationEntry[] {
  return entries.filter((entry) => {
    const key = normalizeDataResourceKey(entry.key);
    if (request.writtenDataKeys.has(key)) return false;
    if (request.streamDataFilter?.(entry) === false) return false;
    request.writtenDataKeys.add(key);
    return true;
  });
}

// Dependencies to queue behind a boundary's reveal: not yet delivered or
// queued. Queuing does not claim them; delivering the batch does.
function unqueuedData(
  request: Request,
  entries: readonly FigDataHydrationEntry[],
): FigDataHydrationEntry[] {
  return entries.filter((entry) => {
    const key = normalizeDataResourceKey(entry.key);
    if (request.writtenDataKeys.has(key)) return false;
    if (request.queuedDataRows.has(key)) return false;
    return request.streamDataFilter?.(entry) !== false;
  });
}

// Precedes a reveal with the rows its flushed segments read. Scripts run in
// document order, so the client store holds them before the reveal can wake
// that boundary's hydration retry.
//
// Opted-in dependencies of those rows (a client's collection) are not needed
// to hydrate the rows derived from them, so they wait on the boundary and
// follow its reveal instead of delaying it. A marker for each goes ahead, so
// the browser holds that key's load for the form rather than loading it on
// its own.
function writeDataOperation(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  const pending = request.pendingDataKeys;
  if (pending === null || pending.size === 0) return;
  // A direct read must not wait for another boundary's slow sibling. Promote
  // the entire encoded batch: its rows may share codec references.
  for (const key of pending) {
    const batch = request.queuedDataRows.get(key);
    if (batch !== undefined) {
      writeDataRows(request, takeQueuedDataBatch(request, batch));
    }
  }
  const dependencies: FigDataHydrationEntry[] = [];
  const rows = encodeDataRows(
    claimData(request, request.dataStore.snapshotKeys(pending, dependencies)),
  );
  pending.clear();
  // A dependency another boundary already queued follows whichever of the
  // two reveals first; the other then writes an emptied batch, which is
  // skipped.
  for (const entry of dependencies) {
    const batch = request.queuedDataRows.get(
      normalizeDataResourceKey(entry.key),
    );
    if (batch !== undefined && !boundary.lateDataRows.includes(batch)) {
      boundary.lateDataRows.push(batch);
    }
  }
  const late = encodeDataRows(unqueuedData(request, dependencies));
  if (late.length > 0) {
    boundary.lateDataRows.push(late);
    for (const row of late) {
      request.queuedDataRows.set(normalizeDataResourceKey(row.key), late);
    }
  }
  writeDataRows(request, [
    ...late.map((row): StreamedDataMarker => ({ key: row.key, pending: true })),
    ...rows,
  ]);
}

function writeLateDataOperations(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  const batches = boundary.lateDataRows;
  boundary.lateDataRows = [];
  // One operation per batch: each was encoded with its own reference graph.
  for (const rows of batches) {
    writeDataRows(request, takeQueuedDataBatch(request, rows));
  }
}

// Emptying the shared batch also removes it from its original boundary's
// eventual flush. Keep each batch intact to preserve its reference graph.
function takeQueuedDataBatch(
  request: Request,
  batch: PayloadDataHydrationEntry[],
): PayloadDataHydrationEntry[] {
  const rows = batch.splice(0);
  for (const row of rows) {
    const key = normalizeDataResourceKey(row.key);
    request.queuedDataRows.delete(key);
    request.writtenDataKeys.add(key);
  }
  return rows;
}

function writeDataRows(
  request: Request,
  rows: ReadonlyArray<PayloadDataHydrationEntry | StreamedDataMarker>,
): void {
  if (rows.length === 0) return;
  // In a JavaScript literal "__proto__" sets the prototype. Preserve JSON's
  // own-property semantics for batches that contain that key.
  const json = escapeScriptJson(rows);
  const data = json.includes('"__proto__":')
    ? `JSON.parse(${escapeScriptJson(json)})`
    : json;
  writeScript(
    request,
    `${RUNTIME_REF}.d(${jsString(request.identifierPrefix)},${data})`,
  );
}

// Encoding a batch keeps shared references intact. If the codec rejects a
// value (a function, a server-only element), the rest encode one by one and
// the rejected entry loads in the browser instead of failing the stream.
function encodeDataRows(
  entries: readonly FigDataHydrationEntry[],
): PayloadDataHydrationEntry[] {
  try {
    return encodePayloadDataEntries(entries);
  } catch {
    return entries.flatMap((entry) => {
      try {
        return encodePayloadDataEntries([entry]);
      } catch {
        return [];
      }
    });
  }
}

function switchBoundaryMetadata(
  request: Request,
  boundary: SuspenseBoundary,
): string | null {
  // A nested boundary may complete while an ancestor's primary content is
  // still staged. Its segment fill is useful, but its metadata is not visible;
  // the ancestor reveal traversal will activate the settled branch later.
  if (!boundary.metadataVisible) return null;

  const before = escapeScriptJson(request.assetRegistry.metadataSnapshot());
  const fallback = boundary.fallbackSegment;
  request.assetRegistry.releaseMetadata(fallback);
  for (const child of fallback.children) {
    deactivateMetadataTree(request, child);
  }
  activateVisibleMetadata(request, boundary.contentSegment);
  const after = escapeScriptJson(request.assetRegistry.metadataSnapshot());
  return before === after ? null : after;
}

function activateVisibleMetadata(request: Request, segment: Segment): void {
  if (segment.status === "pending" || segment.status === "rendering") return;

  const boundary = segment.boundary;
  if (boundary !== null) {
    boundary.metadataVisible = true;
    if (boundary.status === "completed") {
      activateVisibleMetadata(request, boundary.contentSegment);
      return;
    }
  }

  request.assetRegistry.activateMetadata(segment, segment.assetResources);
  for (const child of segment.children) {
    activateVisibleMetadata(request, child);
  }
}

function deactivateMetadataTree(request: Request, segment: Segment): void {
  request.assetRegistry.releaseMetadata(segment);
  for (const child of segment.children) deactivateMetadataTree(request, child);

  const boundary = segment.boundary;
  if (boundary === null) return;
  boundary.metadataVisible = false;
  deactivateMetadataTree(request, boundary.contentSegment);
}

function flushSegmentAssets(request: Request, segment: Segment): string {
  const blockingIds = new Set<string>();
  collectSegmentAssets(request, segment, blockingIds);
  let serialized = "";
  for (const id of blockingIds) {
    if (serialized !== "") serialized += ",";
    serialized += jsString(id);
  }
  return serialized;
}

function collectSegmentAssets(
  request: Request,
  segment: Segment,
  blockingIds: Set<string> | null,
): void {
  if (segment.status !== "pending" && segment.status !== "rendering") {
    for (const resource of segment.assetResources) {
      const id = request.assetRegistry.write(resource, request);
      if (id !== null) blockingIds?.add(id);
    }
  }

  for (const child of segment.children) {
    collectSegmentAssets(request, child, blockingIds);
  }
}

function withAssetGate(blockingIds: string, call: string): string {
  if (blockingIds === "") return call;
  return `${RUNTIME_REF}.r([${blockingIds}],()=>{${call}})`;
}

function flushClientRenderedBoundary(
  request: Request,
  boundary: SuspenseBoundary,
): void {
  writeProtocolRuntime(request);
  const boundaryRef = jsString(boundaryId(request, boundary.id!));
  const digest = jsString(boundary.error?.digest ?? "");
  const message = jsString(boundary.error?.message ?? "");
  const stagedIds = [...boundary.stagedSegmentIds].map((id) =>
    segmentId(request, id),
  );
  const browser = boundary.status === "browser-rendered";
  const cleanup =
    stagedIds.length === 0 && !browser
      ? ""
      : `,${escapeScriptJson(stagedIds)}${browser ? ",1" : ""}`;
  const call =
    boundary.activityId === null
      ? `${RUNTIME_REF}.x(${boundaryRef},${digest},${message}${cleanup})`
      : `${RUNTIME_REF}.ax(${jsString(boundary.activityId)},${boundaryRef},${digest},${message}${cleanup})`;
  boundary.stagedSegmentIds.clear();
  writeScript(request, call);
  // The browser renders this boundary itself, but loads may still wait on
  // forms whose markers went out with its staged segments.
  writeLateDataOperations(request, boundary);
}

// A boundary deliberately stays in the queue while it flushes so a re-add
// during its own flush is a no-op (Set semantics), then leaves afterwards.
// Returns true when the drain stopped because the flow is blocked; blocked
// boundaries stay queued for the next pull-driven pass. Gating sits between
// boundaries — never mid-buffer — so every chunk still ends on complete
// markup.
function drainBoundaryQueue(
  request: Request,
  controller: ReadableStreamDefaultController<Uint8Array>,
  queue: Set<SuspenseBoundary>,
  flush: (request: Request, boundary: SuspenseBoundary) => void,
): boolean {
  for (;;) {
    if (streamFlowBlocked(controller)) return true;
    const first = queue.values().next();
    if (first.done === true) return false;
    flush(request, first.value);
    queue.delete(first.value);
    // One encoded enqueue per drained boundary: keeps chunk boundaries at
    // meaningful stream points (consumers interleave companion content per
    // chunk) while still coalescing the per-attribute writes within.
    flushWriteBuffer(request, controller);
  }
}

// Classic <script> elements share the page's global lexical environment, so a
// top-level `let` would redeclare across op scripts and throw; the IIFE keeps
// a per-script binding that async op callbacks (the stylesheet gate) close
// over even if a later stream rebinds the runtime name.
function writeScript(request: Request, code: string): void {
  writeProtocolScript(
    request,
    `(__figSSR=>{${code}})(globalThis[${jsString(request.runtimeName)}])`,
  );
}

function writeChunk(
  request: Request,
  chunk: SegmentChunk,
  segment: Segment,
): void {
  if (chunk === leadingNewlineStartMarker) {
    request.leadingNewlineStack.push(false);
    return;
  }
  if (chunk === leadingNewlineEndMarker) {
    request.leadingNewlineStack.pop();
    return;
  }
  if (typeof chunk === "object") {
    request.write(
      request.leadingNewlineStack.at(-1) === false &&
        chunk.value.startsWith("\n")
        ? `\n${chunk.value}`
        : chunk.value,
    );
    return;
  }
  if (chunk === shellDataMarkersSlot) {
    writeShellDataMarkers(request);
    return;
  }
  if (chunk !== documentHeadMarker) {
    request.write(chunk);
    return;
  }

  request.assetRegistry.writeDocumentHead(
    segment.assetResources,
    request.headSnapshot!,
    request,
  );
}

function flushWriteBuffer(
  request: Request,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (request.writeBuffer === "") return;
  controller.enqueue(textEncoder.encode(request.writeBuffer));
  request.writeBuffer = "";
}

function ensureSegmentId(request: Request, segment: Segment): number {
  segment.id ??= request.nextSegmentId++;
  return segment.id;
}

function ensureBoundaryId(
  request: Request,
  boundary: SuspenseBoundary,
): number {
  boundary.id ??= request.nextBoundaryId++;
  return boundary.id;
}
