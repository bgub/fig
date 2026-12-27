import {
  clientReference,
  createElement,
  ErrorBoundary,
  type FigNode,
  readPromise,
  stylesheet,
  Suspense,
  useBeforePaint,
  useCallback,
  useMemo,
  useReactive,
  useState,
} from "@bgub/fig";
import {
  createPayloadClientReferenceResolver,
  decodePayloadStream,
} from "@bgub/fig/payload";
import { renderToPayloadStream } from "@bgub/fig-server/payload";
import { setRefreshHandler } from "@bgub/fig-reconciler/refresh";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";
import {
  domRefreshAdapter,
  type RefreshFamily,
  scheduleRefresh,
} from "./refresh.ts";
import { FakeElement, installFakeDocument } from "./test-utils.ts";

installFakeDocument();

const mountedRoots: FigRoot[] = [];

afterEach(() => {
  while (mountedRoots.length > 0) {
    mountedRoots.pop()!.unmount();
  }
  // Refresh handler is module-global; reset between tests.
  setRefreshHandler(null);
});

// Build a handler that maps a fixed set of component versions to one family.
function familyOf(...types: unknown[]): RefreshFamily {
  const family: RefreshFamily = { current: types[0] };
  domRefreshAdapter.setRefreshHandler((type: unknown) =>
    types.includes(type) ? family : undefined,
  );
  return family;
}

function mount(node: FigNode): FakeElement {
  const container = new FakeElement("root");
  const root = createRoot(container as unknown as Element);
  mountedRoots.push(root);
  flushSync(() => root.render(node));
  return container;
}

function refreshUpdated(family: RefreshFamily, next: unknown): void {
  family.current = next;
  scheduleRefresh({
    staleFamilies: new Set(),
    updatedFamilies: new Set([family]),
  });
}

function refreshStale(family: RefreshFamily, next: unknown): void {
  family.current = next;
  scheduleRefresh({
    staleFamilies: new Set([family]),
    updatedFamilies: new Set(),
  });
}

describe("@bgub/fig-dom fast refresh", () => {
  it("re-renders an updated component in place, preserving hook state", () => {
    let setCount: (next: number) => void = () => undefined;

    function CounterV1(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v1:${count}`);
    }
    function CounterV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v2:${count}`);
    }

    const family = familyOf(CounterV1, CounterV2);
    const container = mount(createElement(CounterV1, {}));
    expect(container.textContent).toBe("v1:0");

    flushSync(() => setCount(5));
    expect(container.textContent).toBe("v1:5");

    // Simulate a hot edit: same hooks, new body.
    family.current = CounterV2;
    domRefreshAdapter.scheduleRefresh({
      staleFamilies: new Set(),
      updatedFamilies: new Set([family]),
    });

    // New markup, preserved state.
    expect(container.textContent).toBe("v2:5");
  });

  it("remounts a stale component (changed hook signature), resetting state", () => {
    let setLabel: (next: string) => void = () => undefined;

    function OneHook(): FigNode {
      const [label, set] = useState("x");
      setLabel = set;
      return createElement("div", null, `one:${label}`);
    }
    function TwoHooks(): FigNode {
      const [label, set] = useState("x");
      useState(0); // extra hook → signature changed
      setLabel = set;
      return createElement("div", null, `two:${label}`);
    }

    const family = familyOf(OneHook, TwoHooks);
    const container = mount(createElement(OneHook, {}));

    flushSync(() => setLabel("y"));
    expect(container.textContent).toBe("one:y");

    refreshStale(family, TwoHooks);

    // Remounted: new body, state back to its initial value.
    expect(container.textContent).toBe("two:x");
  });

  it("updates a nested component while preserving the parent's state", () => {
    let bumpParent: (next: number) => void = () => undefined;

    function ChildV1(): FigNode {
      return createElement("span", null, "child-v1");
    }
    function ChildV2(): FigNode {
      return createElement("span", null, "child-v2");
    }
    const childFamily = familyOf(ChildV1, ChildV2);

    function Parent(): FigNode {
      const [n, set] = useState(0);
      bumpParent = set;
      return createElement(
        "div",
        null,
        createElement("span", null, `parent:${n} `),
        createElement(childFamily.current as typeof ChildV1, {}),
      );
    }

    const container = mount(createElement(Parent, {}));
    expect(container.textContent).toBe("parent:0 child-v1");

    flushSync(() => bumpParent(3));
    expect(container.textContent).toBe("parent:3 child-v1");

    refreshUpdated(childFamily, ChildV2);

    expect(container.textContent).toBe("parent:3 child-v2");
  });

  it("hot-updates a client reference latched by a stateful resolver", async () => {
    // A stateful resolver latches the first resolution per reference id for
    // its own lifetime. That latch must not defeat fast refresh: the family
    // remap resolves the latched function to its newest version at render,
    // and updates a bundler cannot accept escalate to a full reload (which
    // resets the resolver with the page) — so the resolver needs no manual
    // invalidation under the accept-or-reload HMR contract.
    let setCount: (next: number) => void = () => undefined;

    function IslandV1(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v1:${count}`);
    }
    function IslandV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v2:${count}`);
    }

    const Island = clientReference<Record<string, never>>({
      id: "app/Island.tsx#Island",
    });
    const family = familyOf(IslandV1, IslandV2);
    const resolver = createPayloadClientReferenceResolver(() => IslandV1);
    const result = renderToPayloadStream(createElement(Island, {}));
    const decode = decodePayloadStream(result.stream, {
      resolveClientReference: resolver,
    });

    const container = mount((await decode) as FigNode);
    expect(container.textContent).toBe("v1:0");
    flushSync(() => setCount(5));
    expect(container.textContent).toBe("v1:5");

    // A hot island edit: the cached wrapper still holds IslandV1, but the
    // family renders the new version in place with hook state preserved.
    refreshUpdated(family, IslandV2);
    expect(container.textContent).toBe("v2:5");
  });

  it("keeps the state of a styled island when its payload refreshes after an edit", async () => {
    let setCount: (next: number) => void = () => undefined;
    function IslandV1(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v1:${count}`);
    }
    function IslandV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v2:${count}`);
    }
    function Other(): FigNode {
      return createElement("div", null, "other");
    }
    const Island = clientReference<Record<string, never>>({
      assets: [stylesheet("/island.css")],
      id: "app/Island.tsx#Island",
    });
    const decode = async (island: typeof IslandV1) =>
      (await decodePayloadStream(
        renderToPayloadStream(createElement(Island, {})).stream,
        { resolveClientReference: () => island },
      )) as FigNode;

    const family = familyOf(IslandV1, IslandV2);
    const container = mount(await decode(IslandV1));
    flushSync(() => setCount(5));
    refreshUpdated(family, IslandV2);
    expect(container.textContent).toBe("v2:5");

    // The new version has its own wrapper.
    const root = mountedRoots.at(-1)!;
    const refreshed = await decode(IslandV2);
    flushSync(() => root.render(refreshed));
    expect(container.textContent).toBe("v2:5");

    const replaced = await decode(Other);
    flushSync(() => root.render(replaced));
    expect(container.textContent).toBe("other");
  });

  it("remounts a stale styled island only once when its payload refreshes", async () => {
    let setCount: (next: number) => void = () => undefined;
    let mounts = 0;
    function IslandV1(): FigNode {
      return createElement("div", null, "v1");
    }
    function IslandV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      useBeforePaint(() => {
        mounts += 1;
      }, []);
      return createElement("div", null, `v2:${count}`);
    }
    const Island = clientReference<Record<string, never>>({
      assets: [stylesheet("/island.css")],
      id: "app/Island.tsx#Island",
    });
    const decode = async (island: typeof IslandV1) =>
      (await decodePayloadStream(
        renderToPayloadStream(createElement(Island, {})).stream,
        { resolveClientReference: () => island },
      )) as FigNode;

    const family = familyOf(IslandV1, IslandV2);
    const container = mount(await decode(IslandV1));
    refreshStale(family, IslandV2);
    flushSync(() => setCount(7));
    expect(container.textContent).toBe("v2:7");
    const mountsBefore = mounts;

    const root = mountedRoots.at(-1)!;
    const refreshed = await decode(IslandV2);
    flushSync(() => root.render(refreshed));
    expect(container.textContent).toBe("v2:7");
    expect(mounts).toBe(mountsBefore);
  });

  it("is a no-op when no refresh handler is installed", () => {
    setRefreshHandler(null);
    expect(() =>
      scheduleRefresh({
        staleFamilies: new Set(),
        updatedFamilies: new Set(),
      }),
    ).not.toThrow();
  });

  it("refreshes roots created before the refresh handler was installed", () => {
    setRefreshHandler(null);
    let setCount: (next: number) => void = () => undefined;

    function CounterV1(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v1:${count}`);
    }
    function CounterV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      return createElement("div", null, `v2:${count}`);
    }

    // Mount before any refresh handler exists (mirrors lazy/code-split entry).
    const container = mount(createElement(CounterV1, {}));
    flushSync(() => setCount(4));
    expect(container.textContent).toBe("v1:4");

    const family = familyOf(CounterV1, CounterV2);
    refreshUpdated(family, CounterV2);

    expect(container.textContent).toBe("v2:4");
  });

  it("does not double-remount a stale component on post-commit parent sync updates", () => {
    let v2Mounts = 0;

    function ChildV1(props: { onMount: () => void }): FigNode {
      const [value] = useState("v1");
      useBeforePaint(() => {
        props.onMount();
        return undefined;
      }, []);
      return createElement("span", null, value);
    }
    function ChildV2(props: { onMount: () => void }): FigNode {
      const [value] = useState("v2");
      useState(0); // extra hook -> stale remount
      useBeforePaint(() => {
        v2Mounts += 1;
        props.onMount();
        return undefined;
      }, []);
      return createElement("span", null, value);
    }

    const family = familyOf(ChildV1, ChildV2);

    function Parent(): FigNode {
      const [reports, setReports] = useState(0);
      return createElement(
        "div",
        null,
        `reports:${reports} `,
        createElement(family.current as typeof ChildV1, {
          onMount: () => setReports((n) => n + 1),
        }),
      );
    }

    const container = mount(createElement(Parent, {}));
    // Strict dev mode runs mount effects twice on initial mount.
    expect(container.textContent).toBe("reports:2 v1");

    refreshStale(family, ChildV2);

    // Strict dev mode runs the remounted child's effect twice (no extra remount
    // or infinite loop from Parent's post-commit sync update).
    expect(container.textContent).toBe("reports:4 v2");
    expect(v2Mounts).toBe(2);
  });

  it("remounts a stale component that was suspended during the refresh", async () => {
    let resolveData!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      resolveData = resolve;
    });

    function AsyncV1(): FigNode {
      const [label] = useState("v1");
      const data = readPromise(pending);
      return createElement("div", null, `${label}:${data}`);
    }
    function AsyncV2(): FigNode {
      const [label] = useState("v2");
      const [extra] = useState("extra");
      const data = readPromise(pending);
      return createElement("div", null, `${label}:${extra}:${data}`);
    }

    const family = familyOf(AsyncV1, AsyncV2);
    const container = mount(
      createElement(
        Suspense,
        { fallback: createElement("div", null, "loading") },
        createElement(AsyncV1, {}),
      ),
    );
    expect(container.textContent).toBe("loading");

    // Stale edit arrives while the primary is suspended and uncommitted.
    refreshStale(family, AsyncV2);
    expect(container.textContent).toBe("loading");

    await act(async () => {
      resolveData("ready");
      await pending;
    });

    expect(container.textContent).toBe("v2:extra:ready");
  });

  it("preserves Suspense fallback state when a suspended primary refreshes and renders updated primary on resume", async () => {
    let bumpFallback: (next: number) => void = () => undefined;
    let suspendNow = false;
    let resolvePending!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      resolvePending = resolve;
    });

    function PrimaryV1(): FigNode {
      const suffix = suspendNow ? `:${readPromise(pending)}` : "";
      return createElement("div", null, `primary-v1${suffix}`);
    }
    function PrimaryV2(): FigNode {
      const suffix = suspendNow ? `:${readPromise(pending)}` : "";
      return createElement("div", null, `primary-v2${suffix}`);
    }
    function FallbackV1(): FigNode {
      const [n, setN] = useState(0);
      bumpFallback = setN;
      return createElement("div", null, `fb-v1:${n}`);
    }
    function FallbackV2(): FigNode {
      const [n, setN] = useState(0);
      bumpFallback = setN;
      return createElement("div", null, `fb-v2:${n}`);
    }

    const primaryFamily: RefreshFamily = { current: PrimaryV1 };
    const fallbackFamily: RefreshFamily = { current: FallbackV1 };
    domRefreshAdapter.setRefreshHandler((type: unknown) => {
      if (type === PrimaryV1 || type === PrimaryV2) return primaryFamily;
      if (type === FallbackV1 || type === FallbackV2) return fallbackFamily;
      return undefined;
    });

    let triggerResuspend: () => void = () => undefined;
    function Shell(): FigNode {
      const [, setTick] = useState(0);
      triggerResuspend = () => setTick((t) => t + 1);
      return createElement(
        Suspense,
        { fallback: createElement(FallbackV1, {}) },
        createElement(PrimaryV1, {}),
      );
    }

    const container = mount(createElement(Shell, {}));
    expect(container.textContent).toBe("primary-v1");

    // Suspend the committed primary so it hides (display: none) behind fallback.
    suspendNow = true;
    flushSync(() => triggerResuspend());
    expect(container.textContent).toBe("primary-v1fb-v1:0");

    flushSync(() => bumpFallback(7));
    expect(container.textContent).toBe("primary-v1fb-v1:7");

    // Refreshing the hidden suspended primary must not remount the fallback.
    refreshUpdated(primaryFamily, PrimaryV2);
    expect(container.textContent).toBe("primary-v1fb-v1:7");

    // Refreshing the visible fallback updates it in place with state preserved.
    refreshUpdated(fallbackFamily, FallbackV2);
    expect(container.textContent).toBe("primary-v1fb-v2:7");

    // Once the suspended promise resolves, the resumed primary renders v2.
    await act(async () => {
      resolvePending("done");
      await pending;
    });
    expect(container.textContent).toBe("primary-v2:done");
  });

  it("resets tripped ErrorBoundary instances on the next refresh", () => {
    function Broken(): FigNode {
      throw new Error("typo during edit");
    }
    function Fixed(): FigNode {
      return createElement("div", null, "recovered");
    }

    const family = familyOf(Broken, Fixed);
    const container = mount(
      createElement(
        ErrorBoundary,
        { fallback: createElement("div", null, "error-fallback") },
        createElement(Broken, {}),
      ),
    );
    expect(container.textContent).toBe("error-fallback");

    refreshUpdated(family, Fixed);
    expect(container.textContent).toBe("recovered");
  });

  it("recovers a root after an uncaught render error on the next refresh", () => {
    function Broken(): FigNode {
      throw new Error("uncaught typo");
    }
    function Fixed(): FigNode {
      return createElement("div", null, "root-recovered");
    }

    const family = familyOf(Broken, Fixed);
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element, {
      onUncaughtError: () => undefined,
    });
    mountedRoots.push(root);

    expect(() =>
      flushSync(() => root.render(createElement(Broken, {}))),
    ).toThrow("uncaught typo");
    expect(container.textContent).toBe("");

    refreshUpdated(family, Fixed);
    expect(container.textContent).toBe("root-recovered");
  });

  it("invalidates useMemo, useCallback, and effects on in-place refresh while preserving state", async () => {
    let setCount: (next: number) => void = () => undefined;
    let invokeCallback: () => string = () => "";
    let memoRuns = 0;
    const effectLog: string[] = [];

    function WidgetV1(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      const label = useMemo(() => {
        memoRuns += 1;
        return `v1:${count}`;
      }, [count]);
      const read = useCallback(() => "cb-v1", []);
      invokeCallback = read;
      useBeforePaint((signal) => {
        effectLog.push("bp-v1");
        signal.addEventListener("abort", () => effectLog.push("bp-v1:abort"));
        return undefined;
      }, []);
      useReactive((signal) => {
        effectLog.push("rx-v1");
        signal.addEventListener("abort", () => effectLog.push("rx-v1:abort"));
        return undefined;
      }, []);
      return createElement("div", null, label);
    }

    function WidgetV2(): FigNode {
      const [count, set] = useState(0);
      setCount = set;
      const label = useMemo(() => {
        memoRuns += 1;
        return `v2:${count}`;
      }, [count]);
      const read = useCallback(() => "cb-v2", []);
      invokeCallback = read;
      useBeforePaint((signal) => {
        effectLog.push("bp-v2");
        signal.addEventListener("abort", () => effectLog.push("bp-v2:abort"));
        return undefined;
      }, []);
      useReactive((signal) => {
        effectLog.push("rx-v2");
        signal.addEventListener("abort", () => effectLog.push("rx-v2:abort"));
        return undefined;
      }, []);
      return createElement("div", null, label);
    }

    const family = familyOf(WidgetV1, WidgetV2);
    let container!: FakeElement;
    await act(() => {
      container = mount(createElement(WidgetV1, {}));
    });

    flushSync(() => setCount(3));
    expect(container.textContent).toBe("v1:3");
    expect(invokeCallback()).toBe("cb-v1");

    const runsBeforeRefresh = memoRuns;
    effectLog.length = 0;

    await act(() => {
      refreshUpdated(family, WidgetV2);
    });

    // State preserved, memo & callback recomputed, effects cleaned up and re-run.
    expect(container.textContent).toBe("v2:3");
    expect(invokeCallback()).toBe("cb-v2");
    expect(memoRuns).toBeGreaterThan(runsBeforeRefresh);
    expect(effectLog).toContain("bp-v1:abort");
    expect(effectLog).toContain("bp-v2");
    expect(effectLog).toContain("rx-v1:abort");
    expect(effectLog).toContain("rx-v2");

    // Subsequent ordinary renders of V2 resume normal memoization.
    const runsAfterRefresh = memoRuns;
    effectLog.length = 0;
    flushSync(() => setCount(3));
    expect(memoRuns).toBe(runsAfterRefresh);
    expect(effectLog).toEqual([]);
  });
});
