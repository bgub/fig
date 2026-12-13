// @vitest-environment happy-dom
import { type FigNode, useCallback, useStableEvent, useState } from "@bgub/fig";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "./act.ts";
import {
  type Bind,
  composeBind,
  createRoot,
  flushSync,
  on,
  type FigRoot,
} from "./index.ts";

const roots: FigRoot[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function createHost(): HTMLDivElement {
  const host = document.createElement("div");
  document.body.append(host);
  return host;
}

describe("bind stability and cleanup patterns", () => {
  it("demonstrates inline focus bind stealing focus after save, while stable useCallback bind preserves focus", () => {
    const inlineHost = createHost();
    const inlineRoot = createRoot(inlineHost);
    roots.push(inlineRoot);

    function InlineFocusForm(): FigNode {
      const [savedCount, setSavedCount] = useState(0);
      return (
        <form>
          <input
            id="inline-field"
            bind={(el) => {
              el.focus();
            }}
          />
          <button
            id="inline-save"
            type="button"
            mix={on("click", () => setSavedCount((n) => n + 1))}
          >
            Save ({savedCount})
          </button>
        </form>
      );
    }

    flushSync(() => inlineRoot.render(<InlineFocusForm />));
    const inlineInput = inlineHost.querySelector(
      "#inline-field",
    ) as HTMLInputElement;
    const inlineSave = inlineHost.querySelector(
      "#inline-save",
    ) as HTMLButtonElement;
    expect(document.activeElement).toBe(inlineInput);

    // User clicks Save: focus moves to Save button, click triggers re-render,
    // and the inline bind steals focus back to the input.
    inlineSave.focus();
    expect(document.activeElement).toBe(inlineSave);
    flushSync(() => inlineSave.click());
    expect(inlineSave.textContent).toBe("Save (1)");
    expect(document.activeElement).toBe(inlineInput);

    const stableHost = createHost();
    const stableRoot = createRoot(stableHost);
    roots.push(stableRoot);

    function StableFocusForm(): FigNode {
      const [savedCount, setSavedCount] = useState(0);
      const focusOnMount = useCallback((el: HTMLInputElement): undefined => {
        el.focus();
      }, []);

      return (
        <form>
          <input id="stable-field" bind={focusOnMount} />
          <button
            id="stable-save"
            type="button"
            mix={on("click", () => setSavedCount((n) => n + 1))}
          >
            Save ({savedCount})
          </button>
        </form>
      );
    }

    flushSync(() => stableRoot.render(<StableFocusForm />));
    const stableInput = stableHost.querySelector(
      "#stable-field",
    ) as HTMLInputElement;
    const stableSave = stableHost.querySelector(
      "#stable-save",
    ) as HTMLButtonElement;
    expect(document.activeElement).toBe(stableInput);

    stableSave.focus();
    expect(document.activeElement).toBe(stableSave);
    flushSync(() => stableSave.click());
    expect(stableSave.textContent).toBe("Save (1)");
    expect(document.activeElement).toBe(stableSave);
  });

  it("shows inline stateful bind re-triggering renders even on same-value setState, while stable bind runs once", async () => {
    const inlineHost = createHost();
    const inlineRoot = createRoot(inlineHost);
    roots.push(inlineRoot);
    let inlineRenders = 0;
    let inlineBindRuns = 0;

    function LoopingBind(): FigNode {
      inlineRenders += 1;
      const [ready, setReady] = useState(true);
      return (
        <div
          bind={() => {
            inlineBindRuns += 1;
            // Guard to keep the test bounded: without stabilization, setting
            // the same value (`true`) still schedules another render.
            if (inlineBindRuns < 6) setReady(true);
          }}
        >
          {String(ready)}
        </div>
      );
    }

    await act(() => inlineRoot.render(<LoopingBind />));
    // Mount strict-runs twice (runs 1 & 2), then each scheduled re-render
    // allocates a new bind identity and triggers another same-value setState.
    expect(inlineBindRuns).toBe(6);
    expect(inlineRenders).toBeGreaterThan(2);

    const stableHost = createHost();
    const stableRoot = createRoot(stableHost);
    roots.push(stableRoot);
    let stableRenders = 0;
    let stableBindRuns = 0;

    function StableStatefulBind(): FigNode {
      stableRenders += 1;
      const [ready, setReady] = useState(true);
      const bindNode = useCallback((): undefined => {
        stableBindRuns += 1;
        setReady(true);
      }, []);
      return <div bind={bindNode}>{String(ready)}</div>;
    }

    await act(() => stableRoot.render(<StableStatefulBind />));
    // First-time dev strict run executes bind twice (run, abort, run), and the
    // resulting commit keeps the same bind identity so bind does not re-run.
    expect(stableBindRuns).toBe(2);
    // Initial render (strict 2x) + one committed follow-up render (strict 2x).
    expect(stableRenders).toBe(4);
  });

  it("avoids keydown listener churn and duplicate listeners with mix={on(...)} and stable bind + signal + useStableEvent", () => {
    // 1. Anti-pattern: inline bind re-registers keydown on every commit.
    const churnHost = createHost();
    const churnRoot = createRoot(churnHost);
    roots.push(churnRoot);
    let setChurnTick!: (next: (n: number) => number) => void;
    const observedChurn: number[] = [];

    function ChurnKeydown(): FigNode {
      const [tick, setTick] = useState(0);
      setChurnTick = setTick;
      return (
        <div
          id="churn-target"
          bind={(el, signal) => {
            el.addEventListener(
              "keydown",
              () => {
                observedChurn.push(tick);
              },
              { signal },
            );
          }}
        >
          {tick}
        </div>
      );
    }

    flushSync(() => churnRoot.render(<ChurnKeydown />));
    const churnEl = churnHost.querySelector("#churn-target") as HTMLDivElement;
    const churnAddSpy = vi.spyOn(churnEl, "addEventListener");

    flushSync(() => setChurnTick((n) => n + 1));
    flushSync(() => setChurnTick((n) => n + 1));
    expect(churnAddSpy).toHaveBeenCalledTimes(2);

    // 2. Fix for element events: mix={on("keydown", ...)} updates in place
    // without re-registering native listeners and never duplicates handlers.
    const mixHost = createHost();
    const mixRoot = createRoot(mixHost);
    roots.push(mixRoot);
    let setMixTick!: (next: (n: number) => number) => void;
    const mixEvents: number[] = [];

    function MixKeydown(): FigNode {
      const [tick, setTick] = useState(0);
      setMixTick = setTick;
      return (
        <input
          id="mix-input"
          mix={on("keydown", (event) => {
            if (event.key === "Enter") mixEvents.push(tick);
          })}
        />
      );
    }

    flushSync(() => mixRoot.render(<MixKeydown />));
    const mixInput = mixHost.querySelector("#mix-input") as HTMLInputElement;
    const rootAddSpy = vi.spyOn(mixHost, "addEventListener");
    const inputAddSpy = vi.spyOn(mixInput, "addEventListener");

    flushSync(() => setMixTick((n) => n + 1));
    flushSync(() => setMixTick((n) => n + 1));
    expect(rootAddSpy).not.toHaveBeenCalled();
    expect(inputAddSpy).not.toHaveBeenCalled();

    mixInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(mixEvents).toEqual([2]);

    mixRoot.unmount();
    mixInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(mixEvents).toEqual([2]);

    // 3. Fix for document/window shortcuts inside bind: stable useCallback +
    // bind AbortSignal + useStableEvent reads latest state, registers once,
    // has zero duplicates, and cleans up on element unmount.
    const docHost = createHost();
    const docRoot = createRoot(docHost);
    roots.push(docRoot);
    let setDraft!: (next: string) => void;
    let setOpen!: (next: boolean) => void;
    const closedDrafts: string[] = [];

    function ShortcutDialog(): FigNode {
      const [draft, setDraftState] = useState("v1");
      const [open, setOpenState] = useState(true);
      setDraft = setDraftState;
      setOpen = setOpenState;

      const onKeyDown = useStableEvent((event: KeyboardEvent) => {
        if (event.key === "Escape") closedDrafts.push(draft);
      });

      const bindShortcuts = useCallback(
        (_el: HTMLElement, signal: AbortSignal): undefined => {
          document.addEventListener("keydown", onKeyDown, { signal });
        },
        [onKeyDown],
      );

      return open ? <section bind={bindShortcuts}>{draft}</section> : null;
    }

    const docAddSpy = vi.spyOn(document, "addEventListener");
    flushSync(() => docRoot.render(<ShortcutDialog />));
    // Dev strict mount runs bind twice (run, abort, run), leaving 1 active listener.
    expect(docAddSpy).toHaveBeenCalledTimes(2);
    docAddSpy.mockClear();

    flushSync(() => setDraft("v2"));
    flushSync(() => setDraft("v3"));
    expect(docAddSpy).not.toHaveBeenCalled();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(closedDrafts).toEqual(["v3"]);

    // Unmounting just the bound element (while ShortcutDialog stays mounted)
    // aborts bind's signal and removes the document listener.
    flushSync(() => setOpen(false));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(closedDrafts).toEqual(["v3"]);
  });

  it("avoids duplicate listeners when omitting { signal } in an inline bind vs using stable bind + { signal }", () => {
    const leakHost = createHost();
    const leakRoot = createRoot(leakHost);
    roots.push(leakRoot);
    let setLeakTick!: (next: (n: number) => number) => void;
    let leakFires = 0;

    function LeakingInlineBind(): FigNode {
      const [tick, setTick] = useState(0);
      setLeakTick = setTick;
      return (
        <div
          id="leak-target"
          bind={(el) => {
            el.addEventListener("keydown", () => {
              leakFires += 1;
            });
          }}
        >
          {tick}
        </div>
      );
    }

    flushSync(() => leakRoot.render(<LeakingInlineBind />));
    const leakEl = leakHost.querySelector("#leak-target") as HTMLDivElement;
    // Dev strict mount already attached 2 listeners; another commit leaks a 3rd.
    flushSync(() => setLeakTick((n) => n + 1));
    leakEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(leakFires).toBe(3);
  });

  it("supports conditional one-shot focus bind without stealing focus after save", () => {
    const host = createHost();
    const root = createRoot(host);
    roots.push(root);

    function EditableRow(): FigNode {
      const [isEditing, setIsEditing] = useState(false);
      const [savedCount, setSavedCount] = useState(0);
      const focusOnMount = useCallback((el: HTMLInputElement): undefined => {
        el.focus();
      }, []);

      return (
        <div>
          <input id="row-input" bind={isEditing ? focusOnMount : undefined} />
          <button
            id="edit-btn"
            type="button"
            mix={on("click", () => setIsEditing(true))}
          >
            Edit
          </button>
          <button
            id="save-btn"
            type="button"
            mix={on("click", () => {
              setSavedCount((n) => n + 1);
              setIsEditing(false);
            })}
          >
            Save ({savedCount})
          </button>
        </div>
      );
    }

    flushSync(() => root.render(<EditableRow />));
    const input = host.querySelector("#row-input") as HTMLInputElement;
    const editBtn = host.querySelector("#edit-btn") as HTMLButtonElement;
    const saveBtn = host.querySelector("#save-btn") as HTMLButtonElement;

    // Not editing initially: input does not steal focus on mount.
    expect(document.activeElement).not.toBe(input);

    // Entering edit mode attaches focusOnMount and focuses the input.
    flushSync(() => editBtn.click());
    expect(document.activeElement).toBe(input);

    // Clicking Save leaves focus on Save and clears editing without focus theft.
    saveBtn.focus();
    flushSync(() => saveBtn.click());
    expect(saveBtn.textContent).toBe("Save (1)");
    expect(document.activeElement).toBe(saveBtn);
  });

  it("preserves stable callback lifetimes across fresh binding arrays and falsy slots, unlike inline composeBind", () => {
    const host = createHost();
    const root = createRoot(host);
    roots.push(root);
    let setEnabled!: (next: boolean) => void;
    let setTick!: (next: (n: number) => number) => void;
    const arraySignals: { a: AbortSignal[]; b: AbortSignal[] } = {
      a: [],
      b: [],
    };
    let inlineComposeRuns = 0;

    function CombinedBinds(): FigNode {
      const [enabled, setEnabledState] = useState(true);
      const [tick, setTickState] = useState(0);
      setEnabled = setEnabledState;
      setTick = setTickState;

      const bindA = useCallback(
        (_el: HTMLDivElement, signal: AbortSignal): undefined => {
          arraySignals.a.push(signal);
        },
        [],
      );
      const bindB = useCallback(
        (_el: HTMLDivElement, signal: AbortSignal): undefined => {
          arraySignals.b.push(signal);
        },
        [],
      );
      const bindForCompose = useCallback((): undefined => {
        inlineComposeRuns += 1;
      }, []);

      return (
        <>
          <div bind={[enabled && bindA, bindB]}>{tick}</div>
          <div bind={composeBind(bindForCompose)} />
        </>
      );
    }

    flushSync(() => root.render(<CombinedBinds />));
    const liveA = arraySignals.a.at(-1)!;
    const liveB = arraySignals.b.at(-1)!;
    expect(liveA.aborted).toBe(false);
    expect(liveB.aborted).toBe(false);
    expect(inlineComposeRuns).toBe(2);

    // Unrelated re-render: fresh array literal does NOT restart bindA or bindB,
    // whereas inline composeBind allocates a new wrapper and re-runs every commit.
    flushSync(() => setTick((n) => n + 1));
    expect(arraySignals.a.at(-1)).toBe(liveA);
    expect(arraySignals.b.at(-1)).toBe(liveB);
    expect(liveA.aborted).toBe(false);
    expect(liveB.aborted).toBe(false);
    expect(inlineComposeRuns).toBe(3);

    // Toggling the conditional slot aborts bindA without restarting bindB.
    flushSync(() => setEnabled(false));
    expect(liveA.aborted).toBe(true);
    expect(arraySignals.b.at(-1)).toBe(liveB);
    expect(liveB.aborted).toBe(false);
  });

  it("enforces undefined return type (not void) for extracted useCallback binds", () => {
    function TypeCheckHost(): FigNode {
      const typedBind: Bind<HTMLInputElement> = useCallback((el, signal) => {
        void el.value;
        void signal.aborted;
      }, []);

      const annotatedBind = useCallback(
        (el: HTMLInputElement, signal: AbortSignal): undefined => {
          void el.value;
          void signal.aborted;
        },
        [],
      );

      const voidBind = useCallback((el: HTMLInputElement) => {
        el.focus();
      }, []);

      return (
        <>
          <input bind={typedBind} />
          <input bind={annotatedBind} />
          {/* @ts-expect-error useCallback without `: undefined` infers `=> void`, which is not assignable to Bind<T>. */}
          <input bind={voidBind} />
        </>
      );
    }

    expect(typeof TypeCheckHost).toBe("function");
  });
});
