import {
  Activity,
  createElement,
  ErrorBoundary,
  readPromise,
  type StartTransition,
  type StateSetter,
  Suspense,
  transition,
  useActionState,
  useBeforeLayout,
  useOptimistic,
  useState,
  useTransition,
} from "@bgub/fig";
import { describe, expect, it, vi } from "vitest";
import { createRoot, flushSync, hydrateRoot, on } from "./index.ts";
import {
  deferred,
  FakeElement,
  FakeText,
  installFakeDocument,
  waitForHostTurns,
} from "./test-utils.ts";

declare const __FIG_DEV__: boolean;

installFakeDocument();

function box<T>(): { current: T | null } {
  return { current: null };
}

function requireValue<T>(holder: { current: T | null }): T {
  if (holder.current === null) throw new Error("Expected a captured value.");
  return holder.current;
}

describe("useOptimistic", () => {
  it("applies optimistic state immediately during a transition and commits the final value atomically", async () => {
    const save = deferred<string>();
    const renders: string[] = [];
    const runSave = box<() => void>();

    function App() {
      const [committed, setCommitted] = useState("initial");
      const [isPending, startTransition] = useTransition();
      const [value, setOptimistic] = useOptimistic(committed);

      runSave.current = () => {
        startTransition(async (_signal, update) => {
          setOptimistic("saving…");
          const saved = await save.promise;
          update(() => setCommitted(saved));
        });
      };

      const label = `${isPending ? "Pending" : "Idle"}:${value}`;
      renders.push(label);
      return createElement("main", null, label);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Idle:initial");
    renders.length = 0;

    requireValue(runSave)();
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:saving…");

    save.resolve("saved");
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:saved");
    // No intermediate flicker back to "initial" between optimistic and saved.
    expect(renders).not.toContain("Pending:initial");
    expect(renders).not.toContain("Idle:initial");

    flushSync(() => root.unmount());
  });

  it.each(["transition", "useTransition"] as const)(
    "keeps a nested optimistic update until the enclosing %s commits",
    async (owner) => {
      const save = deferred<void>();
      const runSave = box<() => void>();
      const renders: string[] = [];

      function App() {
        const [committed, setCommitted] = useState("initial");
        const [value, setOptimistic] = useOptimistic(committed);
        const [, start] = useTransition();
        const run: StartTransition =
          owner === "transition" ? transition : start;
        runSave.current = () => {
          run(async (_signal, update) => {
            transition(() => setOptimistic("opt"));
            await save.promise;
            update(() => setCommitted("final"));
          });
        };
        renders.push(value);
        return createElement("main", null, value);
      }

      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      flushSync(() => root.render(createElement(App, null)));
      renders.length = 0;
      requireValue(runSave)();
      await waitForHostTurns();
      expect(container.textContent).toBe("opt");

      save.resolve();
      await waitForHostTurns();
      expect(container.textContent).toBe("final");
      expect(renders).not.toContain("initial");
      flushSync(() => root.unmount());
    },
  );

  it("keeps the enclosing scope alive for a returned async transition", async () => {
    const setter = box<StateSetter<string>>();
    function App() {
      const [value, setOptimistic] = useOptimistic("base");
      setter.current = setOptimistic;
      return createElement("main", null, value);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    const save = deferred<void>();
    const result = transition(() =>
      transition(async () => {
        requireValue(setter)("saving");
        await save.promise;
      }),
    );
    await waitForHostTurns();
    expect(container.textContent).toBe("saving");
    save.reject(new Error("offline"));
    await expect(result).rejects.toThrow("offline");
    await waitForHostTurns();
    expect(container.textContent).toBe("base");
    flushSync(() => root.unmount());
  });

  it("reverts automatically when a transition settles without updating committed state", async () => {
    const save = deferred<void>();
    const runSave = box<() => void>();

    function App() {
      const [isPending, startTransition] = useTransition();
      const [value, setOptimistic] = useOptimistic("committed");

      runSave.current = () => {
        startTransition(async () => {
          setOptimistic("temporary");
          await save.promise;
        });
      };

      return createElement(
        "main",
        null,
        `${isPending ? "Pending" : "Idle"}:${value}`,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Idle:committed");

    requireValue(runSave)();
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:temporary");

    save.resolve();
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:committed");

    flushSync(() => root.unmount());
  });

  it("rebases optimistic updaters on top of newer committed passthrough values", async () => {
    const save = deferred<string>();
    const addOptimisticItem = box<() => void>();
    const pushServerItem = box<(item: string) => void>();

    function App() {
      const [items, setItems] = useState<string[]>(["a"]);
      const [, startTransition] = useTransition();
      const [visible, setOptimistic] = useOptimistic(items);

      pushServerItem.current = (item) => setItems((list) => [...list, item]);
      addOptimisticItem.current = () => {
        startTransition(async (_signal, update) => {
          setOptimistic((list) => [...list, "optimistic"]);
          const created = await save.promise;
          update(() => setItems((list) => [...list, created]));
        });
      };

      return createElement("main", null, visible.join(","));
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("a");

    requireValue(addOptimisticItem)();
    await waitForHostTurns();
    expect(container.textContent).toBe("a,optimistic");

    // An unrelated committed update arrives while the transition is in flight.
    flushSync(() => requireValue(pushServerItem)("b"));
    expect(container.textContent).toBe("a,b,optimistic");

    save.resolve("c");
    await waitForHostTurns();
    expect(container.textContent).toBe("a,b,c");

    flushSync(() => root.unmount());
  });

  it("works in the synchronous prologue of useActionState and rolls back on caught error", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    let attempt = 0;
    const submit = box<(name: string) => void>();

    function App() {
      const [committed, run, isPending] = useActionState(
        async (previous: string, name: string, _signal: AbortSignal) => {
          setOptimistic(`${name} (saving)`);
          attempt += 1;
          try {
            return await (attempt === 1 ? first.promise : second.promise);
          } catch {
            return previous;
          }
        },
        "initial",
      );
      const [value, setOptimistic] = useOptimistic(committed);
      submit.current = run;

      return createElement(
        "main",
        null,
        `${isPending ? "Pending" : "Idle"}:${value}`,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("Idle:initial");

    requireValue(submit)("Alice");
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:Alice (saving)");

    first.resolve("Alice");
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:Alice");

    requireValue(submit)("Bob");
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:Bob (saving)");

    second.reject(new Error("network"));
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:Alice");

    flushSync(() => root.unmount());
  });

  it("drops a nested optimistic updater immediately when a newer action supersedes its owner", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const submit = box<(item: string) => void>();

    function App() {
      const [items, run, isPending] = useActionState(
        async (previous: string[], item: string, _signal: AbortSignal) => {
          transition(() => setOptimistic((list) => [...list, `${item}*`]));
          const created = await (item === "one"
            ? first.promise
            : second.promise);
          return [...previous, created];
        },
        ["base"],
      );
      const [visible, setOptimistic] = useOptimistic(items);
      submit.current = run;

      return createElement(
        "main",
        null,
        `${isPending ? "Pending" : "Idle"}:${visible.join(",")}`,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));

    requireValue(submit)("one");
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:base,one*");

    // Supersede the first run before it resolves: "one*" must vanish right away.
    requireValue(submit)("two");
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:base,two*");

    // Late resolution of the superseded run stays inert.
    first.resolve("one");
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:base,two*");

    second.resolve("two");
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:base,two");

    flushSync(() => root.unmount());
  });

  it("tracks concurrent independent transitions separately on one useOptimistic hook", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const startFirst = box<() => void>();
    const startSecond = box<() => void>();

    function App() {
      const [items, setItems] = useState<string[]>([]);
      const [, startA] = useTransition();
      const [, startB] = useTransition();
      const [visible, setOptimistic] = useOptimistic(items);

      startFirst.current = () => {
        startA(async (_signal, update) => {
          setOptimistic((list) => [...list, "a*"]);
          const saved = await first.promise;
          update(() => setItems((list) => [...list, saved]));
        });
      };
      startSecond.current = () => {
        startB(async (_signal, update) => {
          setOptimistic((list) => [...list, "b*"]);
          const saved = await second.promise;
          update(() => setItems((list) => [...list, saved]));
        });
      };

      return createElement("main", null, visible.join(","));
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));

    requireValue(startFirst)();
    requireValue(startSecond)();
    await waitForHostTurns();
    expect(container.textContent).toBe("a*,b*");

    first.resolve("a");
    await waitForHostTurns();
    // Transition A committed "a" and dropped "a*", while "b*" rebased on ["a"].
    expect(container.textContent).toBe("a,b*");

    second.resolve("b");
    await waitForHostTurns();
    expect(container.textContent).toBe("a,b");

    flushSync(() => root.unmount());
  });

  it("retries the pending optimistic value when its data arrives before settlement", async () => {
    const data = deferred<string>();
    const setter = box<StateSetter<string>>();
    function App() {
      const [value, set] = useOptimistic("base");
      setter.current = set;
      return createElement(
        "main",
        null,
        value === "pending" ? readPromise(data.promise) : value,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() =>
      root.render(
        createElement(
          Suspense,
          { fallback: "loading" },
          createElement(App, null),
        ),
      ),
    );
    const set = requireValue(setter);
    await transition(async (_signal, update) => {
      set("pending");
      await waitForHostTurns();
      expect(container.textContent).toContain("loading");
      update(() => set("ignored while hidden"));
      data.resolve("loaded");
      await waitForHostTurns();
      expect(container.textContent).toBe("loaded");
    });
    await waitForHostTurns();
    expect(container.textContent).toBe("base");
    flushSync(() => root.unmount());
  });

  it("keeps the optimistic overlay visible while a settling transition suspends under Suspense", async () => {
    const save = deferred<string>();
    const detail = deferred<string>();
    const runSave = box<() => void>();
    const bumpCount = box<() => void>();

    function Detail({ ready }: { ready: boolean }) {
      const text = ready ? readPromise(detail.promise) : "loaded";
      return createElement("span", null, text);
    }

    function App() {
      const [count, setCount] = useState(0);
      const [committed, setCommitted] = useState("old");
      const [ready, setReady] = useState(false);
      const [isPending, startTransition] = useTransition();
      const [value, setOptimistic] = useOptimistic(committed);

      bumpCount.current = () => setCount((n) => n + 1);
      runSave.current = () => {
        startTransition(async (_signal, update) => {
          setOptimistic("optimistic");
          const saved = await save.promise;
          update(() => {
            setCommitted(saved);
            setReady(true);
          });
        });
      };

      return createElement(
        "main",
        null,
        `${count}:${isPending ? "Pending" : "Idle"}:${value}:`,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "fallback") },
          createElement(Detail, { ready }),
        ),
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("0:Idle:old:loaded");

    requireValue(runSave)();
    await waitForHostTurns();
    expect(container.textContent).toBe("0:Pending:optimistic:loaded");

    // Save resolves and triggers Suspense on the transition lane.
    save.resolve("fresh");
    await waitForHostTurns();
    expect(container.textContent).toBe("0:Pending:optimistic:loaded");

    // An urgent unrelated update renders while the transition is still suspended:
    // the optimistic overlay must stay visible until the transition commits.
    flushSync(() => requireValue(bumpCount)());
    expect(container.textContent).toBe("1:Pending:optimistic:loaded");

    detail.resolve("new-detail");
    await waitForHostTurns();
    expect(container.textContent).toBe("1:Idle:fresh:new-detail");

    flushSync(() => root.unmount());
  });

  it("supports top-level transition() and post-await update() calls", async () => {
    const step1 = deferred<void>();
    const step2 = deferred<string>();
    const runTopLevel = box<() => void>();

    function App() {
      const [committed, setCommitted] = useState("idle");
      const [value, setOptimistic] = useOptimistic(committed);

      runTopLevel.current = () => {
        void transition(async (_signal, update) => {
          setOptimistic("step-1");
          await step1.promise;
          update(() => setOptimistic("step-2"));
          const finalValue = await step2.promise;
          update(() => setCommitted(finalValue));
        });
      };

      return createElement("main", null, value);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(App, null)));
    expect(container.textContent).toBe("idle");

    requireValue(runTopLevel)();
    await waitForHostTurns();
    expect(container.textContent).toBe("step-1");

    step1.resolve();
    await waitForHostTurns();
    expect(container.textContent).toBe("step-2");

    step2.resolve("done");
    await waitForHostTurns();
    expect(container.textContent).toBe("done");

    flushSync(() => root.unmount());
  });

  it("clears optimistic overlays when Activity hides and does not error on unmount during an outer transition", async () => {
    const innerPending = deferred<void>();
    const outerPending = deferred<void>();
    const startInner = box<StartTransition>();
    const setChildOptimistic = box<StateSetter<string>>();

    function Inner() {
      const [isPending, start] = useTransition();
      const [value, setOptimistic] = useOptimistic("clean");
      startInner.current = start;
      setChildOptimistic.current = setOptimistic;
      return createElement(
        "main",
        null,
        `${isPending ? "Pending" : "Idle"}:${value}`,
      );
    }

    function App({
      mode,
      showChild,
    }: {
      mode: "visible" | "hidden";
      showChild: boolean;
    }) {
      return createElement(
        Activity,
        { mode },
        showChild ? createElement(Inner, null) : null,
      );
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() =>
      root.render(createElement(App, { mode: "visible", showChild: true })),
    );

    requireValue(startInner)(async () => {
      requireValue(setChildOptimistic)("dirty");
      await innerPending.promise;
    });
    await waitForHostTurns();
    expect(container.textContent).toBe("Pending:dirty");

    flushSync(() =>
      root.render(createElement(App, { mode: "hidden", showChild: true })),
    );
    flushSync(() =>
      root.render(createElement(App, { mode: "visible", showChild: true })),
    );
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:clean");

    // Start an outer transition touching the child's optimistic hook, then
    // unmount the child before the outer transition settles.
    void transition(async () => {
      requireValue(setChildOptimistic)("outer");
      await outerPending.promise;
    });
    await waitForHostTurns();
    expect(container.textContent).toBe("Idle:outer");

    flushSync(() =>
      root.render(createElement(App, { mode: "visible", showChild: false })),
    );
    outerPending.resolve();
    await waitForHostTurns();
    expect(container.textContent).toBe("");

    flushSync(() => root.unmount());
  });

  it("reuses hydrated content and rolls back a rejected top-level transition", async () => {
    const setter = box<StateSetter<string>>();
    function App() {
      const [value, setOptimistic] = useOptimistic("saved");
      setter.current = setOptimistic;
      return createElement("main", null, value);
    }
    const container = new FakeElement("root");
    const main = new FakeElement("main");
    main.appendChild(new FakeText("saved"));
    container.appendChild(main);
    const root = flushSync(() =>
      hydrateRoot(container as unknown as Element, createElement(App, null)),
    );
    expect(container.childNodes[0]).toBe(main);
    const save = deferred<void>();
    const result = transition(() => {
      requireValue(setter)("pending");
      return save.promise;
    });
    await waitForHostTurns();
    expect(main.textContent).toBe("pending");
    save.reject(new Error("offline"));
    await expect(result).rejects.toThrow("offline");
    await waitForHostTurns();
    expect(main.textContent).toBe("saved");
    flushSync(() => root.unmount());
  });

  it("detaches a lone optimistic hook from an outer scope on hide and unmount", async () => {
    const setter = box<StateSetter<string>>();
    function Child() {
      const [value, setOptimistic] = useOptimistic("base");
      setter.current = setOptimistic;
      return createElement("main", null, value);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    function show(mode: "visible" | "hidden") {
      flushSync(() =>
        root.render(
          createElement(Activity, { mode }, createElement(Child, null)),
        ),
      );
    }

    show("visible");
    const set = requireValue(setter);
    show("visible"); // Reuse the clean hook array before it acquires listeners.
    expect(setter.current).toBe(set);
    await transition(async (signal, update) => {
      const add = vi.spyOn(signal, "addEventListener");
      const remove = vi.spyOn(signal, "removeEventListener");
      set("outer");
      set((value) => value + "!");
      await waitForHostTurns();
      expect(container.textContent).toBe("outer!");
      expect(add).toHaveBeenCalledTimes(1);

      show("hidden");
      expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0][1]);
      update(() => set("hidden"));
      show("visible");
      expect(container.textContent).toBe("base");
      expect(setter.current).toBe(set);

      update(() => set("again"));
      await waitForHostTurns();
      expect(container.textContent).toBe("again");
      flushSync(() => root.unmount());
      expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[1][1]);
      update(() => set("unmounted"));
      expect(add).toHaveBeenCalledTimes(2);
    });
  });

  it("rejects updates outside a transition in dev and ignores them in production", async () => {
    const setOptimisticRef = box<StateSetter<string>>();

    function Outside() {
      const [value, setOptimistic] = useOptimistic("ok");
      setOptimisticRef.current = setOptimistic;
      return createElement("main", null, value);
    }

    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() => root.render(createElement(Outside, null)));

    const outside = () => requireValue(setOptimisticRef)("bad");
    const message =
      "Optimistic state updates must occur inside a transition or action.";
    const insideFlushSync = () => transition(() => flushSync(outside));
    for (const call of [outside, insideFlushSync]) {
      if (__FIG_DEV__) expect(call).toThrow(message);
      else expect(call).not.toThrow();
    }
    await waitForHostTurns();
    expect(container.textContent).toBe("ok");

    // A synchronous discrete DOM event dispatched inside a transition must not
    // inherit the outer transition scope.
    let eventError: unknown = null;
    function SyncEventTrap() {
      const [value, setOptimistic] = useOptimistic("ok");
      return createElement(
        "button",
        {
          mix: on("click", () => {
            try {
              setOptimistic("leaked");
            } catch (error) {
              eventError = error;
            }
          }),
        },
        value,
      );
    }
    flushSync(() => root.render(createElement(SyncEventTrap, null)));
    const button = container.childNodes[0] as FakeElement;
    await transition(async () => {
      button.dispatch("click");
      if (__FIG_DEV__) expect(eventError).toEqual(new Error(message));
      else expect(eventError).toBeNull();
      await waitForHostTurns();
      expect(button.textContent).toBe("ok");
    });
    flushSync(() => root.unmount());
  });

  it("rejects updates during render", () => {
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    function DuringRender() {
      const [value, setOptimistic] = useOptimistic("ok");
      setOptimistic("bad");
      return createElement("main", null, value);
    }
    expect(() =>
      flushSync(() =>
        root.render(
          createElement(
            ErrorBoundary,
            {
              fallback: (error: unknown) =>
                createElement("main", null, (error as Error).message),
            },
            createElement(DuringRender, null),
          ),
        ),
      ),
    ).not.toThrow();
    expect(container.textContent).toBe(
      "State updates are not allowed while rendering a component.",
    );

    flushSync(() => root.unmount());
  });

  it.runIf(__FIG_DEV__)(
    "rejects updates in useBeforeLayout in development",
    async () => {
      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      function InBeforeLayout() {
        const [value, setOptimistic] = useOptimistic("ok");
        useBeforeLayout(() => {
          transition(() => setOptimistic("bad"));
          return undefined;
        }, []);
        return createElement("main", null, value);
      }
      flushSync(() =>
        root.render(
          createElement(
            ErrorBoundary,
            {
              fallback: (error: unknown) =>
                createElement("main", null, (error as Error).message),
              key: "layout",
            },
            createElement(InBeforeLayout, null),
          ),
        ),
      );
      await waitForHostTurns();
      expect(container.textContent).toBe(
        "State updates are not allowed from useBeforeLayout effects.",
      );

      flushSync(() => root.unmount());
    },
  );

  it.runIf(__FIG_DEV__)(
    "publishes optimistic hooks to DevTools snapshots",
    async () => {
      const save = deferred<void>();
      const snapshots: Array<{ kind: string; state?: unknown }[]> = [];
      const runSave = box<() => void>();

      const target = globalThis as Record<string, unknown>;
      const previousHook = target.__FIG_DEVTOOLS_GLOBAL_HOOK__;
      target.__FIG_DEVTOOLS_GLOBAL_HOOK__ = {
        inject: () => 1,
        onCommitRoot: (
          _rendererId: number,
          snapshot: {
            tree: {
              children: Array<{
                hooks: Array<{ kind: string; state?: unknown }>;
              }>;
            };
          },
        ) => {
          const appFiber = snapshot.tree.children[0];
          if (appFiber !== undefined) snapshots.push(appFiber.hooks);
        },
      };

      try {
        function App() {
          const [, startTransition] = useTransition();
          const [value, setOptimistic] = useOptimistic("saved");
          runSave.current = () => {
            startTransition(async () => {
              setOptimistic("optimistic");
              await save.promise;
            });
          };
          return createElement("main", null, value);
        }

        const container = new FakeElement("root");
        const root = createRoot(container as unknown as Element);
        flushSync(() => root.render(createElement(App, null)));
        expect(snapshots.at(-1)?.find((h) => h.kind === "optimistic")).toEqual({
          id: 2,
          kind: "optimistic",
          state: "saved",
        });

        requireValue(runSave)();
        await waitForHostTurns();
        expect(snapshots.at(-1)?.find((h) => h.kind === "optimistic")).toEqual({
          id: 2,
          kind: "optimistic",
          state: "optimistic",
        });

        save.resolve();
        await waitForHostTurns();
        expect(snapshots.at(-1)?.find((h) => h.kind === "optimistic")).toEqual({
          id: 2,
          kind: "optimistic",
          state: "saved",
        });

        flushSync(() => root.unmount());
      } finally {
        target.__FIG_DEVTOOLS_GLOBAL_HOOK__ = previousHook;
      }
    },
  );
});
