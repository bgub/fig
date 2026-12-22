import {
  Activity,
  createElement,
  ErrorBoundary,
  readPromise,
  Suspense,
  useBeforeLayout,
  useBeforePaint,
  useReactive,
  useState,
} from "@bgub/fig";
import { describe, expect, it } from "vitest";
import { act } from "./act.ts";
import { createRoot, flushSync } from "./index.ts";
import {
  deferred,
  waitForHostTurns,
  FakeElement,
  installFakeDocument,
} from "./test-utils.ts";

installFakeDocument();

// Tests run in development mode, where Fig strict-runs first-time effects:
// run, abort, run again with a fresh signal. Deps-change reruns and unmount
// aborts stay single.
describe("@bgub/fig-dom effects", () => {
  it("runs effect phases in commit order", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App() {
      useBeforeLayout(() => {
        calls.push(`before-layout:${container.textContent}`);
      });
      useBeforePaint(() => {
        calls.push(`before-paint:${container.textContent}`);
      });
      useReactive(() => {
        calls.push(`reactive:${container.textContent}`);
      });

      return createElement("main", null, "Committed");
    }

    flushSync(() => root.render(createElement(App, null)));
    expect(calls).toEqual([
      "before-layout:",
      "before-layout:",
      "before-paint:Committed",
      "before-paint:Committed",
    ]);

    await waitForHostTurns();
    expect(calls).toEqual([
      "before-layout:",
      "before-layout:",
      "before-paint:Committed",
      "before-paint:Committed",
      "reactive:Committed",
      "reactive:Committed",
    ]);
  });

  it("respects reactive deps and aborts changed effects", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ value }: { value: number }) {
      useReactive(
        (signal) => {
          calls.push(`run:${value}`);
          signal.addEventListener("abort", () => calls.push(`abort:${value}`), {
            once: true,
          });
        },
        [value],
      );

      return createElement("main", null, value);
    }

    root.render(createElement(App, { value: 1 }));
    await waitForHostTurns();
    expect(calls).toEqual(["run:1", "abort:1", "run:1"]);

    root.render(createElement(App, { value: 1 }));
    await waitForHostTurns();
    expect(calls).toEqual(["run:1", "abort:1", "run:1"]);

    root.render(createElement(App, { value: 2 }));
    await waitForHostTurns();
    expect(calls).toEqual(["run:1", "abort:1", "run:1", "abort:1", "run:2"]);

    root.unmount();
    await waitForHostTurns();
    expect(calls).toEqual([
      "run:1",
      "abort:1",
      "run:1",
      "abort:1",
      "run:2",
      "abort:2",
    ]);
  });

  it("flushes pending reactive effects before rendering new work", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ value }: { value: number }) {
      useReactive(
        (signal) => {
          calls.push(`run:${value}`);
          signal.addEventListener("abort", () => calls.push(`abort:${value}`), {
            once: true,
          });
        },
        [value],
      );

      return createElement("main", null, value);
    }

    flushSync(() => root.render(createElement(App, { value: 1 })));
    expect(calls).toEqual([]);

    root.render(createElement(App, { value: 2 }));
    await waitForHostTurns();

    expect(calls).toEqual(["run:1", "abort:1", "run:1", "abort:1", "run:2"]);
  });

  it("aborts before-layout and before-paint signals on deps changes and unmount", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ value }: { value: number }) {
      useBeforeLayout(
        (signal) => {
          calls.push(`layout:${value}`);
          signal.addEventListener(
            "abort",
            () => calls.push(`abort-layout:${value}`),
            { once: true },
          );
        },
        [value],
      );
      useBeforePaint(
        (signal) => {
          calls.push(`paint:${value}`);
          signal.addEventListener(
            "abort",
            () => calls.push(`abort-paint:${value}`),
            { once: true },
          );
        },
        [value],
      );

      return createElement("main", null, value);
    }

    flushSync(() => root.render(createElement(App, { value: 1 })));
    flushSync(() => root.render(createElement(App, { value: 2 })));
    flushSync(() => root.unmount());

    expect(calls).toEqual([
      "layout:1",
      "abort-layout:1",
      "layout:1",
      "paint:1",
      "abort-paint:1",
      "paint:1",
      "abort-layout:1",
      "layout:2",
      "abort-paint:1",
      "paint:2",
      "abort-layout:2",
      "abort-paint:2",
    ]);
  });

  it("does not rerun empty-deps effects on updates", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ value }: { value: number }) {
      useReactive((signal) => {
        calls.push(`mount:${value}`);
        signal.addEventListener("abort", () => calls.push(`abort:${value}`), {
          once: true,
        });
      }, []);

      return createElement("main", null, value);
    }

    root.render(createElement(App, { value: 1 }));
    await waitForHostTurns();
    root.render(createElement(App, { value: 2 }));
    await waitForHostTurns();

    expect(calls).toEqual(["mount:1", "abort:1", "mount:1"]);

    root.unmount();
    await waitForHostTurns();
    expect(calls).toEqual(["mount:1", "abort:1", "mount:1", "abort:1"]);
  });

  it("aborts only the removed subtree effects", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function Child() {
      useReactive((signal) => {
        calls.push("child:run");
        signal.addEventListener("abort", () => calls.push("child:abort"), {
          once: true,
        });
      }, []);

      return createElement("span", null, "Child");
    }

    function App({ showChild }: { showChild: boolean }) {
      useReactive((signal) => {
        calls.push("parent:run");
        signal.addEventListener("abort", () => calls.push("parent:abort"), {
          once: true,
        });
      }, []);

      return createElement(
        "main",
        null,
        showChild ? createElement(Child) : null,
      );
    }

    const parentMount = ["parent:run", "parent:abort", "parent:run"];
    const childMount = ["child:run", "child:abort", "child:run"];

    root.render(createElement(App, { showChild: true }));
    await waitForHostTurns();
    expect(calls).toEqual([...childMount, ...parentMount]);

    root.render(createElement(App, { showChild: false }));
    await waitForHostTurns();
    expect(calls).toEqual([...childMount, ...parentMount, "child:abort"]);

    root.unmount();
    await waitForHostTurns();
    expect(calls).toEqual([
      ...childMount,
      ...parentMount,
      "child:abort",
      "parent:abort",
    ]);
  });

  it("reruns only effects whose deps changed", async () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ a, b }: { a: number; b: number }) {
      useReactive(
        (signal) => {
          calls.push(`a:${a}`);
          signal.addEventListener("abort", () => calls.push(`abort-a:${a}`), {
            once: true,
          });
        },
        [a],
      );
      useReactive(
        (signal) => {
          calls.push(`b:${b}`);
          signal.addEventListener("abort", () => calls.push(`abort-b:${b}`), {
            once: true,
          });
        },
        [b],
      );

      return createElement("main", null, a, b);
    }

    root.render(createElement(App, { a: 1, b: 1 }));
    await waitForHostTurns();
    root.render(createElement(App, { a: 2, b: 1 }));
    await waitForHostTurns();

    expect(calls).toEqual([
      "a:1",
      "abort-a:1",
      "a:1",
      "b:1",
      "abort-b:1",
      "b:1",
      "abort-a:1",
      "a:2",
    ]);
  });

  it("aborts all updating sibling effects before running any setup across phases", async () => {
    for (const [label, useEffectHook] of [
      ["before-layout", useBeforeLayout],
      ["before-paint", useBeforePaint],
      ["reactive", useReactive],
    ] as const) {
      const log: string[] = [];
      function Item({ name, dep }: { name: string; dep: number }) {
        useEffectHook(
          (signal) => {
            log.push(`${label}:setup ${name}${dep}`);
            signal.addEventListener("abort", () =>
              log.push(`${label}:abort ${name}${dep}`),
            );
          },
          [dep],
        );
        return null;
      }

      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      const tree = (dep: number) => [
        createElement(Item, { key: "a", name: "a", dep }),
        createElement(Item, { key: "b", name: "b", dep }),
      ];

      await act(() => root.render(tree(0)));
      log.length = 0;
      await act(() => root.render(tree(1)));
      expect(log).toEqual([
        `${label}:abort a0`,
        `${label}:abort b0`,
        `${label}:setup a1`,
        `${label}:setup b1`,
      ]);
      flushSync(() => root.unmount());
    }
  });

  it("preserves shared singleton handoff between updating siblings", async () => {
    const shortcuts = new Map<string, string>();
    function Owner({ id, active }: { id: string; active: boolean }) {
      useReactive(
        (signal) => {
          if (!active) return;
          shortcuts.set("save", id);
          signal.addEventListener("abort", () => {
            shortcuts.delete("save");
          });
        },
        [active],
      );
      return null;
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const tree = (current: string) => [
      createElement(Owner, { key: "a", id: "a", active: current === "a" }),
      createElement(Owner, { key: "b", id: "b", active: current === "b" }),
    ];

    await act(() => root.render(tree("b")));
    expect(shortcuts.get("save")).toBe("b");
    await act(() => root.render(tree("a")));
    expect(shortcuts.get("save")).toBe("a");
    flushSync(() => root.unmount());
    expect(shortcuts.has("save")).toBe(false);
  });

  it("aborts and sets up child effects before parent effects across updates", async () => {
    for (const [label, useEffectHook] of [
      ["before-layout", useBeforeLayout],
      ["before-paint", useBeforePaint],
      ["reactive", useReactive],
    ] as const) {
      const log: string[] = [];
      function Child({ dep }: { dep: number }) {
        useEffectHook(
          (signal) => {
            log.push(`${label}:child:setup ${dep}`);
            signal.addEventListener("abort", () =>
              log.push(`${label}:child:abort ${dep}`),
            );
          },
          [dep],
        );
        return null;
      }
      function Parent({ dep }: { dep: number }) {
        useEffectHook(
          (signal) => {
            log.push(`${label}:parent:setup ${dep}`);
            signal.addEventListener("abort", () =>
              log.push(`${label}:parent:abort ${dep}`),
            );
          },
          [dep],
        );
        return createElement(Child, { dep });
      }

      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      await act(() => root.render(createElement(Parent, { dep: 1 })));
      log.length = 0;
      await act(() => root.render(createElement(Parent, { dep: 2 })));
      expect(log).toEqual([
        `${label}:child:abort 1`,
        `${label}:parent:abort 1`,
        `${label}:child:setup 2`,
        `${label}:parent:setup 2`,
      ]);
      flushSync(() => root.unmount());
    }
  });

  it("aborts child effects before parent effects on deletion, root unmount, Activity hide, and Suspense fallback", async () => {
    for (const mode of [
      "delete",
      "unmount",
      "activity-hide",
      "suspense-hide",
    ] as const) {
      const log: string[] = [];
      const gate = deferred<void>();
      let block = false;
      let triggerBlock!: (v: boolean) => void;

      function Leaf({ name }: { name: string }) {
        useBeforePaint((signal) => {
          signal.addEventListener("abort", () =>
            log.push(`leaf:${name}:paint`),
          );
        }, []);
        useReactive((signal) => {
          signal.addEventListener("abort", () =>
            log.push(`leaf:${name}:reactive`),
          );
        }, []);
        return createElement("span", null, name);
      }
      function Parent() {
        useBeforePaint((signal) => {
          signal.addEventListener("abort", () => log.push("parent:paint"));
        }, []);
        useReactive((signal) => {
          signal.addEventListener("abort", () => log.push("parent:reactive"));
        }, []);
        return createElement("div", null, [
          createElement(Leaf, { key: "a", name: "a" }),
          createElement(Leaf, { key: "b", name: "b" }),
        ]);
      }
      function Blocker() {
        const [blocked, setBlocked] = useState(false);
        triggerBlock = setBlocked;
        if (blocked || block) readPromise(gate.promise);
        return null;
      }

      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      const tree = (active: boolean) => {
        if (mode === "activity-hide") {
          return createElement(
            Activity,
            { mode: active ? "visible" : "hidden" },
            createElement(Parent),
          );
        }
        if (mode === "suspense-hide") {
          return createElement(
            Suspense,
            { fallback: "loading" },
            createElement(Parent),
            createElement(Blocker),
          );
        }
        return active ? createElement(Parent) : null;
      };

      await act(() => root.render(tree(true)));
      log.length = 0;

      if (mode === "unmount") {
        await act(() => root.unmount());
      } else if (mode === "suspense-hide") {
        block = true;
        await act(() => triggerBlock(true));
      } else {
        await act(() => root.render(tree(false)));
      }

      expect(log).toEqual([
        "leaf:a:paint",
        "leaf:a:reactive",
        "leaf:b:paint",
        "leaf:b:reactive",
        "parent:paint",
        "parent:reactive",
      ]);

      if (mode !== "unmount") flushSync(() => root.unmount());
    }
  });

  it("skips starting a sibling whose abort pass unmounts it", async () => {
    const log: string[] = [];
    let armed = false;
    let hideB!: () => void;
    function A({ dep }: { dep: number }) {
      useReactive(
        (signal) => {
          log.push(`A:setup:${dep}`);
          signal.addEventListener("abort", () => {
            log.push(`A:abort:${dep}`);
            if (armed) {
              armed = false;
              flushSync(() => hideB());
            }
          });
        },
        [dep],
      );
      return null;
    }
    function B({ dep }: { dep: number }) {
      useReactive(
        (signal) => {
          log.push(`B:setup:${dep}`);
          signal.addEventListener("abort", () => log.push(`B:abort:${dep}`));
        },
        [dep],
      );
      return null;
    }
    function App({ dep }: { dep: number }) {
      const [showB, setShowB] = useState(true);
      hideB = () => setShowB(false);
      return [
        createElement(A, { key: "a", dep }),
        showB ? createElement(B, { key: "b", dep }) : null,
      ];
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    await act(() => root.render(createElement(App, { dep: 1 })));
    log.length = 0;
    armed = true;
    await act(() => root.render(createElement(App, { dep: 2 })));
    expect(log).toEqual(["A:abort:1", "B:abort:1", "A:setup:2"]);
    flushSync(() => root.unmount());
  });

  it("does not run a stale reactive effect after a superseding re-entrant flush throws into an ErrorBoundary", async () => {
    const log: string[] = [];
    let setBDep!: (n: number) => void;
    let bumpTick!: () => void;
    let armed = false;

    function A({ dep }: { dep: number }) {
      useReactive(
        (signal) => {
          log.push(`A:setup:${dep}`);
          if (armed && dep === 2) {
            armed = false;
            flushSync(() => setBDep(3));
            flushSync(() => bumpTick());
          }
          signal.addEventListener("abort", () => log.push(`A:abort:${dep}`));
        },
        [dep],
      );
      return null;
    }

    function B({ dep }: { dep: number }) {
      useReactive(
        (signal) => {
          log.push(`B:setup:${dep}`);
          signal.addEventListener("abort", () => log.push(`B:abort:${dep}`));
          if (dep === 3) throw new Error("B3 failed");
        },
        [dep],
      );
      return null;
    }

    function Tick() {
      const [n, setN] = useState(0);
      bumpTick = () => setN((v) => v + 1);
      return createElement("span", null, n);
    }

    function App({ dep }: { dep: number }) {
      const [overrideB, setOverrideB] = useState<number | null>(null);
      setBDep = setOverrideB;
      return [
        createElement(A, { key: "a", dep }),
        createElement(
          ErrorBoundary,
          { key: "eb", fallback: "caught" },
          createElement(B, { dep: overrideB ?? dep }),
        ),
        createElement(Tick, { key: "t" }),
      ];
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    await act(() => root.render(createElement(App, { dep: 1 })));
    log.length = 0;
    armed = true;
    await act(() => root.render(createElement(App, { dep: 2 })));
    expect(log).toEqual([
      "A:abort:1",
      "B:abort:1",
      "A:setup:2",
      "B:setup:3",
      "B:abort:3",
    ]);
    expect(container.textContent).toContain("caught");
    flushSync(() => root.unmount());
  });
});
