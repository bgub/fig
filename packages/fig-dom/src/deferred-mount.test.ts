import { createElement as h, readPromise, useDeferredValue } from "@bgub/fig";
import { expect, it } from "vitest";
import { createRoot } from "./index.ts";
import { act } from "./act.ts";
import {
  deferred,
  FakeElement,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";

installFakeDocument();

it("act() settles a useDeferredValue preview that briefly suspends with no boundary", async () => {
  const preview = Promise.resolve("Preview A...");
  const pending = new Promise<never>(() => {});
  let renders = 0;
  function App({ text }: { text: string }) {
    return h(Probe, { text: useDeferredValue(text, `Preview ${text}...`) });
  }
  function Probe({ text }: { text: string }) {
    // Bound a regression even if act() never yields.
    if (++renders > 200) throw new Error("render loop");
    readPromise(text === "Preview A..." ? preview : pending);
    return h("span", null, text);
  }
  await preview;
  const caught: unknown[] = [];
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element, {
    onUncaughtError: (error: unknown) => caught.push(error),
  });
  await act(() => root.render(h(App, { text: "A" })));
  expect(caught).toEqual([]);
  expect(container.textContent).toBe("Preview A...");
  expect(renders).toBeLessThan(20);
});

it("commits the initial value if its data resolves during the deferred render", async () => {
  const first = deferred<string>();
  const last = deferred<string>();
  function Content({ value }: { value: string }) {
    if (value === "Initial") readPromise(first.promise);
    else {
      first.resolve("A");
      readPromise(last.promise);
    }
    return h("span", null, value);
  }
  function App() {
    return h(Content, { value: useDeferredValue("Final", "Initial") });
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  // Default lane: Fig ignores initialValue for transition mounts.
  root.render(h(App, null));
  await waitForHostTurns(30);
  const initial = container.textContent;
  last.resolve("B");
  await waitForHostTurns(30);
  expect(initial).toBe("Initial");
  expect(container.textContent).toBe("Final");
});

it("preserves a default-lane preview ping that arrives while the deferred render yields", async () => {
  const first = deferred<string>();
  const last = deferred<string>();
  let resolved = false;
  function ResolveInitial({ value }: { value: string }) {
    if (value === "Initial") readPromise(first.promise);
    else if (!resolved) {
      resolved = true;
      first.resolve("A");
      // Exceed the concurrent frame budget so the deferred render yields and
      // first's ping microtask lands before FinalReader suspends.
      const deadline = performance.now() + 10;
      while (performance.now() < deadline) {
        // Yield after this fiber completes.
      }
    }
    return h("span", null, value);
  }
  function FinalReader({ value }: { value: string }) {
    if (value === "Final") readPromise(last.promise);
    return null;
  }
  function App() {
    const value = useDeferredValue("Final", "Initial");
    return h(
      "div",
      null,
      h(ResolveInitial, { value }),
      h(FinalReader, { value }),
    );
  }
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  root.render(h(App, null));
  await waitForHostTurns(30);
  expect(container.textContent).toBe("Initial");
  last.resolve("B");
  await waitForHostTurns(30);
  expect(container.textContent).toBe("Final");
  root.unmount();
});
