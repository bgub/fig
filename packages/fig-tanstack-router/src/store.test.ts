// @vitest-environment happy-dom
import { createElement } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { createAtom, ReadonlyStore } from "@tanstack/store";
import { describe, expect, it, vi } from "vitest";
import { getStoreConfig, useReadableStore } from "./store.ts";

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

describe("getStoreConfig reactive stores", () => {
  it("coalesces batched updates and notifies derived stores even after mid-batch reads", () => {
    const { batch, createMutableStore, createReadonlyStore } = getStoreConfig({
      isServer: false,
    });
    const first = createMutableStore(1);
    const second = createMutableStore(10);
    const sum = createReadonlyStore(() => first.get() + second.get());
    const doubled = createReadonlyStore(() => sum.get() * 2);

    const sumSeen: number[] = [];
    const doubledSeen: number[] = [];
    const sumSub = sum.subscribe((value) => sumSeen.push(value));
    const doubledSub = doubled.subscribe({
      next: (value) => doubledSeen.push(value),
    });

    expect(doubled.get()).toBe(22);

    batch(() => {
      first.set((prev) => prev + 1);
      // Reading a derived store mid-batch must not suppress its post-batch notification.
      expect(sum.get()).toBe(12);
      second.set(20);
    });

    expect(sum.get()).toBe(22);
    expect(doubled.get()).toBe(44);
    expect(sumSeen).toEqual([22]);
    expect(doubledSeen).toEqual([44]);

    // A no-op batch that returns to the previously notified value skips listeners.
    batch(() => {
      first.set(99);
      first.set(2);
    });
    expect(sumSeen).toEqual([22]);
    expect(doubledSeen).toEqual([44]);

    sumSub.unsubscribe();
    doubledSub.unsubscribe();

    const listener = vi.fn();
    const firstSub = first.subscribe(listener);
    first.set(2);
    expect(listener).not.toHaveBeenCalled();
    first.set(3);
    expect(listener).toHaveBeenCalledExactlyOnceWith(3);
    expect(doubled.get()).toBe(46);
    firstSub.unsubscribe();
  });
});
