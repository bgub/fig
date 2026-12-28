// @vitest-environment happy-dom
import {
  createElement as h,
  Suspense,
  readPromise,
  createDataStore,
  dataResource,
  readData,
  transition,
  useState,
  useMemo,
  useId,
  useBeforePaint,
  type StateSetter,
} from "@bgub/fig";
import { it, expect } from "vitest";
import { createRoot, flushSync } from "./index.ts";
import { deferred, waitForHostTurns } from "./test-utils.ts";

it.each(["replace", "remove", "nested-replace"])(
  "reveals fresh structural data changes: %s",
  async (mode) => {
    const gate = deferred<void>();
    const resource = dataResource<[], boolean>({ key: () => ["shape"] });
    const store = createDataStore({
      initialData: [{ key: ["shape"], value: false }],
    });
    const container = document.createElement("div");
    const errors: unknown[] = [];
    const root = createRoot(container, {
      dataStore: store,
      onUncaughtError: (error) => errors.push(error),
    });
    function Reader() {
      const next = readData(resource);
      const child = next
        ? mode === "remove"
          ? null
          : h("strong", null, "new")
        : h("span", null, "old");
      return mode === "nested-replace" ? h("div", null, child) : child;
    }
    function Pending() {
      readPromise(gate.promise);
      return "ready";
    }
    try {
      flushSync(() =>
        root.render(
          h(
            Suspense,
            { fallback: "waiting" },
            h("section", null, h(Reader)),
            h(Pending),
          ),
        ),
      );
      expect(container.textContent).toBe("waiting");
      store.hydrate([{ key: ["shape"], value: true }]);
      gate.resolve();
      await waitForHostTurns();
      expect(errors).toEqual([]);
      expect(container.textContent).toBe(
        mode === "remove" ? "ready" : "newready",
      );
    } finally {
      flushSync(() => root.unmount());
    }
  },
);

it.each(["empty-children", "removed-props"])(
  "rebuilds speculative host output: %s",
  async (mode) => {
    const gate = deferred<void>();
    const resource = dataResource<[], boolean>({ key: () => ["shape"] });
    const store = createDataStore({
      initialData: [{ key: ["shape"], value: false }],
    });
    const container = document.createElement("div");
    const errors: unknown[] = [];
    const root = createRoot(container, {
      dataStore: store,
      onUncaughtError: (error) => errors.push(error),
    });
    function Reader() {
      const next = readData(resource);
      return mode === "empty-children"
        ? h("div", null, next ? null : h("span", null, "old"))
        : h(
            "div",
            next ? {} : { title: "old", style: { color: "red" } },
            "value",
          );
    }
    function Pending() {
      readPromise(gate.promise);
      return "ready";
    }
    try {
      flushSync(() =>
        root.render(
          h(Suspense, { fallback: "waiting" }, h(Reader), h(Pending)),
        ),
      );
      store.hydrate([{ key: ["shape"], value: true }]);
      gate.resolve();
      await waitForHostTurns();
      expect(errors).toEqual([]);
      const revealed = container.firstElementChild!;
      if (mode === "empty-children") expect(revealed.childNodes.length).toBe(0);
      else {
        expect(revealed.hasAttribute("title")).toBe(false);
        expect((revealed as HTMLElement).style.color).toBe("");
      }
    } finally {
      flushSync(() => root.unmount());
    }
  },
);

it("retains hook identity and mounts effects only after repeated retries reveal", async () => {
  const gates = [deferred<void>(), deferred<void>()];
  const container = document.createElement("div");
  const root = createRoot(container);
  let initializations = 0;
  let memoizations = 0;
  let liveEffects = 0;
  let latestId = "";
  let update: StateSetter<number> = () => {};
  function Reader() {
    const [count, setCount] = useState(() => {
      initializations++;
      return 1;
    });
    update = setCount;
    const label = useMemo(() => {
      memoizations++;
      return "value";
    }, []);
    latestId = useId();
    useBeforePaint((signal) => {
      liveEffects++;
      signal.addEventListener(
        "abort",
        () => {
          liveEffects--;
        },
        { once: true },
      );
    }, []);
    return h("div", { id: latestId }, `${label}:${count}`);
  }
  function Pending() {
    for (const gate of gates) readPromise(gate.promise);
    return "ready";
  }
  try {
    flushSync(() =>
      root.render(h(Suspense, { fallback: "waiting" }, h(Reader), h(Pending))),
    );
    const id = latestId;
    const initialCount = initializations;
    const memoCount = memoizations;
    expect(liveEffects).toBe(0);
    gates[0].resolve();
    await waitForHostTurns();
    expect(container.textContent).toBe("waiting");
    expect(liveEffects).toBe(0);
    gates[1].resolve();
    await waitForHostTurns();
    expect(container.textContent).toBe("value:1ready");
    expect(latestId).toBe(id);
    expect(initializations).toBe(initialCount);
    expect(memoizations).toBe(memoCount);
    expect(liveEffects).toBe(1);
    const element = container.firstElementChild;
    flushSync(() => update(2));
    expect(container.textContent).toBe("value:2ready");
    expect(container.firstElementChild).toBe(element);
    flushSync(() => root.render("replacement"));
    expect(liveEffects).toBe(0);
    flushSync(() => update(3));
    expect(container.textContent).toBe("replacement");
  } finally {
    flushSync(() => root.unmount());
  }
  expect(liveEffects).toBe(0);
});

// The outer boundary has never shown its content, so the inner one is new too,
// even though an earlier attempt already rendered it.
it.each([
  ["an update", "removed"],
  ["an update", "kept"],
  ["a transition", "removed"],
  ["a transition", "kept"],
])(
  "shows the fallback of a nested boundary that suspends as its outer one reveals in %s: content %s",
  async (kind, content) => {
    const never = deferred<string>();
    const gate = deferred<string>();
    const container = document.createElement("div");
    const errors: unknown[] = [];
    const root = createRoot(container, {
      onUncaughtError: (error) => errors.push(error),
    });
    let liveEffects = 0;
    function Leaf() {
      useBeforePaint((signal) => {
        liveEffects += 1;
        signal.addEventListener("abort", () => (liveEffects -= 1));
      }, []);
      return h("b", null, "leaf");
    }
    function Pending({ on }: { on: Promise<string> }) {
      return h("i", null, readPromise(on));
    }
    const inner = (...children: unknown[]) =>
      h(Suspense, { fallback: "inner" }, ...(children as never[]));
    try {
      flushSync(() =>
        root.render(
          h(
            Suspense,
            { fallback: "outer" },
            inner(h(Leaf)),
            h(Pending, { on: never.promise }),
          ),
        ),
      );
      expect(container.innerHTML).toBe("outer");

      const update = () =>
        root.render(
          h(
            Suspense,
            { fallback: "outer" },
            inner(
              content === "kept" ? h(Leaf) : null,
              h(Pending, { on: gate.promise }),
            ),
          ),
        );
      if (kind === "a transition") transition(update);
      else flushSync(update);
      await waitForHostTurns();
      expect(errors).toEqual([]);
      expect(container.innerHTML).toBe("inner");
      expect(liveEffects).toBe(0);

      gate.resolve("ready");
      await waitForHostTurns();
      expect(errors).toEqual([]);
      expect(container.innerHTML).toBe(
        content === "kept" ? "<b>leaf</b><i>ready</i>" : "<i>ready</i>",
      );
      expect(liveEffects).toBe(content === "kept" ? 1 : 0);
    } finally {
      flushSync(() => root.unmount());
    }
    expect(liveEffects).toBe(0);
  },
);

it.each(["a retry", "an update", "a transition"])(
  "keeps the fallback on screen when the first content suspends again in %s",
  async (kind) => {
    const first = deferred<string>();
    const second = deferred<string>();
    const container = document.createElement("div");
    const root = createRoot(container);
    const log: string[] = [];
    let setCount: StateSetter<number> = () => undefined;
    function Fallback({ step }: { step: number }) {
      const [count, set] = useState(0);
      setCount = set;
      useBeforePaint((signal) => {
        log.push("mount");
        signal.addEventListener("abort", () => log.push("unmount"));
      }, []);
      return h("label", null, `${step}:${count}`, h("input", null));
    }
    function Pending({ on }: { on: Promise<string> }) {
      return h("i", null, readPromise(on));
    }
    const render = (step: number) =>
      root.render(
        h(
          Suspense,
          { fallback: h(Fallback, { step }) },
          h(Pending, { on: first.promise }),
          h(Pending, { on: second.promise }),
        ),
      );
    try {
      flushSync(() => render(1));
      flushSync(() => setCount(5));
      expect(container.textContent).toBe("1:5");
      const input = container.querySelector("input");
      log.length = 0;

      if (kind === "a retry") first.resolve("first");
      else if (kind === "a transition") transition(() => render(2));
      else flushSync(() => render(2));
      await waitForHostTurns();
      expect(container.textContent).toBe(kind === "a retry" ? "1:5" : "2:5");
      expect(container.querySelector("input")).toBe(input);
      expect(log).toEqual([]);

      first.resolve("first");
      second.resolve("second");
      await waitForHostTurns();
      expect(container.innerHTML).toBe("<i>first</i><i>second</i>");
      expect(log).toEqual(["unmount"]);
    } finally {
      flushSync(() => root.unmount());
    }
  },
);

it("does not reuse the fallback of a nested boundary that was never shown", async () => {
  const never = deferred<string>();
  const container = document.createElement("div");
  const root = createRoot(container);
  let mounts = 0;
  let renders = 0;
  const setters: StateSetter<number>[] = [];
  function Fallback() {
    setters.push(useState(0)[1]);
    useBeforePaint((signal) => {
      mounts += 1;
      signal.addEventListener("abort", () => (mounts -= 1));
    }, []);
    return h("em", null, "inner");
  }
  function Pending() {
    renders += 1;
    return h("i", null, readPromise(never.promise));
  }
  const render = (outerWaits: boolean) =>
    root.render(
      h(
        Suspense,
        { fallback: "outer" },
        h(Suspense, { fallback: h(Fallback) }, h(Pending)),
        outerWaits ? h(Pending) : null,
      ),
    );
  try {
    flushSync(() => render(true));
    expect(container.innerHTML).toBe("outer");
    expect(mounts).toBe(0);
    flushSync(() => render(false));
    expect(container.innerHTML).toBe("<em>inner</em>");
    expect(mounts).toBe(1);
    // The discarded fallback is detached, so its setter schedules nothing.
    const before = renders;
    flushSync(() => setters[0](1));
    expect(renders).toBe(before);
  } finally {
    flushSync(() => root.unmount());
  }
  expect(mounts).toBe(0);
});
