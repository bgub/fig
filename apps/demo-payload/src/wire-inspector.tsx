import { type FigNode, useState, useSyncExternalStore } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  getWireStoreSnapshot,
  setWireHighlight,
  subscribeWireStore,
  type WireArrivalRow,
} from "./wire-store.ts";

export function InspectorSidebar({ devtools }: { devtools?: FigNode }) {
  const [showDevtools, setShowDevtools] = useState(false);
  const snapshot = useSyncExternalStore(
    subscribeWireStore,
    getWireStoreSnapshot,
  );

  return (
    <div class="inspector-sidebar" data-inspector-sidebar>
      <header class="inspector-topbar">
        <div class="inspector-brand">
          <span class="inspector-title">
            {showDevtools ? "Fig DevTools" : "Payload JSON"}
          </span>
          {!showDevtools && snapshot.contentType !== null ? (
            <span
              class="inspector-codec"
              data-wire-content-type
              title={snapshot.contentType}
            >
              {shortCodecLabel(snapshot.contentType)}
            </span>
          ) : null}
        </div>
        {devtools && (
          <button
            aria-pressed={showDevtools}
            class="inspector-switch"
            data-inspector-tab={showDevtools ? "wire" : "devtools"}
            mix={[on("click", () => setShowDevtools((open) => !open))]}
            type="button"
          >
            {showDevtools ? "← Payload JSON" : "DevTools"}
          </button>
        )}
      </header>

      <div class="inspector-body" hidden={showDevtools}>
        <WireJsonInspector
          arrivals={snapshot.arrivals}
          epoch={snapshot.epoch}
        />
      </div>

      {devtools && (
        <div class="inspector-devtools-host" hidden={!showDevtools}>
          {devtools}
        </div>
      )}
    </div>
  );
}

function WireJsonInspector({
  arrivals,
  epoch,
}: {
  arrivals: readonly WireArrivalRow[];
  epoch: number;
}) {
  const [pinState, setPinState] = useState<{
    epoch: number;
    id: string | null;
  }>({ epoch, id: null });
  const [rawMode, setRawMode] = useState(false);
  const [copied, setCopied] = useState(false);

  // Reset manual selection whenever Replay starts a new epoch.
  const pinnedId = pinState.epoch === epoch ? pinState.id : null;
  const pinnedArrival =
    pinnedId === null
      ? undefined
      : arrivals.find((entry) => entry.id === pinnedId);
  const latestArrival = arrivals[arrivals.length - 1];
  const selected = pinnedArrival ?? latestArrival;
  const hasNewerThanPinned =
    pinnedArrival !== undefined &&
    latestArrival !== undefined &&
    pinnedArrival.id !== latestArrival.id;

  const rawText =
    selected === undefined
      ? ""
      : selected.records.map((record) => record.rawLine).join("\n");
  const formattedText =
    selected === undefined
      ? ""
      : selected.records.map((record) => record.formatted).join("\n\n");

  const copySelected = () => {
    if (rawText.length === 0 || !navigator.clipboard) return;
    void navigator.clipboard.writeText(rawText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <section
      aria-label="Live payload JSON"
      class="wire-inspector"
      data-wire-epoch={epoch}
      data-wire-inspector
      data-wire-mode={rawMode ? "raw" : "formatted"}
    >
      <div class="wire-list-pane">
        <div class="wire-list-header">
          <span class="wire-section-label">Arrivals</span>
          {hasNewerThanPinned ? (
            <button
              class="wire-follow-btn"
              data-wire-follow-latest
              mix={[on("click", () => setPinState({ epoch, id: null }))]}
              type="button"
            >
              Follow latest
            </button>
          ) : (
            <span class="wire-list-count" data-wire-arrival-count>
              {arrivals.length}
            </span>
          )}
        </div>

        {arrivals.length === 0 ? (
          <p class="wire-empty">Waiting for streamed payload…</p>
        ) : (
          <ul
            aria-label="Streamed payload arrivals"
            class="wire-arrival-list"
            data-wire-list
          >
            {arrivals.map((arrival) => {
              const isSelected = selected?.id === arrival.id;
              return (
                <li key={arrival.id}>
                  <button
                    aria-current={isSelected ? "true" : undefined}
                    class={`wire-row ${isSelected ? "is-selected" : ""}`}
                    data-wire-arrival={arrival.id}
                    data-wire-correlates={arrival.correlatesTo}
                    data-wire-late-hole={arrival.isLateHole ? "true" : "false"}
                    data-wire-region={arrival.region}
                    data-wire-selected={isSelected ? "true" : "false"}
                    data-wire-status={arrival.status}
                    data-wire-stream-id={arrival.streamId}
                    data-wire-trigger={arrival.trigger}
                    mix={[
                      on("click", () => setPinState({ epoch, id: arrival.id })),
                      on("pointerenter", () =>
                        setWireHighlight(arrival.correlatesTo),
                      ),
                      on("pointerleave", () => setWireHighlight(null)),
                    ]}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      class={`wire-dot ${
                        arrival.status === "error"
                          ? "dot-error"
                          : arrival.isLateHole
                            ? "dot-hole"
                            : "dot-root"
                      }`}
                    />
                    <span class="wire-row-label">{arrival.label}</span>
                    {arrival.trigger === "refresh" ? (
                      <span class="wire-row-context">refresh</span>
                    ) : arrival.status === "error" ? (
                      <span class="wire-row-context is-error">error</span>
                    ) : null}
                    <span class="wire-row-time">+{arrival.arrivedAtMs}ms</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div class="wire-viewer-pane" data-wire-viewer>
        {selected === undefined ? (
          <p class="wire-empty">
            Streamed json2 records appear here as they arrive.
          </p>
        ) : (
          <>
            <div class="wire-viewer-bar">
              <div class="wire-viewer-meta">
                <span class="wire-viewer-name" data-wire-selected-label>
                  {selected.label}
                </span>
                <span class="wire-viewer-sub">
                  {selected.url}
                  {selected.totalBytes > 0
                    ? ` · ${formatBytes(selected.totalBytes)}`
                    : ""}
                </span>
              </div>
              <div class="wire-viewer-actions">
                <button
                  aria-pressed={rawMode}
                  class={`wire-ghost-btn ${rawMode ? "is-active" : ""}`}
                  data-wire-format-toggle
                  mix={[on("click", () => setRawMode((value) => !value))]}
                  type="button"
                >
                  Raw
                </button>
                <button
                  class="wire-ghost-btn"
                  data-wire-copy
                  disabled={rawText.length === 0}
                  mix={[on("click", copySelected)]}
                  type="button"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            {selected.status === "error" && selected.errorMessage !== null ? (
              <div class="wire-error-view" data-wire-json>
                {selected.errorMessage}
              </div>
            ) : (
              <pre
                class={`wire-code ${rawMode ? "is-raw" : ""}`}
                data-wire-json
              >
                {rawMode ? rawText : highlightJson(formattedText)}
              </pre>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// Restrained JSON tokenizer for readable syntax color without external deps.
const JSON_TOKEN_RE =
  /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}[\],:])/g;

function highlightJson(source: string): FigNode[] {
  const nodes: FigNode[] = [];
  let lastIndex = 0;
  let tokenId = 0;

  for (const match of source.matchAll(JSON_TOKEN_RE)) {
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(source.slice(lastIndex, start));
    }

    const token = match[0];
    let cls: string;
    if (token.startsWith('"')) {
      if (token.endsWith(":")) {
        const keyPart = token.slice(0, -1);
        nodes.push(
          <span class="tok-key" key={`k${tokenId++}`}>
            {keyPart}
          </span>,
          <span class="tok-punct" key={`p${tokenId++}`}>
            :
          </span>,
        );
        lastIndex = start + token.length;
        continue;
      }
      cls = token.startsWith('"$') ? "tok-tag" : "tok-str";
    } else if (token === "true" || token === "false" || token === "null") {
      cls = "tok-lit";
    } else if (/^-?\d/.test(token)) {
      cls = "tok-num";
    } else {
      cls = "tok-punct";
    }

    nodes.push(
      <span class={cls} key={`t${tokenId++}`}>
        {token}
      </span>,
    );
    lastIndex = start + token.length;
  }

  if (lastIndex < source.length) {
    nodes.push(source.slice(lastIndex));
  }
  return nodes;
}

function shortCodecLabel(contentType: string): string {
  const match = /codec=([a-z0-9_-]+)/i.exec(contentType);
  return match !== null ? match[1]! : contentType;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}
