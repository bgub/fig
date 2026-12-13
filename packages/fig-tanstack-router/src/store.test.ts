// @vitest-environment happy-dom
import { createElement } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { createMemoryHistory } from "@tanstack/history";
import { createAtom, ReadonlyStore } from "@tanstack/store";
import { describe, expect, it } from "vitest";
import { createRootRoute, createRoute, createRouter } from "./router.tsx";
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

describe("router store @tanstack/store interop", () => {
  it("keeps createAtom derivations of router.state.location.pathname reactive across navigations", async () => {
    const rootRoute = createRootRoute({ component: () => null });
    const homeRoute = createRoute({
      component: () => null,
      getParentRoute: () => rootRoute,
      path: "/",
    });
    const aboutRoute = createRoute({
      component: () => null,
      getParentRoute: () => rootRoute,
      path: "/about",
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/"] }),
      routeTree: rootRoute.addChildren([homeRoute, aboutRoute]),
    });
    await router.load();

    const pathnameAtom = createAtom(() => router.state.location.pathname);
    const seen: string[] = [];
    const subscription = pathnameAtom.subscribe((value) => {
      seen.push(value);
    });

    try {
      expect(pathnameAtom.get()).toBe("/");

      await router.navigate({ to: "/about" } as never);
      expect(pathnameAtom.get()).toBe("/about");
      expect(seen).toEqual(["/about"]);

      await router.navigate({ to: "/" } as never);
      expect(pathnameAtom.get()).toBe("/");
      expect(seen).toEqual(["/about", "/"]);
    } finally {
      subscription.unsubscribe();
    }
  });
});
