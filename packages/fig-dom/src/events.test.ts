import { createElement, type FigNode } from "@bgub/fig";
import { describe, expect, it, vi } from "vitest";
// White-box import of the reconciler's lane module (aliased to source, so it
// shares state with the reconciler under test): lanes are the precise
// observable for handler priority — any public projection would collapse
// tiers and hide a regression that ran handlers at transition/idle lanes.
import {
  DefaultLane,
  InputContinuousLane,
  requestUpdateLane,
  SyncLane,
} from "../../fig-reconciler/src/lanes.ts";
import { clientOnlyHostBehavior } from "@bgub/fig/internal";
import { eventDescriptorsFromProps } from "./event-descriptor.ts";
import { createRoot, flushSync, on } from "./index.ts";
import { FakeElement, installFakeDocument } from "./test-utils.ts";

installFakeDocument();

function render(node: FigNode, container: Element): void {
  const root = createRoot(container);
  root.render(node);
}

describe("@bgub/fig-dom events", () => {
  it("accepts a single event mixin", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement("button", {
          mix: on("click", () => calls.push("click")),
        }),
        container as unknown as Element,
      ),
    );

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["click"]);
  });

  it("runs DOM event handlers with event priority", () => {
    const lanes: number[] = [];
    const container = new FakeElement("root");
    const record = () => {
      lanes.push(requestUpdateLane());
    };

    flushSync(() =>
      render(
        createElement("button", {
          mix: [
            on("click", record),
            on("mousemove", record),
            on("load", record),
          ],
        }),
        container as unknown as Element,
      ),
    );

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");
    button.dispatch("mousemove");
    button.dispatch("load");

    expect(lanes).toEqual([SyncLane, InputContinuousLane, DefaultLane]);
  });

  it("runs press interactions at discrete priority", () => {
    const lanes: number[] = [];
    const container = new FakeElement("root");
    const record = () => lanes.push(requestUpdateLane());

    flushSync(() =>
      render(
        createElement("button", {
          mix: [on("mousedown", record), on("contextmenu", record)],
        }),
        container as unknown as Element,
      ),
    );

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("mousedown");
    button.dispatch("contextmenu");

    expect(lanes).toEqual([SyncLane, SyncLane]);
  });

  it.each([
    "beforetoggle",
    "toggle",
    "cancel",
    "close",
    "reset",
    "pointercancel",
    "touchcancel",
  ] as const)("runs native %s state changes at discrete priority", (type) => {
    const lanes: number[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() =>
      root.render(
        createElement("div", {
          mix: on(type, () => lanes.push(requestUpdateLane())),
        }),
      ),
    );
    (container.childNodes[0] as FakeElement).dispatch(type);
    expect(lanes).toEqual([SyncLane]);
    flushSync(() => root.unmount());
  });

  it("ignores falsy event entries without shifting listener slots", () => {
    const aborts: string[] = [];
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const app = (enabled: boolean, label: string) =>
      createElement("button", {
        mix: [
          false,
          enabled &&
            on("pointermove", () => calls.push(`conditional:${label}`)),
          null,
          on("click", (_event, signal) => {
            calls.push(`stable:${label}`);
            signal.addEventListener("abort", () => aborts.push(label));
          }),
          undefined,
        ],
      });

    flushSync(() => root.render(app(false, "one")));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");
    expect(calls).toEqual(["stable:one"]);

    flushSync(() => root.render(app(false, "two")));
    expect(aborts).toEqual([]);
    button.dispatch("click");
    expect(calls).toEqual(["stable:one", "stable:two"]);

    const abortCount = aborts.length;
    flushSync(() => root.render(app(true, "three")));
    expect(aborts).toHaveLength(abortCount);
    button.dispatch("pointermove");
    button.dispatch("click");
    expect(calls).toEqual([
      "stable:one",
      "stable:two",
      "conditional:three",
      "stable:three",
    ]);
  });

  it("dispatches handlers subscribed at event time despite re-entrant commits", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const second = () => calls.push("second");

    function App({ both }: { both: boolean }) {
      return createElement("button", {
        mix: both
          ? [
              on("click", () => {
                calls.push("first");
                flushSync(() =>
                  root.render(createElement(App, { both: false })),
                );
              }),
              on("click", second),
            ]
          : [on("click", second)],
      });
    }

    flushSync(() => root.render(createElement(App, { both: true })));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");

    // "second" was subscribed when the event fired (and still is after the
    // re-entrant commit); the mid-dispatch slot mutation must not skip it.
    expect(calls).toEqual(["first", "second"]);
  });

  it("delegates events from the root with element currentTarget", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement(
          "main",
          {
            mix: [
              on("click", (event) => {
                calls.push(
                  `main:${(event.currentTarget as unknown as FakeElement).tagName}`,
                );
              }),
            ],
          },
          createElement("button", {
            mix: [
              on("click", (event) => {
                calls.push(
                  `button:${(event.currentTarget as unknown as FakeElement).tagName}`,
                );
              }),
            ],
          }),
        ),
        container as unknown as Element,
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const button = main.childNodes[0] as FakeElement;

    expect(container.listenerSets.click).toHaveLength(1);
    expect(button.listenerSets.click).toBeUndefined();

    button.dispatch("click");

    expect(calls).toEqual(["button:button", "main:main"]);
  });

  it("lets events from a nested root bubble to outer root handlers", () => {
    const calls: string[] = [];
    const outerContainer = new FakeElement("outer-root");
    const outerRoot = createRoot(outerContainer as unknown as Element);

    flushSync(() =>
      outerRoot.render(
        createElement(
          "section",
          { mix: [on("click", () => calls.push("outer"))] },
          createElement("div", null),
        ),
      ),
    );

    const section = outerContainer.childNodes[0] as FakeElement;
    const innerContainer = section.childNodes[0] as FakeElement;
    const innerRoot = createRoot(innerContainer as unknown as Element);

    flushSync(() =>
      innerRoot.render(
        createElement("button", {
          mix: [on("click", () => calls.push("inner"))],
        }),
      ),
    );

    const button = innerContainer.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["inner", "outer"]);
  });

  it("attaches non-bubbling events directly to their element", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement(
          "main",
          { mix: [on("load", () => calls.push("main"))] },
          createElement("img", {
            mix: [
              on("load", () => calls.push("img:load")),
              on("pointerenter", () => calls.push("img:pointerenter")),
            ],
          }),
          createElement("video", {
            mix: [on("play", () => calls.push("video:play"))],
          }),
        ),
        container as unknown as Element,
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const img = main.childNodes[0] as FakeElement;
    const video = main.childNodes[1] as FakeElement;

    // Direct listeners live on the element, not the delegation root.
    expect(img.listenerSets.load).toHaveLength(1);
    expect(container.listenerSets.load).toBeUndefined();

    img.dispatch("load");
    img.dispatch("pointerenter");
    video.dispatch("play");

    // Non-bubbling events fire on their target only: the ancestor's load
    // handler must not observe the img's load.
    expect(calls).toEqual(["img:load", "img:pointerenter", "video:play"]);
  });

  it("handles delegated custom event types containing colons", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const app = (listen: boolean) =>
      createElement("button", {
        mix: listen ? [on("htmx:afterSwap", () => calls.push("swap"))] : [],
      });

    flushSync(() => root.render(app(true)));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("htmx:afterSwap");
    expect(calls).toEqual(["swap"]);
    expect(container.listenerSets["htmx:afterSwap"]).toHaveLength(1);

    // Removing the handler must detach the full colon-containing type, not a
    // prefix parsed out of the listener key.
    flushSync(() => root.render(app(false)));

    expect(container.listenerSets["htmx:afterSwap"]).toBeUndefined();
    expect(container.listenerSets.htmx).toBeUndefined();
  });

  it("updates event descriptors without duplicating handlers", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function Button({ label }: { label: string }) {
      return createElement("button", {
        mix: [
          on("click", () => calls.push(`first:${label}`)),
          on("click", () => calls.push(`second:${label}`)),
        ],
      });
    }

    flushSync(() => root.render(createElement(Button, { label: "one" })));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");

    flushSync(() => root.render(createElement(Button, { label: "two" })));

    expect(container.listenerSets.click).toHaveLength(1);
    expect(button.listenerSets.click).toBeUndefined();
    button.dispatch("click");

    expect(calls).toEqual([
      "first:one",
      "second:one",
      "first:two",
      "second:two",
    ]);
  });

  it("reconciles event mixins when their array is mutated in place", () => {
    const signals: AbortSignal[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const mix = [
      on("load", (_event, signal) => {
        signals.push(signal);
      }),
    ];

    flushSync(() =>
      root.render(createElement("input", { mix, value: "controlled" })),
    );

    const input = container.childNodes[0] as FakeElement;
    input.dispatch("load");
    expect(signals[0].aborted).toBe(false);

    mix.length = 0;
    flushSync(() =>
      root.render(createElement("input", { mix, value: "controlled" })),
    );

    expect(signals[0].aborted).toBe(true);
    expect(input.listenerSets.load).toBeUndefined();
  });

  it("does not duplicate listeners when resolved host props are spread", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const source = createElement("button", {
      mix: on("click", () => calls.push("click")),
    });
    const clone = createElement("button", { ...source.props });

    expect(eventDescriptorsFromProps(source.props)).toHaveLength(1);
    expect(eventDescriptorsFromProps(clone.props)).toHaveLength(1);
    expect(clientOnlyHostBehavior(source.props)).toBe("on()");
    expect(clientOnlyHostBehavior(clone.props)).toBe("on()");

    flushSync(() => render(clone, container as unknown as Element));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["click"]);
  });

  it("explains invalid mix entries with element context", () => {
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const props: Record<string, unknown> = {
      mix: [() => undefined],
    };

    expect(() =>
      flushSync(() => root.render(createElement("button", props))),
    ).toThrow(
      "The mix prop on <button> must contain descriptors created by createMixin().",
    );
  });

  it("explains invalid singular mix values with element context", () => {
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const props: Record<string, unknown> = {
      mix: () => undefined,
    };

    expect(() =>
      flushSync(() => root.render(createElement("section", props))),
    ).toThrow(
      "The mix prop on <section> must contain descriptors created by createMixin().",
    );
  });

  it("dispatches capture and bubble events in order", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement(
          "main",
          {
            mix: [
              on("click", () => calls.push("parent:capture"), {
                capture: true,
              }),
              on("click", () => calls.push("parent:bubble")),
            ],
          },
          createElement("button", {
            mix: [
              on("click", () => calls.push("child:capture"), {
                capture: true,
              }),
              on("click", () => calls.push("child:bubble")),
            ],
          }),
        ),
        container as unknown as Element,
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const button = main.childNodes[0] as FakeElement;

    expect(container.listenerSets.click).toHaveLength(2);
    button.dispatch("click");

    expect(calls).toEqual([
      "parent:capture",
      "child:capture",
      "child:bubble",
      "parent:bubble",
    ]);
  });

  it("stops delegated propagation", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement(
          "main",
          {
            mix: [on("click", () => calls.push("parent"))],
          },
          createElement("button", {
            mix: [
              on("click", (event) => {
                calls.push("child");
                event.stopPropagation();
              }),
            ],
          }),
        ),
        container as unknown as Element,
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const button = main.childNodes[0] as FakeElement;

    button.dispatch("click");

    expect(calls).toEqual(["child"]);
  });

  it("continues same-target delegated handlers after stopPropagation", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");

    flushSync(() =>
      render(
        createElement(
          "main",
          {
            mix: [on("click", () => calls.push("parent"))],
          },
          createElement("button", {
            mix: [
              on("click", (event) => {
                calls.push("child:first");
                event.stopPropagation();
              }),
              on("click", () => calls.push("child:second")),
            ],
          }),
        ),
        container as unknown as Element,
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const button = main.childNodes[0] as FakeElement;

    button.dispatch("click");

    expect(calls).toEqual(["child:first", "child:second"]);
  });

  it.each([false, true])(
    "reports handler errors and continues delegated dispatch (capture=%s)",
    (capture) => {
      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      const error = new Error("Handler failed");
      const report = vi.fn();
      const calls: string[] = [];
      vi.stubGlobal("reportError", report);
      try {
        flushSync(() =>
          root.render(
            createElement(
              "main",
              {
                mix: on("click", () => {
                  calls.push("parent");
                }),
              },
              createElement("button", {
                mix: [
                  on(
                    "click",
                    () => {
                      throw error;
                    },
                    { capture },
                  ),
                  on(
                    "click",
                    () => {
                      calls.push("child");
                    },
                    { capture },
                  ),
                ],
              }),
            ),
          ),
        );
        const main = container.childNodes[0] as FakeElement;
        const button = main.childNodes[0] as FakeElement;
        expect(() => button.dispatch("click")).not.toThrow();
        expect(report).toHaveBeenCalledExactlyOnceWith(error);
        expect(calls).toEqual(["child", "parent"]);
        expect(container.childNodes).toEqual([main]);
      } finally {
        flushSync(() => root.unmount());
        vi.unstubAllGlobals();
      }
    },
  );

  it("reports ancestor capture errors and continues into descendant capture and bubble", () => {
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const error = new Error("Capture failed");
    const report = vi.fn();
    const calls: string[] = [];
    vi.stubGlobal("reportError", report);
    try {
      flushSync(() =>
        root.render(
          createElement(
            "main",
            {
              mix: [
                on(
                  "click",
                  () => {
                    throw error;
                  },
                  { capture: true },
                ),
                on(
                  "click",
                  () => {
                    calls.push("parent:capture");
                  },
                  { capture: true },
                ),
                on("click", () => {
                  calls.push("parent:bubble");
                }),
              ],
            },
            createElement("button", {
              mix: [
                on(
                  "click",
                  () => {
                    calls.push("child:capture");
                  },
                  { capture: true },
                ),
                on("click", () => {
                  calls.push("child:bubble");
                }),
              ],
            }),
          ),
        ),
      );
      const main = container.childNodes[0] as FakeElement;
      const button = main.childNodes[0] as FakeElement;
      expect(() => button.dispatch("click")).not.toThrow();
      expect(report).toHaveBeenCalledExactlyOnceWith(error);
      expect(calls).toEqual([
        "parent:capture",
        "child:capture",
        "child:bubble",
        "parent:bubble",
      ]);
    } finally {
      flushSync(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("delegates the native bubbling focusin/focusout with Fig bubble semantics", () => {
    for (const type of ["focusin", "focusout"]) {
      const calls: string[] = [];
      const container = new FakeElement("root");

      flushSync(() =>
        render(
          createElement(
            "main",
            {
              mix: [
                on(type, () => calls.push("parent:capture"), {
                  capture: true,
                }),
                on(type, () => calls.push("parent:bubble")),
              ],
            },
            createElement("button", {
              mix: [on(type, () => calls.push("child:bubble"))],
            }),
          ),
          container as unknown as Element,
        ),
      );

      const main = container.childNodes[0] as FakeElement;
      const button = main.childNodes[0] as FakeElement;

      expect(container.listenerSets[type]).toHaveLength(2);
      expect(button.listenerSets[type]).toBeUndefined();

      button.dispatch(type);

      expect(calls).toEqual([
        "parent:capture",
        "child:bubble",
        "parent:bubble",
      ]);
    }
  });

  it("uses direct listeners for non-bubbling events, focus/blur included", () => {
    // No React-style bubbling emulation: focus and blur keep their native
    // non-bubbling semantics, so only the target's own listener fires.
    // Ancestor-level focus tracking uses focusin/focusout (test above).
    for (const type of [
      "scroll",
      "mouseenter",
      "mouseleave",
      "focus",
      "blur",
      // A popover reports through toggle and beforetoggle, neither of which
      // bubbles, so a delegated root listener would never see them.
      "toggle",
      "beforetoggle",
    ]) {
      const calls: string[] = [];
      const container = new FakeElement("root");

      flushSync(() =>
        render(
          createElement(
            "main",
            {
              mix: [on(type, () => calls.push("parent"))],
            },
            createElement("button", {
              mix: [on(type, () => calls.push("child"))],
            }),
          ),
          container as unknown as Element,
        ),
      );

      const main = container.childNodes[0] as FakeElement;
      const button = main.childNodes[0] as FakeElement;

      expect(container.listenerSets[type]).toBeUndefined();
      expect(main.listenerSets[type]).toHaveLength(1);
      expect(button.listenerSets[type]).toHaveLength(1);

      button.dispatch(type);

      expect(calls).toEqual(["child"]);
    }
  });

  it("keeps delegated root listeners while sibling handlers remain", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function App({ showFirst }: { showFirst: boolean }) {
      return createElement(
        "main",
        null,
        showFirst
          ? createElement("button", {
              key: "first",
              mix: [on("click", () => calls.push("first"))],
            })
          : null,
        createElement("button", {
          key: "second",
          mix: [on("click", () => calls.push("second"))],
        }),
      );
    }

    flushSync(() => root.render(createElement(App, { showFirst: true })));

    const main = container.childNodes[0] as FakeElement;
    const second = main.childNodes[1] as FakeElement;

    expect(container.listenerSets.click).toHaveLength(1);

    flushSync(() => root.render(createElement(App, { showFirst: false })));

    expect(container.listenerSets.click).toHaveLength(1);
    second.dispatch("click");

    expect(calls).toEqual(["second"]);
  });

  it("aborts event signals on re-entry and listener removal", () => {
    const signals: AbortSignal[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);

    function Button({ label }: { label: string }) {
      return createElement("button", {
        mix: [
          on("click", (_event, signal) => {
            signals.push(signal);
            calls.push(label);
          }),
        ],
      });
    }

    const calls: string[] = [];

    flushSync(() => root.render(createElement(Button, { label: "one" })));

    const button = container.childNodes[0] as FakeElement;
    button.dispatch("click");
    expect(signals[0].aborted).toBe(false);

    flushSync(() => root.render(createElement(Button, { label: "two" })));

    expect(signals[0].aborted).toBe(false);
    button.dispatch("click");

    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    expect(calls).toEqual(["one", "two"]);

    flushSync(() => root.render(createElement("button", null)));

    expect(signals[1].aborted).toBe(true);
    expect(container.listeners.click).toBeUndefined();
  });

  it("keeps the options that an event was declared with", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    const options = { capture: false };
    const input = () =>
      createElement("input", {
        mix: [
          on("focus", () => calls.push("focus"), options),
          on("click", () => calls.push("click"), options),
        ],
      });

    flushSync(() => root.render(input()));
    const element = container.childNodes[0] as FakeElement;
    options.capture = true;
    flushSync(() => root.render(input()));
    element.dispatch("click");
    expect(calls).toEqual(["click"]);

    options.capture = false;
    flushSync(() => root.unmount());
    element.dispatch("focus");
    expect(calls).toEqual(["click"]);
  });

  it("removes a listener before it adds the one that replaces it", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    let button!: FakeElement;
    const onFocus = (_event: Event, signal: AbortSignal) => {
      signal.addEventListener("abort", () => {
        calls.push("abort");
        button.dispatch("blur");
      });
    };

    flushSync(() =>
      root.render(createElement("button", { mix: on("focus", onFocus) })),
    );
    button = container.childNodes[0] as FakeElement;
    button.dispatch("focus");
    flushSync(() =>
      root.render(
        createElement("button", { mix: on("blur", () => calls.push("blur")) }),
      ),
    );
    expect(calls).toEqual(["abort"]);
    button.dispatch("blur");
    expect(calls).toEqual(["abort", "blur"]);
  });

  it.each(["takes out", "wraps"])(
    "attaches events and binds when a custom element %s its children",
    (action) => {
      const calls: string[] = [];
      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      const children = ["a", "b"].map((key) =>
        createElement(
          "p",
          { key },
          createElement("button", {
            mix: on("click", () => calls.push(key)),
            bind: () => {
              calls.push(`bind ${key}`);
            },
          }),
        ),
      );
      const render = (nodes: FigNode) =>
        flushSync(() => root.render(createElement("x-tabs", null, nodes)));

      const insert = container.insertBefore.bind(container);
      container.insertBefore = (node, before) => {
        const result = insert(node, before);
        const tabs = node as unknown as FakeElement;
        const child = tabs.childNodes[0] as FakeElement;
        tabs.removeChild(child);
        if (action === "wraps") {
          const wrapper = new FakeElement("section");
          wrapper.appendChild(child);
          tabs.appendChild(wrapper);
        }
        return result;
      };
      render(children);
      const tabs = container.childNodes[0] as FakeElement;
      if (action === "takes out") {
        expect(calls).not.toContain("bind a");
        // The move puts it back.
        render([children[1], children[0]]);
      }

      expect(calls).toContain("bind a");
      expect(calls).toContain("bind b");
      calls.length = 0;
      const last = tabs.childNodes[1] as FakeElement;
      const p = (action === "wraps" ? last.childNodes[0] : last) as FakeElement;
      (p.childNodes[0] as FakeElement).dispatch("click");
      expect(calls).toEqual(["a"]);
    },
  );

  it("attaches in a new custom element that briefly had another parent", () => {
    const calls: string[] = [];
    const live = new Set<string>();
    const { setAttribute } = FakeElement.prototype;
    const spy = vi
      .spyOn(FakeElement.prototype, "setAttribute")
      .mockImplementation(function (this: FakeElement, name, value) {
        setAttribute.call(this, name, value);
        if (name === "data-move") new FakeElement("div").appendChild(this);
      });
    const props = (id: string) => ({
      mix: on("click", () => calls.push(id)),
      bind: (_element: Element, signal: AbortSignal) => {
        live.add(id);
        signal.addEventListener("abort", () => live.delete(id));
      },
    });
    const container = new FakeElement("root");
    const root = createRoot(container as unknown as Element);
    flushSync(() =>
      root.render(
        createElement(
          "div",
          null,
          createElement(
            "x-move",
            { "data-move": "", ...props("outer") },
            createElement("button", props("inner")),
          ),
        ),
      ),
    );
    spy.mockRestore();

    expect([...live].sort()).toEqual(["inner", "outer"]);
    const move = (container.childNodes[0] as FakeElement).childNodes[0];
    ((move as FakeElement).childNodes[0] as FakeElement).dispatch("click");
    expect(calls).toEqual(["inner", "outer"]);
    flushSync(() => root.unmount());
    expect(live.size).toBe(0);
  });

  // A custom element may move its children around, before or after Fig updates
  // them. Fig moves them back with the next reorder.
  describe("in a child that a custom element took out", () => {
    const setup = (onConnect: (tabs: FakeElement) => void) => {
      const calls: string[] = [];
      const signals: AbortSignal[] = [];
      const container = new FakeElement("root");
      const root = createRoot(container as unknown as Element);
      const insert = container.insertBefore.bind(container);
      container.insertBefore = (node, before) => {
        const result = insert(node, before);
        onConnect(node as unknown as FakeElement);
        return result;
      };
      const button = (type: string) =>
        createElement("button", {
          mix: on(type, () => calls.push(type)),
          bind: (_element: Element, signal: AbortSignal) => {
            signals.push(signal);
          },
        });
      const render = (first: boolean, child: FigNode) => {
        const a = createElement("p", { key: "a" }, child);
        const b = createElement("p", { key: "b" });
        flushSync(() =>
          root.render(createElement("x-tabs", null, first ? [a, b] : [b, a])),
        );
        return container.childNodes[0] as FakeElement;
      };
      const send = (tabs: FakeElement, type: string) => {
        calls.length = 0;
        const p = tabs.childNodes[1] as FakeElement;
        (p.childNodes[0] as FakeElement).dispatch(type);
        return calls;
      };
      return { button, render, root, send, signals };
    };
    const takeOut = (tabs: FakeElement) => {
      const child = tabs.childNodes[0] as FakeElement;
      tabs.removeChild(child);
      return child;
    };

    it("waits until a child in another element is back", () => {
      const stash = new FakeElement("div");
      const { button, render, root, send, signals } = setup((tabs) =>
        stash.appendChild(takeOut(tabs)),
      );
      render(true, button("click"));
      expect(signals).toEqual([]);

      const tabs = render(false, button("click"));
      expect(send(tabs, "click")).toEqual(["click"]);
      flushSync(() => root.unmount());
      expect(signals.every((signal) => signal.aborted)).toBe(true);
    });

    it("attaches what the child got in the meantime", () => {
      const { button, render, send } = setup(takeOut);
      render(true, null);
      render(true, button("click"));
      expect(send(render(false, button("click")), "click")).toEqual(["click"]);
    });

    it("attaches events that change as it moves back", () => {
      const { button, render, send } = setup(() => {});
      takeOut(render(true, button("click")));
      const tabs = render(false, button("keydown"));
      expect(send(tabs, "keydown")).toEqual(["keydown"]);
      expect(send(tabs, "click")).toEqual([]);
    });

    it("attaches the first events that it gets as it moves back", () => {
      const { button, render, send } = setup(takeOut);
      render(true, createElement("button", null));
      expect(send(render(false, button("click")), "click")).toEqual(["click"]);
    });
  });
});
