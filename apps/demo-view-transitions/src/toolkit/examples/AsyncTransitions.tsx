import {
  readPromise,
  Suspense,
  useReactive,
  ViewTransition,
  useMemo,
} from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useMotion, type Motion } from "./motion.ts";
import "./AsyncTransitions.css";

const sections = [
  ["About", "Product designer in Seattle. I design tools for photographers."],
  ["Current project", "Field notes · An offline photo journal"],
  ["Recent activity", "Published the new gallery layout"],
];
// Local stream with predictable latency, so each reveal is easy to inspect.
function profileStream(slow = false) {
  let index = 0;
  let timer = 0;
  const reader = new ReadableStream<string>({
    start(controller) {
      timer = window.setInterval(
        () => {
          controller.enqueue(sections[index++][1]);
          if (index === sections.length) {
            clearInterval(timer);
            controller.close();
          }
        },
        slow ? 2050 : 850,
      );
    },
    cancel() {
      clearInterval(timer);
    },
  }).getReader();
  return {
    parts: sections.map(([title]) => ({ title, part: reader.read() })),
    cancel: () => reader.cancel(),
  };
}
function Content({
  part,
}: {
  part: Promise<ReadableStreamReadResult<string>>;
}) {
  const { value } = readPromise(part);
  return <p>{value}</p>;
}
type Profile = ReturnType<typeof profileStream>;
export function AsyncTransitions(motion: Motion) {
  const {
    value: stream,
    target,
    reverse,
    go,
    capture,
  } = useMotion<Profile | null>(null, motion);
  // A reversed close can restore a partially loaded profile. Keep its reader
  // alive until a new request supersedes it or the component unmounts.
  const request = useMemo<{ current?: Profile }>(() => ({}), []);
  useReactive((signal) => {
    signal.addEventListener("abort", () => {
      void request.current?.cancel();
    });
  }, []);
  function toggle() {
    if (reverse()) return;
    if (target) {
      go(null);
      return;
    }
    void request.current?.cancel();
    request.current = profileStream(motion.slow);
    go(request.current);
  }
  const reveal = { enter: "vt-late", exit: "vt-late", onTransition: capture };
  return (
    <section
      class="vt-example vt-lab vt-profile"
      data-open={stream ? "yes" : "no"}
    >
      <ViewTransition
        name="profile-sheet"
        update="vt-carry"
        onTransition={capture}
      >
        <div class="vt-box sheet" />
      </ViewTransition>
      <div class="vt-row">
        <ViewTransition
          name="portrait"
          update="vt-carry"
          onTransition={capture}
        >
          <span class="photo" />
        </ViewTransition>
        <ViewTransition
          name="designer"
          update="vt-carry vt-label"
          onTransition={capture}
        >
          <div class="name">
            <h2>Maya Chen</h2>
            <small>Design team</small>
          </div>
        </ViewTransition>
        <button type="button" mix={on("click", toggle)}>
          <ViewTransition
            name="profile-toggle"
            update="vt-swap"
            onTransition={capture}
          >
            <span class="vt-btn">{target ? "Close" : "View profile"}</span>
          </ViewTransition>
        </button>
      </div>
      {stream && (
        <ViewTransition name="sections" {...reveal}>
          <div class="sections" aria-live="polite">
            {stream.parts.map(({ title, part }, i) => (
              <div key={title}>
                <small>{title}</small>
                <ViewTransition
                  name={"chunk-" + i}
                  {...reveal}
                  update={motion.slow ? "vt-swap vt-slow-chunk" : "vt-swap"}
                >
                  <div class="chunk">
                    <Suspense
                      fallback={
                        <span role="status" aria-label={"Loading " + title} />
                      }
                    >
                      <Content part={part} />
                    </Suspense>
                  </div>
                </ViewTransition>
              </div>
            ))}
          </div>
        </ViewTransition>
      )}
    </section>
  );
}
