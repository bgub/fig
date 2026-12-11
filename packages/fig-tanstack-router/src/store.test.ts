// @vitest-environment happy-dom
import { createElement } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { createAtom, ReadonlyStore } from "@tanstack/store";
import { describe, expect, it } from "vitest";
import { useReadableStore } from "./store.ts";

describe("useReadableStore", () => {
  it("reads non-reactive server stores without entering the hook path", () => {
    expect(useReadableStore({ get: () => 21 }, (value) => value * 2)).toBe(42);
  });

  it("preserves receiver binding and resubscribes across prototype store instances", async () => {
    const firstSource = createAtom(1);
    const secondSource = createAtom(10);
    const first = new ReadonlyStore(() => firstSource.get());
    const second = new ReadonlyStore(() => secondSource.get());
    const container = document.createElement("div");
    const root = createRoot(container);

    function View({ store }: { store: ReadonlyStore<number> }) {
      return createElement("span", null, String(useReadableStore(store)));
    }

    try {
      await act(() => root.render(createElement(View, { store: first })));
      expect(container.textContent).toBe("1");

      await act(() => firstSource.set(2));
      expect(container.textContent).toBe("2");

      // Switching to another instance sharing ReadonlyStore.prototype.subscribe
      // must move the subscription to the new store instance.
      await act(() => root.render(createElement(View, { store: second })));
      expect(container.textContent).toBe("10");

      await act(() => secondSource.set(20));
      expect(container.textContent).toBe("20");
    } finally {
      await act(() => root.unmount());
    }
  });
});
