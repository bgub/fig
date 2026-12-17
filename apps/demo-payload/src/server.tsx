import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  devReloadScript,
  handleDevReloadRequest,
  watchDevReloadFile,
} from "../../dev-reload.ts";
import { payloadResponse } from "./payload.server.tsx";
import { resourceRootId, SIMULATED_DELAYS_MS } from "./resource-shared.ts";

// The standalone serialized-components demo (docs/concepts/payload.md):
// no framework, no boundaries, no refresh protocol — one route serving a payload
// stream, one client consuming it as an ordinary data resource.

const port = Number(process.env.PORT ?? 5174);
const e2eGatesEnabled = process.env.FIG_PAYLOAD_DEMO_E2E === "1";
const payloadDelayScale =
  Number(process.env.FIG_PAYLOAD_DEMO_DELAY_SCALE ?? "1") || 1;
const clientScriptUrl = new URL("../dist/client.js", import.meta.url);
const noStore = { "cache-control": "no-store" } as const;
const textCss = { ...noStore, "content-type": "text/css; charset=utf-8" };
const textJs = {
  ...noStore,
  "content-type": "text/javascript; charset=utf-8",
};
const textPlain = { "content-type": "text/plain; charset=utf-8" };
const textHtml = {
  ...noStore,
  "content-type": "text/html; charset=utf-8",
};

watchDevReloadFile(clientScriptUrl);

createServer((request, response) => {
  void handleRequest(request, response).catch((error: unknown) => {
    if (response.headersSent) {
      response.end();
      return;
    }

    response.writeHead(500, textPlain);
    response.end(error instanceof Error ? error.message : String(error));
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`Fig payload demo: ${publicUrl()}`);
});

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = requestUrl(request);
  if (handleDevReloadRequest(request, response, url)) return;

  switch (url.pathname) {
    case "/":
      send(response, 200, resourceDocument, textHtml);
      return;
    case "/dashboard-payload":
    case "/resource-payload":
    case "/weather-payload":
      await sendPayload(response, url);
      return;
    case "/client.js":
      await sendFile(response, clientScriptUrl, textJs);
      return;
    case "/favicon.ico":
      response.writeHead(204);
      response.end();
      return;
    case "/fig-e2e/release":
      releaseE2eGate(response, url);
      return;
    case "/fig-e2e/sent-payloads":
      handleE2eSentPayloads(request, response);
      return;
    case "/style.css":
      await sendFile(
        response,
        new URL("../src/styles.css", import.meta.url),
        textCss,
      );
      return;
    default:
      send(response, 404, "Not found", textPlain);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const e2eGateWaiters = new Map<string, () => void>();
const releasedE2eGates = new Set<string>();
const consumedE2eGates = new Set<string>();

async function waitForOptionalGate(
  url: URL,
  paramName: string,
  fallbackDelayMs: number,
): Promise<void> {
  const gate = e2eGatesEnabled ? url.searchParams.get(paramName) : null;
  if (gate !== null && !consumedE2eGates.has(gate)) {
    await waitForE2eGate(gate);
    return;
  }
  await delay(fallbackDelayMs);
}

function waitForE2eGate(gate: string): Promise<void> {
  if (releasedE2eGates.delete(gate)) {
    consumedE2eGates.add(gate);
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    if (e2eGateWaiters.has(gate)) {
      reject(new Error(`Duplicate e2e payload gate: ${gate}`));
      return;
    }
    e2eGateWaiters.set(gate, () => {
      consumedE2eGates.add(gate);
      resolve();
    });
  });
}

function releaseE2eGate(response: ServerResponse, url: URL): void {
  if (!e2eGatesEnabled) {
    send(response, 404, "Not found", textPlain);
    return;
  }

  const gate = url.searchParams.get("gate");
  if (gate === null) {
    send(response, 400, "Missing gate", textPlain);
    return;
  }

  const resolve = e2eGateWaiters.get(gate);
  if (resolve === undefined) {
    releasedE2eGates.add(gate);
  } else {
    e2eGateWaiters.delete(gate);
    resolve();
  }

  response.writeHead(204, noStore);
  response.end();
}

interface E2eSentPayload {
  body: string;
  contentType: string;
  pathname: string;
  url: string;
}

let e2eSentPayloads: E2eSentPayload[] = [];

function handleE2eSentPayloads(
  request: IncomingMessage,
  response: ServerResponse,
): void {
  if (!e2eGatesEnabled) {
    send(response, 404, "Not found", textPlain);
    return;
  }
  if (request.method === "DELETE") {
    e2eSentPayloads = [];
    response.writeHead(204, noStore);
    response.end();
    return;
  }
  send(response, 200, JSON.stringify(e2eSentPayloads), {
    ...noStore,
    "content-type": "application/json; charset=utf-8",
  });
}

async function sendPayload(response: ServerResponse, url: URL): Promise<void> {
  const result = await payloadResponse(
    url.pathname,
    url.searchParams,
    (stage) => {
      const scale =
        stage === "comments" || stage === "forecast" ? 1 : payloadDelayScale;
      return waitForOptionalGate(
        url,
        "fig-e2e-" + stage + "-gate",
        Math.max(1, Math.round(SIMULATED_DELAYS_MS[stage] * scale)),
      );
    },
  );
  response.writeHead(result.status, Object.fromEntries(result.headers));
  if (!result.body) {
    response.end();
    return;
  }
  const capturedChunks: Uint8Array[] | null = e2eGatesEnabled ? [] : null;
  await pipeStream(
    result.body,
    response,
    e2eChunkBytesFor(url),
    capturedChunks,
  );
  if (capturedChunks !== null) {
    const decoder = new TextDecoder("utf-8");
    const body =
      capturedChunks.map((c) => decoder.decode(c, { stream: true })).join("") +
      decoder.decode();
    e2eSentPayloads.push({
      body,
      contentType: result.headers.get("content-type") ?? "",
      pathname: url.pathname,
      url: `${url.pathname}${url.search}`,
    });
  }
}

function e2eChunkBytesFor(url: URL): number | null {
  if (!e2eGatesEnabled) return null;
  const raw = Number(url.searchParams.get("fig-e2e-chunk-bytes"));
  return Number.isInteger(raw) && raw > 0 ? raw : null;
}

const resourceDocument =
  '<!doctype html><html lang="en"><head>' +
  '<meta charset="utf-8" />' +
  '<meta name="viewport" content="width=device-width, initial-scale=1" />' +
  "<title>Fig streaming payloads — interactive demo</title>" +
  '<link rel="stylesheet" href="/style.css" />' +
  `</head><body class="stream-demo" data-delay-scale="${payloadDelayScale}">` +
  `<main class="fig-demo-devtools-layout" id="${resourceRootId}"></main>` +
  devReloadScript() +
  '<script src="/client.js" type="module"></script>' +
  "</body></html>";

function requestUrl(request: IncomingMessage): URL {
  const host = Array.isArray(request.headers.host)
    ? request.headers.host[0]
    : (request.headers.host ?? `127.0.0.1:${port}`);

  return new URL(request.url ?? "/", `http://${host}`);
}

function publicUrl(): string {
  return process.env.PORTLESS_URL ?? `http://127.0.0.1:${port}/`;
}

async function pipeStream(
  stream: ReadableStream<Uint8Array>,
  response: ServerResponse,
  maxChunkBytes: number | null,
  capturedChunks: Uint8Array[] | null,
): Promise<void> {
  const reader = stream.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (capturedChunks !== null) {
        capturedChunks.push(value.slice());
      }
      if (maxChunkBytes === null || value.byteLength <= maxChunkBytes) {
        await writeResponse(response, value);
      } else {
        for (
          let offset = 0;
          offset < value.byteLength;
          offset += maxChunkBytes
        ) {
          await writeResponse(
            response,
            value.subarray(offset, offset + maxChunkBytes),
          );
        }
      }
    }
  } finally {
    response.end();
  }
}

async function sendFile(
  response: ServerResponse,
  url: URL,
  headers: Record<string, string>,
): Promise<void> {
  send(response, 200, await readFile(url), headers);
}

function send(
  response: ServerResponse,
  status: number,
  body: string | Uint8Array,
  headers: Record<string, string>,
): void {
  response.writeHead(status, headers);
  response.end(body);
}

function writeResponse(
  response: ServerResponse,
  chunk: Uint8Array,
): Promise<void> {
  if (response.destroyed || response.writableEnded) return Promise.resolve();
  if (response.write(chunk)) return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      response.off("close", finish);
      response.off("drain", finish);
      resolve();
    };

    response.on("close", finish);
    response.on("drain", finish);
  });
}
