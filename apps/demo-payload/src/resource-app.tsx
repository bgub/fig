import { readData, readPromise, Suspense } from "@bgub/fig";
import { payloadAuditResource } from "./data.server.ts";
import { payloadSummaryResource } from "./data.ts";
import {
  LikeButtonRef,
  PostSlotRef,
  SIMULATED_DELAYS_MS,
  StageMarkerRef,
  WeatherSlotRef,
  WeatherUnitToggleRef,
} from "./resource-shared.ts";

// The resource-model server tree (docs/concepts/data.md): no
// PayloadBoundary, no refresh protocol — one renderToPayloadStream call
// serves the whole value, and the client refreshes it as an ordinary data
// resource. Async hole promises are created by the route handler and passed
// as props so their identity is stable across serialization retries.
interface ResourcePostProps {
  comments: Promise<PostComment[]>;
  seed: number;
}

export interface PostComment {
  author: string;
  body: string;
  id: string;
}

export interface ForecastSlot {
  condition: string;
  hour: string;
  temperatureC: number;
}

export interface WeatherReading {
  condition: string;
  humidityPct: number;
  reading: number;
  temperatureC: number;
  windKph: number;
}

const POST_TOPICS = [
  "Comments arrive after the post",
  "Each card refreshes independently",
  "Likes survive a post refresh",
  "The server counts views",
] as const;

export function ResourcePost({ comments, seed }: ResourcePostProps) {
  const audit = readData(payloadAuditResource, seed);
  // Also streams as a data row, so the client store hydrates this entry
  // from the same response.
  const summary = readData(payloadSummaryResource, seed);
  const topic = POST_TOPICS[Math.abs(seed - 1) % POST_TOPICS.length];

  return (
    <article class="frame frame-payload" data-resource-seed={seed}>
      <span class="tag">payload shell</span>
      <StageMarkerRef stage="post" version={`${seed}-${summary.renders}`} />
      <div class="region-header">
        <h2>Post #{seed}</h2>
        <span class="revision-pill" data-post-render={summary.renders}>
          v{summary.renders}
        </span>
      </div>
      <p class="topic-line">{topic}</p>
      <p class="muted" data-resource-audit>
        {audit.views.toLocaleString()} views — read on the server
      </p>
      <p class="muted" data-resource-summary>
        {summary.likes} likes hydrated into the cache · v{summary.renders}
      </p>
      <div class="island-row">
        <LikeButtonRef key={`post-${seed}`} label={`post-${seed}`} />
      </div>
      <Suspense fallback={<CommentsPending />}>
        <Comments comments={comments} render={summary.renders} seed={seed} />
      </Suspense>
    </article>
  );
}

// The streamed hole while its row is still on the wire: same frame, dashed.
function CommentsPending() {
  return (
    <div
      class="frame frame-streamed slot-pending"
      data-resource-comments="pending"
    >
      <span class="tag">Comments</span>
      <p class="slot-note">
        comments streaming… (+{SIMULATED_DELAYS_MS.comments}ms simulated)
      </p>
      <div class="skeleton">
        <i />
        <i />
      </div>
    </div>
  );
}

function Comments({
  comments,
  render,
  seed,
}: {
  comments: Promise<PostComment[]>;
  render: number;
  seed: number;
}) {
  const items = readPromise(comments);
  return (
    <div class="frame frame-streamed" data-resource-comments="ready">
      <span class="tag">Comments</span>
      <StageMarkerRef stage="comments" version={`${seed}-${render}`} />
      <ul class="comments">
        {items.map((comment) => (
          <li key={comment.id}>
            <span class="comment-author">{comment.author}</span>
            <span>
              {comment.body} (post {seed})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The outermost payload slot: a server component surrounding the other
// serialized slots. It streams only its own frame — the post and weather
// inside are client references whose components keep reading their own
// resources — so refreshing it re-renders the wrapper on the server while
// the inner entries stay untouched.
export function Dashboard({ render }: { render: number }) {
  return (
    <section class="frame frame-payload" data-dashboard-render={render}>
      <span class="tag">payload shell</span>
      <StageMarkerRef stage="dashboard" version={render} />
      <div class="region-header">
        <h2>Dashboard</h2>
        <span class="revision-pill" data-dashboard-badge={render}>
          v{render}
        </span>
      </div>
      <p class="muted" data-dashboard-note>
        Refresh the frame to update just the dashboard. Each card has its own
        stream.
      </p>
      <div class="dashboard-grid">
        <PostSlotRef />
        <WeatherSlotRef />
      </div>
    </section>
  );
}

// The second payload slot: an independent resource with its own key, so the
// demo can refresh one region without touching the other. Readings follow a
// deterministic local fixture cycle indexed by `reading`.
export function WeatherReport({
  forecast,
  weather,
}: {
  forecast: Promise<ForecastSlot[]>;
  weather: WeatherReading;
}) {
  return (
    <article class="frame frame-payload" data-weather-reading={weather.reading}>
      <span class="tag">payload shell</span>
      <StageMarkerRef stage="weather" version={weather.reading} />
      <div class="region-header">
        <h2>Weather</h2>
        <span class="revision-pill" data-weather-badge={weather.reading}>
          v{weather.reading}
        </span>
      </div>
      <p class="muted" data-weather-report>
        {weather.temperatureC}°C · {weather.condition}
      </p>
      <p class="weather-meta">
        Humidity {weather.humidityPct}% · Wind {weather.windKph} km/h
      </p>
      <div class="island-row">
        <WeatherUnitToggleRef
          condition={weather.condition}
          key="weather-unit"
          reading={weather.reading}
          temperatureC={weather.temperatureC}
        />
      </div>
      <Suspense fallback={<ForecastPending />}>
        <WeatherForecast forecast={forecast} reading={weather.reading} />
      </Suspense>
    </article>
  );
}

function ForecastPending() {
  return (
    <div
      class="frame frame-streamed slot-pending forecast-hole"
      data-weather-forecast="pending"
    >
      <span class="tag">Hourly outlook</span>
      <p class="slot-note">
        outlook streaming… (+{SIMULATED_DELAYS_MS.forecast}ms simulated)
      </p>
      <div class="skeleton">
        <i />
        <i />
      </div>
    </div>
  );
}

function WeatherForecast({
  forecast,
  reading,
}: {
  forecast: Promise<ForecastSlot[]>;
  reading: number;
}) {
  const slots = readPromise(forecast);
  return (
    <div
      class="frame frame-streamed forecast-hole"
      data-weather-forecast="ready"
    >
      <span class="tag">Hourly outlook</span>
      <StageMarkerRef stage="forecast" version={reading} />
      <ul class="forecast-list">
        {slots.map((slot) => (
          <li key={slot.hour}>
            <span class="forecast-hour">{slot.hour}</span>
            <span class="forecast-cond">{slot.condition}</span>
            <span class="forecast-temp">{slot.temperatureC}°C</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function deterministicComments(seed: number): PostComment[] {
  return [
    {
      author: "Ada",
      body: `First comment ${seed}`,
      id: `c-${seed}-1`,
    },
    {
      author: "Lin",
      body: `Second comment ${seed}`,
      id: `c-${seed}-2`,
    },
  ];
}
