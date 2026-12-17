import {
  createContext,
  ErrorBoundary,
  readContext,
  readDataStore,
  Suspense,
  useCallback,
  useReactive,
  useState,
  useTransition,
} from "@bgub/fig";
import type { ResolveClientReference } from "@bgub/fig/payload";
import { createPayloadComponent, on } from "@bgub/fig-dom";
import { LikeButton, WeatherUnitToggle } from "./client-components.tsx";
import {
  brokenResourceSeed,
  likeButtonReferenceId,
  postSlotReferenceId,
  SIMULATED_DELAYS_MS,
  stageMarkerReferenceId,
  type StageMarkerProps,
  type StreamStage,
  weatherSlotReferenceId,
  weatherUnitToggleReferenceId,
} from "./resource-shared.ts";
import {
  consumeWireTrigger,
  fetchTappedPayload,
  markNextWireTrigger,
  resetWireStoreForReplay,
} from "./wire-store.ts";

// Every client component the payload streams can reference, shared by all
// three loaders: the wire carries ids, the client owns the components.
const resolveClientReference: ResolveClientReference = (metadata) =>
  ({
    [likeButtonReferenceId]: LikeButton,
    [postSlotReferenceId]: PostSlot,
    [stageMarkerReferenceId]: StageMarker,
    [weatherSlotReferenceId]: WeatherSlot,
    [weatherUnitToggleReferenceId]: WeatherUnitToggle,
  })[metadata.id];

// Each serialized tree is a component backed by the ordinary data store. Its
// key is the refresh boundary; there is no separate consumer or refresh
// protocol. On initial load (epoch 0) the keys stay minimal so existing cache
// entries match ["resource-post", seed], ["resource-dashboard", {}], etc.
const PostPayload = createPayloadComponent<{ epoch?: number; seed: number }>({
  cacheKey: ({ epoch = 0, seed }) => (epoch === 0 ? seed : [seed, epoch]),
  key: ["resource-post"],
  load: ({ epoch = 0, seed }, { signal }) =>
    fetchTappedPayload({
      epoch,
      region: "post",
      signal,
      trigger: consumeWireTrigger("post", epoch),
      url: resourcePayloadUrl(seed, epoch),
    }),
  resolveClientReference,
});

function forwardE2eParams(
  target: URL,
  epoch: number,
  params: readonly string[],
): void {
  if (epoch !== 0) return;
  const current = new URLSearchParams(window.location.search);
  for (const name of params) {
    const value = current.get(name);
    if (value !== null) {
      target.searchParams.set(name, value);
    }
  }
}

// Payload endpoints live under the page in both hosts.
function endpoint(name: string) {
  const base = window.location.pathname.replace(/\/$/, "");
  return new URL(base + "/" + name, window.location.origin);
}

function resourcePayloadUrl(seed: number, epoch: number): string {
  const url = endpoint("resource-payload");
  url.searchParams.set("seed", String(seed));
  forwardE2eParams(url, epoch, [
    "fig-e2e-post-gate",
    "fig-e2e-comments-gate",
    "fig-e2e-chunk-bytes",
  ]);
  return `${url.pathname}${url.search}`;
}

function weatherPayloadUrl(epoch: number): string {
  const url = endpoint("weather-payload");
  forwardE2eParams(url, epoch, [
    "fig-e2e-weather-gate",
    "fig-e2e-forecast-gate",
    "fig-e2e-chunk-bytes",
  ]);
  return `${url.pathname}${url.search}`;
}

function dashboardPayloadUrl(epoch: number): string {
  const url = endpoint("dashboard-payload");
  forwardE2eParams(url, epoch, [
    "fig-e2e-dashboard-gate",
    "fig-e2e-chunk-bytes",
  ]);
  return `${url.pathname}${url.search}`;
}

// A second serialized slot with its own key: refreshing one resource leaves
// the other's entry untouched, which is the whole refresh story — the unit
// of refresh is the data-resource key.
const WeatherPayload = createPayloadComponent<{ epoch?: number }>({
  cacheKey: ({ epoch = 0 }) => epoch,
  key: ["resource-weather"],
  load: ({ epoch = 0 }, { signal }) =>
    fetchTappedPayload({
      epoch,
      region: "weather",
      signal,
      trigger: consumeWireTrigger("weather", epoch),
      url: weatherPayloadUrl(epoch),
    }),
  resolveClientReference,
});

// The surrounding server component: its stream carries the dashboard frame
// with PostSlot/WeatherSlot as client references, so refreshing it re-renders
// the wrapper on the server without touching the slots' own entries.
const DashboardPayload = createPayloadComponent<{ epoch?: number }>({
  cacheKey: ({ epoch = 0 }) => epoch,
  key: ["resource-dashboard"],
  load: ({ epoch = 0 }, { signal }) =>
    fetchTappedPayload({
      epoch,
      region: "dashboard",
      signal,
      trigger: consumeWireTrigger("dashboard", epoch),
      url: dashboardPayloadUrl(epoch),
    }),
  resolveClientReference,
});

// Client navigation and replay epoch reach nested slots through context: the
// slots mount inside the decoded dashboard tree, where props cannot come from
// the server (the server does not own client navigation state).
const SeedContext = createContext(1);
const EpochContext = createContext(0);
const StageContext = createContext<(stage: StreamStage) => void>(() => {});

type StageStatus = "pending" | "ready";
type StageMap = Record<StreamStage, StageStatus>;

function initialStageMap(): StageMap {
  return {
    shell: "ready",
    dashboard: "pending",
    post: "pending",
    weather: "pending",
    comments: "pending",
    forecast: "pending",
  };
}

interface StageDescriptor {
  delayLabel: string;
  id: StreamStage;
  label: string;
  layer: "shell" | "payload" | "streamed";
}

function buildStageDescriptors(delayScale: number): readonly StageDescriptor[] {
  const scaled = (ms: number) => Math.max(1, Math.round(ms * delayScale));
  return [
    { delayLabel: "0ms", id: "shell", label: "App shell", layer: "shell" },
    {
      delayLabel: `+${scaled(SIMULATED_DELAYS_MS.dashboard)}ms`,
      id: "dashboard",
      label: "Dashboard",
      layer: "payload",
    },
    {
      delayLabel: `+${scaled(SIMULATED_DELAYS_MS.post)}ms`,
      id: "post",
      label: "Post",
      layer: "payload",
    },
    {
      delayLabel: `+${scaled(SIMULATED_DELAYS_MS.weather)}ms`,
      id: "weather",
      label: "Weather",
      layer: "payload",
    },
    {
      delayLabel: `+${SIMULATED_DELAYS_MS.comments}ms hole`,
      id: "comments",
      label: "Comments",
      layer: "streamed",
    },
    {
      delayLabel: `+${SIMULATED_DELAYS_MS.forecast}ms hole`,
      id: "forecast",
      label: "Outlook",
      layer: "streamed",
    },
  ];
}

function readDelayScale(): number {
  const raw = Number(document.body.dataset.delayScale ?? "1");
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

function StageMarker({ stage, version }: StageMarkerProps) {
  const markReady = readContext(StageContext);
  useReactive(() => {
    markReady(stage);
  }, [markReady, stage, version]);
  return null;
}

// The page is a visible template: every delivery layer renders inside a
// color-coded frame, and pending slots show as dashed outlines that fill in
// as their bytes arrive — app shell first, then the payload's own shell,
// then streamed holes, with client islands hydrating inside it all.
export function ResourcePage({ embedded }: { embedded: boolean }) {
  const [seed, setSeed] = useState(1);
  const [epoch, setEpoch] = useState(0);
  const [shellNote, setShellNote] = useState("");
  const [stages, setStages] = useState<StageMap>(initialStageMap);
  const delayScale = readDelayScale();
  const stageDescriptors = buildStageDescriptors(delayScale);

  const markStageReady = useCallback((stage: StreamStage) => {
    setStages((previous) =>
      previous[stage] === "ready"
        ? previous
        : { ...previous, [stage]: "ready" },
    );
  }, []);

  const navigateToSeed = (nextSeed: number) => {
    if (nextSeed === seed) return;
    markNextWireTrigger("post", "navigate");
    setStages((previous) => ({
      ...previous,
      post: "pending",
      comments: "pending",
    }));
    setSeed(nextSeed);
  };

  const replayStream = () => {
    const nextEpoch = epoch + 1;
    resetWireStoreForReplay(nextEpoch);
    setStages(initialStageMap());
    setEpoch(nextEpoch);
  };

  return (
    <div class="app frame frame-shell">
      <span class="tag">app shell</span>
      <div>
        {!embedded && (
          <>
            <div class="title-row">
              <h1>Fig streaming payloads, layer by layer</h1>
              <span class="sim-badge" data-simulated-timing>
                Simulated local delays
                {delayScale === 1 ? "" : ` (${delayScale}x)`} · not a benchmark
              </span>
            </div>
            <p class="muted">
              The gray shell renders immediately in the browser. Each server
              region streams from its own payload endpoint, fills nested holes
              in-place, and refreshes independently without resetting live
              client state.
            </p>
            <div class="legend">
              <span>
                <i class="swatch-shell" /> app shell
              </span>
              <span>
                <i class="swatch-payload" /> payload shell
              </span>
              <span>
                <i class="swatch-streamed" /> streamed hole
              </span>
              <span>
                <i class="swatch-island" /> client island
              </span>
            </div>
            <div
              aria-label="Simulated arrival stages"
              class="arrival-strip"
              data-arrival-strip
            >
              {stageDescriptors.map((stage) => (
                <span
                  class={`stage-pill stage-${stage.layer}`}
                  data-stage={stage.id}
                  data-stage-status={stages[stage.id]}
                  key={stage.id}
                >
                  <i aria-hidden="true" class="stage-dot" />
                  <span class="stage-name">{stage.label}</span>
                  <span class="stage-delay">{stage.delayLabel}</span>
                </span>
              ))}
            </div>
          </>
        )}
        <div class="stream-controls">
          <div class="control-buttons">
            {embedded ? (
              <select
                aria-label="Choose a post"
                value={String(seed)}
                mix={on("change", (e) =>
                  navigateToSeed(
                    Number((e.currentTarget as HTMLSelectElement).value),
                  ),
                )}
              >
                {[1, 2, 3, 4].map((id) => (
                  <option key={id} value={String(id)}>
                    Post #{id}
                  </option>
                ))}
                <option value={String(brokenResourceSeed)}>Broken post</option>
              </select>
            ) : (
              <>
                <button
                  data-resource-nav="next"
                  mix={[
                    on("click", () =>
                      navigateToSeed(seed >= 1000 ? 1 : seed + 1),
                    ),
                  ]}
                  type="button"
                >
                  Next post
                </button>
                <button
                  data-resource-nav="broken"
                  mix={[on("click", () => navigateToSeed(brokenResourceSeed))]}
                  type="button"
                >
                  Load broken post
                </button>
                <button
                  data-resource-nav="first"
                  mix={[on("click", () => navigateToSeed(1))]}
                  type="button"
                >
                  First post
                </button>
              </>
            )}
            <button
              class="replay-button"
              data-resource-nav="replay"
              mix={[on("click", replayStream)]}
              type="button"
            >
              Replay stream
            </button>
          </div>
          <label class="shell-note-field">
            <span class="shell-note-label">Shell note</span>
            <input
              aria-label="Shell scratchpad"
              class="shell-note-input"
              data-shell-note
              mix={[
                on("input", (event) => {
                  if (event.currentTarget instanceof HTMLInputElement) {
                    setShellNote(event.currentTarget.value);
                  }
                }),
              ]}
              placeholder="This note survives replay"
              type="text"
              value={shellNote}
            />
          </label>
        </div>
      </div>
      <StageContext value={markStageReady}>
        <EpochContext value={epoch}>
          <SeedContext value={seed}>
            <Suspense fallback={<DashboardSlotPending />}>
              <DashboardView epoch={epoch} />
            </Suspense>
          </SeedContext>
        </EpochContext>
      </StageContext>
    </div>
  );
}

function DashboardView({ epoch }: { epoch: number }) {
  const data = readDataStore();
  return (
    <div class="dashboard-slot resource-shell">
      <DashboardPayload epoch={epoch} />
      <RefreshButton
        buttonText="Refresh frame"
        label="Refresh dashboard"
        name="dashboard"
        refresh={() => {
          markNextWireTrigger("dashboard", "refresh");
          return data.refreshData(DashboardPayload, { epoch });
        }}
      />
    </div>
  );
}

// The dashboard's wireframe while the surrounding server component streams.
function DashboardSlotPending() {
  return (
    <section
      class="frame frame-payload dashboard-slot slot-pending"
      data-dashboard-state="loading"
    >
      <span class="tag">payload shell</span>
      <p class="slot-note">
        streaming dashboard frame… (+{SIMULATED_DELAYS_MS.dashboard}ms
        simulated)
      </p>
      <div class="skeleton">
        <i />
        <i />
        <i />
      </div>
    </section>
  );
}

// The post slot: a client component the dashboard payload references. It
// reads the navigation seed from context and its serialized post from the
// post resource — both are client state the server never sees.
function PostSlot() {
  const seed = readContext(SeedContext);
  const epoch = readContext(EpochContext);

  return (
    <ErrorBoundary
      fallback={(error) => (
        <section class="frame frame-danger payload-slot" data-resource-error>
          <span class="tag">payload failed</span>
          <h2>Post failed to load</h2>
          <p class="muted">
            {error instanceof Error ? error.message : String(error)}
          </p>
          <p class="muted">Choose another post to recover.</p>
        </section>
      )}
      key={`${epoch}-${seed}`}
    >
      <Suspense fallback={<PayloadSlotPending />}>
        <PostView epoch={epoch} seed={seed} />
      </Suspense>
    </ErrorBoundary>
  );
}

function WeatherSlot() {
  const epoch = readContext(EpochContext);
  return (
    <Suspense fallback={<WeatherSlotPending />}>
      <WeatherView epoch={epoch} />
    </Suspense>
  );
}

// The empty payload slot: the wireframe of the post that has not arrived.
function PayloadSlotPending() {
  return (
    <section
      class="frame frame-payload payload-slot slot-pending"
      data-resource-state="loading"
    >
      <span class="tag">payload shell</span>
      <p class="slot-note">
        streaming post payload… (+{SIMULATED_DELAYS_MS.post}ms simulated)
      </p>
      <div class="skeleton">
        <i />
        <i />
        <i />
      </div>
    </section>
  );
}

// The weather slot's wireframe while its stream is in flight.
function WeatherSlotPending() {
  return (
    <section
      class="frame frame-payload weather-slot slot-pending"
      data-weather-state="loading"
    >
      <span class="tag">payload shell</span>
      <p class="slot-note">
        streaming weather payload… (+{SIMULATED_DELAYS_MS.weather}ms simulated)
      </p>
      <div class="skeleton">
        <i />
        <i />
      </div>
    </section>
  );
}

function PostView({ epoch, seed }: { epoch: number; seed: number }) {
  const data = readDataStore();
  // Suspends until the payload's root row decodes; holes inside keep
  // streaming afterwards.
  return (
    <div class="payload-slot resource-shell">
      <PostPayload epoch={epoch} seed={seed} />
      <RefreshButton
        buttonText="Refresh post"
        label="Refresh post"
        name="post"
        refresh={() => {
          markNextWireTrigger("post", "refresh");
          return data.refreshData(PostPayload, { epoch, seed });
        }}
      />
    </div>
  );
}

function WeatherView({ epoch }: { epoch: number }) {
  const data = readDataStore();
  return (
    <div class="weather-slot resource-shell">
      <WeatherPayload epoch={epoch} />
      <RefreshButton
        buttonText="Refresh weather"
        label="Refresh weather"
        name="weather"
        refresh={() => {
          markNextWireTrigger("weather", "refresh");
          return data.refreshData(WeatherPayload, { epoch });
        }}
      />
    </div>
  );
}

function RefreshButton({
  buttonText,
  label,
  name,
  refresh,
}: {
  buttonText: string;
  label: string;
  name: string;
  refresh: () => Promise<unknown>;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <button
      aria-label={label}
      class="refresh-button"
      data-refresh-state={isPending ? "pending" : "idle"}
      data-resource-refresh={name}
      mix={[
        on("click", () => {
          startTransition(async () => {
            await refresh();
          });
        }),
      ]}
      title={label}
      type="button"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M20 11a8 8 0 0 0-14.9-3M4 5v6h6M4 13a8 8 0 0 0 14.9 3M20 19v-6h-6" />
      </svg>
      <span>{isPending ? "Refreshing…" : buttonText}</span>
    </button>
  );
}
