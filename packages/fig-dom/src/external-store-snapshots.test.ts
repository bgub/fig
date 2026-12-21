// @vitest-environment happy-dom
import { createElement as h, useSyncExternalStore } from "@bgub/fig";
import { afterEach, expect, it, vi } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("diagnoses an uncached getSnapshot before commit", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const subscribe = vi.fn(() => () => {});
  let renders = 0;
  function Bad() {
    renders++;
    // Guard so the probe terminates; without it the tab hangs.
    if (renders > 500) throw new Error("runaway");
    const v = useSyncExternalStore(subscribe, () => ({ x: 1 }));
    return h("span", null, String(v.x));
  }
  const errors: unknown[] = [];
  const container = document.createElement("div");
  const root = createRoot(container, {
    onUncaughtError: (e: unknown) => errors.push(e),
  });
  roots.push(root);
  root.render(h(Bad, null));
  await waitForHostTurns(20);
  expect(errors).toEqual([
    new Error(
      "The result of getSnapshot should be cached to avoid an infinite loop.",
    ),
  ]);
  expect(subscribe).not.toHaveBeenCalled();
});

it("bounds repeated store changes between render and subscription", async () => {
  let version = 0;
  function Loop() {
    const value = useSyncExternalStore(
      () => () => {},
      () => version,
    );
    // Both render reads agree, but the commit check always sees a change.
    if (++version > 500) throw new Error("runaway");
    return h("span", null, String(value));
  }
  const errors: unknown[] = [];
  const root = createRoot(document.createElement("div"), {
    onUncaughtError: (error) => errors.push(error),
  });
  roots.push(root);
  await act(() => root.render(h(Loop, null)));
  expect(errors).toEqual([new Error("Maximum update depth exceeded.")]);
});
