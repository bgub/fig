export type WireRegion =
  | "dashboard"
  | "post"
  | "weather"
  | "comments"
  | "forecast";

export type WireTrigger = "initial" | "refresh" | "navigate" | "replay";

export type WireStreamStatus = "streaming" | "complete" | "aborted" | "error";

export interface WireRecord {
  /** Byte length of this verbatim NDJSON line (UTF-8). */
  bytes: number;
  /** Semantic correlation target for highlighting the rendered UI. */
  correlatesTo: WireRegion;
  /** Pretty-printed JSON derived from parsing `rawLine` (falls back to `rawLine`). */
  formatted: string;
  /** True when this record is an outlined late model row (`tag === "model"` and `rowId !== 0`). */
  isLateHole: boolean;
  /** Exact verbatim NDJSON line bytes decoded as UTF-8 from the real HTTP response. */
  rawLine: string;
  /** Wire row id if present on the envelope (`0` = root model). */
  rowId: number | null;
  /** Wire row tag (`model`, `client`, `data`, `assets`, `error`, or `unknown`). */
  tag: string;
  /** Elapsed ms since the current demo run started (reset on Replay). */
  tRunMs: number;
}

export interface WireArrivalRow {
  /** Arrival timestamp (ms since current run start, reset on Replay). */
  arrivedAtMs: number;
  /** Real `Content-Type` header from the HTTP response. */
  contentType: string | null;
  /** Rendered UI region correlated with this arrival. */
  correlatesTo: WireRegion;
  /** Error message if the HTTP request failed (e.g. HTTP 500). */
  errorMessage: string | null;
  /** Unique stable row id (`streamId:root` or `streamId:hole:rowId`). */
  id: string;
  /** True for late outlined hole rows (Comments, Outlook). */
  isLateHole: boolean;
  /** Plain human label ("Dashboard", "Post", "Comments", "Weather", "Outlook"). */
  label: string;
  /** Real verbatim NDJSON records received for this arrival in wire order. */
  records: WireRecord[];
  /** Owning HTTP stream region. */
  region: "dashboard" | "post" | "weather";
  /** Status of this arrival (`streaming`, `complete`, `aborted`, `error`). */
  status: WireStreamStatus;
  /** Originating HTTP stream id (shared between a root arrival and its late hole). */
  streamId: number;
  /** Total UTF-8 byte length of records in this arrival. */
  totalBytes: number;
  /** What initiated this HTTP request (`initial`, `refresh`, `navigate`, `replay`). */
  trigger: WireTrigger;
  /** Exact request path + query string. */
  url: string;
}

export interface WireInspectorSnapshot {
  arrivals: WireArrivalRow[];
  contentType: string | null;
  epoch: number;
}

type Listener = () => void;

const encoder = new TextEncoder();

let currentEpoch = 0;
let runStartMs = performance.now();
let nextStreamId = 0;
let arrivals: WireArrivalRow[] = [];
let latestContentType: string | null = null;
let snapshot: WireInspectorSnapshot = {
  arrivals,
  contentType: latestContentType,
  epoch: currentEpoch,
};
const listeners = new Set<Listener>();
const nextTriggerByRegion = new Map<
  "dashboard" | "post" | "weather",
  WireTrigger
>();

function emit(): void {
  snapshot = {
    arrivals: [...arrivals],
    contentType: latestContentType,
    epoch: currentEpoch,
  };
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeWireStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWireStoreSnapshot(): WireInspectorSnapshot {
  return snapshot;
}

export function markNextWireTrigger(
  region: "dashboard" | "post" | "weather",
  trigger: WireTrigger,
): void {
  nextTriggerByRegion.set(region, trigger);
}

export function consumeWireTrigger(
  region: "dashboard" | "post" | "weather",
  epoch: number,
): WireTrigger {
  const explicit = nextTriggerByRegion.get(region);
  if (explicit !== undefined) {
    nextTriggerByRegion.delete(region);
    return explicit;
  }
  return epoch > 0 ? "replay" : "initial";
}

export function resetWireStoreForReplay(nextEpoch: number): void {
  currentEpoch = nextEpoch;
  runStartMs = performance.now();
  arrivals = [];
  nextTriggerByRegion.clear();
  setWireHighlight(null);
  emit();
}

export function setWireHighlight(region: WireRegion | null): void {
  if (typeof document === "undefined") return;
  if (region === null) {
    delete document.body.dataset.wireHighlight;
  } else {
    document.body.dataset.wireHighlight = region;
  }
}

function rootLabelFor(
  region: "dashboard" | "post" | "weather",
  url: string,
): string {
  if (region === "dashboard") return "Dashboard";
  if (region === "weather") return "Weather";
  const parsed = new URL(url, "http://localhost");
  const seed = parsed.searchParams.get("seed");
  return seed !== null && seed !== "1" ? `Post #${seed}` : "Post";
}

interface ParsedRowMeta {
  correlatesTo: WireRegion;
  formatted: string;
  holeLabel: string | null;
  isLateHole: boolean;
  rowId: number | null;
  tag: string;
}

function describeRecord(
  region: "dashboard" | "post" | "weather",
  rawLine: string,
): ParsedRowMeta {
  try {
    const parsed: unknown = JSON.parse(rawLine);
    const record =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    const tag = typeof record?.tag === "string" ? record.tag : "unknown";
    const rowId = typeof record?.id === "number" ? record.id : null;
    // Keep tiny client reference records compact on one line in formatted view
    // so the main model/data tree is immediately readable without noise.
    const formatted =
      tag === "client" ? rawLine : JSON.stringify(parsed, null, 2);

    if (tag === "model" && rowId !== null && rowId !== 0) {
      if (rawLine.includes("data-resource-comments")) {
        return {
          correlatesTo: "comments",
          formatted,
          holeLabel: "Comments",
          isLateHole: true,
          rowId,
          tag,
        };
      }
      if (rawLine.includes("data-weather-forecast")) {
        return {
          correlatesTo: "forecast",
          formatted,
          holeLabel: "Outlook",
          isLateHole: true,
          rowId,
          tag,
        };
      }
      return {
        correlatesTo: region,
        formatted,
        holeLabel: `Hole #${rowId}`,
        isLateHole: true,
        rowId,
        tag,
      };
    }

    return {
      correlatesTo: region,
      formatted,
      holeLabel: null,
      isLateHole: false,
      rowId,
      tag,
    };
  } catch {
    return {
      correlatesTo: region,
      formatted: rawLine,
      holeLabel: null,
      isLateHole: false,
      rowId: null,
      tag: "raw",
    };
  }
}

function upsertArrival(
  epoch: number,
  id: string,
  updater: (existing: WireArrivalRow | undefined) => WireArrivalRow,
): void {
  if (epoch !== currentEpoch) return;
  const index = arrivals.findIndex((item) => item.id === id);
  if (index === -1) {
    arrivals = [...arrivals, updater(undefined)];
  } else {
    const next = arrivals.slice();
    next[index] = updater(next[index]);
    arrivals = next;
  }
  emit();
}

export interface TapPayloadFetchOptions {
  epoch: number;
  region: "dashboard" | "post" | "weather";
  signal: AbortSignal;
  trigger: WireTrigger;
  url: string;
}

/**
 * Fetches a Fig payload endpoint once and taps the real HTTP response body
 * incrementally via a pass-through TransformStream. Every byte chunk flows
 * straight through to Fig's decoder with zero buffering-to-completion and
 * zero extra fetches, while complete newline-delimited JSON records are
 * published live as chronological arrival rows (safely handling split UTF-8
 * and split lines).
 */
export async function fetchTappedPayload({
  epoch,
  region,
  signal,
  trigger,
  url,
}: TapPayloadFetchOptions): Promise<
  Response | { contentType: string; stream: ReadableStream<Uint8Array> }
> {
  const streamId = ++nextStreamId;
  const rootId = `${streamId}:root`;
  const rootLabel = rootLabelFor(region, url);

  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (!signal.aborted) {
      const arrivedAtMs = Math.max(
        0,
        Math.round(performance.now() - runStartMs),
      );
      upsertArrival(epoch, rootId, () => ({
        arrivedAtMs,
        contentType: null,
        correlatesTo: region,
        errorMessage: error instanceof Error ? error.message : String(error),
        id: rootId,
        isLateHole: false,
        label: rootLabel,
        records: [],
        region,
        status: "error",
        streamId,
        totalBytes: 0,
        trigger,
        url,
      }));
    }
    throw error;
  }

  const contentType = response.headers.get("content-type");
  if (contentType !== null && epoch === currentEpoch) {
    latestContentType = contentType;
  }

  if (!response.ok || response.body === null) {
    const arrivedAtMs = Math.max(0, Math.round(performance.now() - runStartMs));
    upsertArrival(epoch, rootId, () => ({
      arrivedAtMs,
      contentType,
      correlatesTo: region,
      errorMessage: response.ok
        ? "Empty response body"
        : `HTTP ${response.status} ${response.statusText || "Error"}`.trim(),
      id: rootId,
      isLateHole: false,
      label: rootLabel,
      records: [],
      region,
      status: "error",
      streamId,
      totalBytes: 0,
      trigger,
      url,
    }));
    return response;
  }

  const textDecoder = new TextDecoder("utf-8");
  let remainder = "";

  const publishLines = (lines: string[]): void => {
    if (epoch !== currentEpoch) return;
    const nonEmpty = lines
      .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))
      .filter((line) => line.length > 0);
    if (nonEmpty.length === 0) return;

    const nowMs = Math.max(0, Math.round(performance.now() - runStartMs));
    const rootBatch: WireRecord[] = [];
    const holeEntries: { label: string; record: WireRecord }[] = [];

    for (const rawLine of nonEmpty) {
      const meta = describeRecord(region, rawLine);
      const record: WireRecord = {
        bytes: encoder.encode(rawLine).byteLength,
        correlatesTo: meta.correlatesTo,
        formatted: meta.formatted,
        isLateHole: meta.isLateHole,
        rawLine,
        rowId: meta.rowId,
        tag: meta.tag,
        tRunMs: nowMs,
      };
      if (meta.isLateHole) {
        holeEntries.push({
          label: meta.holeLabel ?? "Streamed hole",
          record,
        });
      } else {
        rootBatch.push(record);
      }
    }

    if (rootBatch.length > 0) {
      const batchBytes = rootBatch.reduce((sum, r) => sum + r.bytes, 0);
      upsertArrival(epoch, rootId, (existing) => {
        if (existing === undefined) {
          return {
            arrivedAtMs: nowMs,
            contentType,
            correlatesTo: region,
            errorMessage: null,
            id: rootId,
            isLateHole: false,
            label: rootLabel,
            records: rootBatch,
            region,
            status: "streaming",
            streamId,
            totalBytes: batchBytes,
            trigger,
            url,
          };
        }
        return {
          ...existing,
          records: [...existing.records, ...rootBatch],
          totalBytes: existing.totalBytes + batchBytes,
        };
      });
    }

    for (const { label, record } of holeEntries) {
      const holeId = `${streamId}:hole:${record.rowId ?? nowMs}`;
      upsertArrival(epoch, holeId, () => ({
        arrivedAtMs: nowMs,
        contentType,
        correlatesTo: record.correlatesTo,
        errorMessage: null,
        id: holeId,
        isLateHole: true,
        label,
        records: [record],
        region,
        status: "complete",
        streamId,
        totalBytes: record.bytes,
        trigger,
        url,
      }));
    }
  };

  signal.addEventListener(
    "abort",
    () => {
      if (epoch !== currentEpoch) return;
      const idx = arrivals.findIndex((item) => item.id === rootId);
      if (idx !== -1 && arrivals[idx]!.status === "streaming") {
        const next = arrivals.slice();
        next[idx] = { ...next[idx]!, status: "aborted" };
        arrivals = next;
        emit();
      }
    },
    { once: true },
  );

  const tap = new TransformStream<Uint8Array, Uint8Array>({
    flush() {
      const trailing = textDecoder.decode();
      const combined = remainder + trailing;
      remainder = "";
      if (combined.length > 0) {
        publishLines(combined.split("\n"));
      }
      if (epoch === currentEpoch) {
        const idx = arrivals.findIndex((item) => item.id === rootId);
        if (idx !== -1 && arrivals[idx]!.status === "streaming") {
          const next = arrivals.slice();
          next[idx] = { ...next[idx]!, status: "complete" };
          arrivals = next;
          emit();
        }
      }
    },
    transform(chunk, controller) {
      // Pass bytes straight through to Fig's payload decoder immediately.
      controller.enqueue(chunk);

      const decoded = textDecoder.decode(chunk, { stream: true });
      const combined = remainder + decoded;
      const parts = combined.split("\n");
      remainder = parts.pop() ?? "";
      publishLines(parts);
    },
  });

  const tappedStream = response.body.pipeThrough(tap);
  return {
    contentType:
      contentType ?? "text/x-fig-payload; codec=json2; charset=utf-8",
    stream: tappedStream,
  };
}
