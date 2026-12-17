import { renderToPayloadStream } from "@bgub/fig-server/payload";
import {
  Dashboard,
  ResourcePost,
  WeatherReport,
  deterministicComments,
  type ForecastSlot,
} from "./resource-app.tsx";
import { brokenResourceSeed, SIMULATED_DELAYS_MS } from "./resource-shared.ts";

// Deterministic local weather fixtures so every refresh produces predictable,
// reproducible output instead of random values.
interface WeatherFixture {
  condition: string;
  humidityPct: number;
  outlook: ForecastSlot[];
  temperatureC: number;
  windKph: number;
}

const weatherFixtures: readonly WeatherFixture[] = [
  {
    condition: "clear skies",
    humidityPct: 42,
    outlook: [
      { condition: "clear", hour: "+1h", temperatureC: 19 },
      { condition: "light breeze", hour: "+2h", temperatureC: 17 },
      { condition: "cool dusk", hour: "+3h", temperatureC: 14 },
    ],
    temperatureC: 18,
    windKph: 11,
  },
  {
    condition: "partly cloudy",
    humidityPct: 54,
    outlook: [
      { condition: "broken clouds", hour: "+1h", temperatureC: 15 },
      { condition: "clearing", hour: "+2h", temperatureC: 16 },
      { condition: "mild dusk", hour: "+3h", temperatureC: 13 },
    ],
    temperatureC: 15,
    windKph: 16,
  },
  {
    condition: "light rain",
    humidityPct: 78,
    outlook: [
      { condition: "steady rain", hour: "+1h", temperatureC: 11 },
      { condition: "showers", hour: "+2h", temperatureC: 10 },
      { condition: "damp breeze", hour: "+3h", temperatureC: 9 },
    ],
    temperatureC: 11,
    windKph: 21,
  },
  {
    condition: "crisp & windy",
    humidityPct: 48,
    outlook: [
      { condition: "gusty", hour: "+1h", temperatureC: 13 },
      { condition: "bright", hour: "+2h", temperatureC: 14 },
      { condition: "calm night", hour: "+3h", temperatureC: 10 },
    ],
    temperatureC: 13,
    windKph: 27,
  },
];

let weatherReadings = 0;

let dashboardRenders = 0;
type Stage = keyof typeof SIMULATED_DELAYS_MS;

function delay(stage: Stage) {
  return new Promise<void>((resolve) =>
    setTimeout(resolve, SIMULATED_DELAYS_MS[stage]),
  );
}

// The standalone server injects deterministic waits for tests. The docs
// serve these same streams directly without exposing the test controls.
export async function payloadResponse(
  path: string,
  params: URLSearchParams,
  wait: (stage: Stage) => Promise<void> = delay,
) {
  function stream(node: Parameters<typeof renderToPayloadStream>[0]) {
    const { stream, contentType } = renderToPayloadStream(node, {
      onError: () => ({ digest: "resource-payload" }),
    });
    return new Response(stream, {
      headers: {
        "content-type": contentType,
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  }

  switch (path) {
    case "/dashboard-payload":
      await wait("dashboard");
      return stream(<Dashboard render={++dashboardRenders} />);
    case "/weather-payload": {
      await wait("weather");
      const reading = ++weatherReadings;
      const { outlook, ...weather } =
        weatherFixtures[(reading - 1) % weatherFixtures.length]!;
      const forecast = wait("forecast").then(() => outlook);
      return stream(
        <WeatherReport forecast={forecast} weather={{ ...weather, reading }} />,
      );
    }
    case "/resource-payload": {
      const seed = Number(params.get("seed") ?? 1);
      if (!Number.isInteger(seed) || seed < 1 || seed > 1000)
        return new Response("Unknown post", { status: 404 });
      await wait("post");
      if (seed === brokenResourceSeed)
        return new Response("Resource payload unavailable", {
          status: 500,
          headers: { "cache-control": "no-store" },
        });
      const comments = wait("comments").then(() => deterministicComments(seed));
      return stream(<ResourcePost seed={seed} comments={comments} />);
    }
    default:
      return new Response("Not found", { status: 404 });
  }
}
