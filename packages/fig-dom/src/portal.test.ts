import { createContext, createElement, readContext } from "@bgub/fig";
import { describe, expect, it } from "vitest";
import { createPortal, createRoot, flushSync, on } from "./index.ts";
import { FakeElement, installFakeDocument } from "./test-utils.ts";

installFakeDocument();

function portalTarget(target: FakeElement): Element {
  return target as unknown as Element;
}

describe("@bgub/fig-dom portals", () => {
  it("renders portal children into a target outside the parent DOM tree", () => {
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          "Shell",
          createPortal(
            createElement("aside", null, "Portal"),
            portalTarget(target),
          ),
        ),
      ),
    );

    expect(container.textContent).toBe("Shell");
    expect(target.textContent).toBe("Portal");
    expect(target.childNodes).toHaveLength(1);
  });

  it("updates portal children in place", () => {
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createPortal(
          createElement("span", null, "Before"),
          portalTarget(target),
        ),
      ),
    );

    const child = target.childNodes[0];

    flushSync(() =>
      root.render(
        createPortal(
          createElement("span", null, "After"),
          portalTarget(target),
        ),
      ),
    );

    expect(target.childNodes[0]).toBe(child);
    expect(target.textContent).toBe("After");
  });

  it("remounts portal children when the target changes", () => {
    const container = new FakeElement("root");
    const firstTarget = new FakeElement("first-portal-root");
    const secondTarget = new FakeElement("second-portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createPortal(
          createElement("span", null, "Portal"),
          portalTarget(firstTarget),
        ),
      ),
    );

    flushSync(() =>
      root.render(
        createPortal(
          createElement("span", null, "Portal"),
          portalTarget(secondTarget),
        ),
      ),
    );

    expect(firstTarget.textContent).toBe("");
    expect(secondTarget.textContent).toBe("Portal");
  });

  it("keeps context flowing through the logical tree", () => {
    const Theme = createContext("light");
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    function Label() {
      return createElement("span", null, readContext(Theme));
    }

    flushSync(() =>
      root.render(
        createElement(
          Theme,
          { value: "dark" },
          createPortal(createElement(Label, null), portalTarget(target)),
        ),
      ),
    );

    expect(target.textContent).toBe("dark");
  });

  it("bubbles delegated events through the logical tree", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          { mix: [on("click", () => calls.push("parent"))] },
          createPortal(
            createElement("button", {
              mix: [on("click", () => calls.push("button"))],
            }),
            portalTarget(target),
          ),
        ),
      ),
    );

    const button = target.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["button", "parent"]);
  });

  it("bubbles portal events to ancestors without portal-inner handlers", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          { mix: [on("click", () => calls.push("parent"))] },
          createPortal(
            createElement("button", null, "Plain"),
            portalTarget(target),
          ),
        ),
      ),
    );

    // No portal-inner click handler exists, so only the root's mirrored
    // listener can route the event through the logical tree.
    const button = target.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["parent"]);
  });

  it("runs ancestor capture handlers for portal events with different keys", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          {
            mix: [
              on("click", () => calls.push("parent-capture"), {
                capture: true,
              }),
            ],
          },
          createPortal(
            createElement("button", {
              mix: [on("click", () => calls.push("button"))],
            }),
            portalTarget(target),
          ),
        ),
      ),
    );

    const button = target.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["parent-capture", "button"]);
  });

  it("bubbles nested portal events through every logical ancestor", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const outerTarget = new FakeElement("outer-root");
    const innerTarget = new FakeElement("inner-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          { mix: [on("click", () => calls.push("main"))] },
          createPortal(
            createElement(
              "section",
              { mix: [on("click", () => calls.push("section"))] },
              createPortal(
                createElement("button", {
                  mix: [on("click", () => calls.push("button"))],
                }),
                portalTarget(innerTarget),
              ),
            ),
            portalTarget(outerTarget),
          ),
        ),
      ),
    );

    const button = innerTarget.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["button", "section", "main"]);
  });

  it("routes each child through its own logical parents on a shared portal target", () => {
    const calls: string[] = [];
    const target = new FakeElement("body");
    const container = new FakeElement("root");
    target.appendChild(container);
    const root = createRoot(portalTarget(container));
    const handlers = (name: string) => ({
      mix: [
        on("click", () => calls.push(name + ":capture"), { capture: true }),
        on("click", () => calls.push(name)),
      ],
    });
    const render = (nested: boolean) =>
      flushSync(() =>
        root.render(
          createElement(
            "main",
            handlers("main"),
            createPortal(
              createElement(
                "section",
                handlers("section"),
                nested &&
                  createPortal(
                    createElement("button", handlers("button")),
                    portalTarget(target),
                  ),
              ),
              portalTarget(target),
            ),
          ),
        ),
      );

    render(true);
    const section = target.childNodes[1] as FakeElement;
    const button = target.childNodes[2] as FakeElement;
    button.dispatch("click");
    expect(calls).toEqual([
      "main:capture",
      "section:capture",
      "button:capture",
      "button",
      "section",
      "main",
    ]);

    for (const nested of [true, false]) {
      calls.length = 0;
      render(nested);
      section.dispatch("click");
      expect(calls).toEqual([
        "main:capture",
        "section:capture",
        "section",
        "main",
      ]);
    }
    flushSync(() => root.unmount());
    expect(target.listenerSets.click).toBeUndefined();
  });

  it("skips adjacent portal boundaries and isolates roots sharing the target", () => {
    const calls: string[] = [];
    const target = new FakeElement("body");
    const shared = portalTarget(target);
    const mount = (name: string) => {
      const root = createRoot(portalTarget(new FakeElement("root")));
      flushSync(() =>
        root.render(
          createElement(
            "main",
            { mix: on("click", () => calls.push(name)) },
            createPortal(
              createPortal(createElement("button", null), shared),
              shared,
            ),
          ),
        ),
      );
      return root;
    };
    const first = mount("first");
    const second = mount("second");
    const [one, two] = target.childNodes as FakeElement[];
    one.dispatch("click");
    two.dispatch("click");
    expect(calls).toEqual(["first", "second"]);
    flushSync(() => first.unmount());
    two.dispatch("click");
    expect(calls).toEqual(["first", "second", "second"]);
    flushSync(() => second.unmount());
    expect(target.listenerSets.click).toBeUndefined();
  });

  it("bubbles nested portal events when only an outer-portal ancestor listens", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const outerTarget = new FakeElement("outer-root");
    const innerTarget = new FakeElement("inner-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          null,
          createPortal(
            createElement(
              "section",
              { mix: [on("click", () => calls.push("section"))] },
              createPortal(
                createElement("button", null, "Plain"),
                portalTarget(innerTarget),
              ),
            ),
            portalTarget(outerTarget),
          ),
        ),
      ),
    );

    // The click key lives only on the outer portal target (section's
    // listener target); the inner target needs its mirror to dispatch.
    const button = innerTarget.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["section"]);
  });

  it("does not dispatch portal events twice when the target is inside the root", () => {
    const calls: string[] = [];
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    container.appendChild(target);
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          { mix: [on("click", () => calls.push("parent"))] },
          createPortal(
            createElement("button", {
              mix: [on("click", () => calls.push("button"))],
            }),
            portalTarget(target),
          ),
        ),
      ),
    );

    const button = target.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["button", "parent"]);
  });

  it("does not dispatch root events twice when the portal target contains the root", () => {
    const calls: string[] = [];
    const target = new FakeElement("portal-root");
    const container = new FakeElement("root");
    target.appendChild(container);
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createElement(
          "main",
          { mix: [on("click", () => calls.push("parent"))] },
          createElement("button", {
            mix: [on("click", () => calls.push("button"))],
          }),
          createPortal(
            createElement("aside", null, "Portal"),
            portalTarget(target),
          ),
        ),
      ),
    );

    const main = container.childNodes[0] as FakeElement;
    const button = main.childNodes[0] as FakeElement;
    button.dispatch("click");

    expect(calls).toEqual(["button", "parent"]);
  });

  it("does not dispatch nested-root events twice when an outer portal targets an ancestor of the outer root", () => {
    const calls: string[] = [];
    const target = new FakeElement("portal-root");
    const outerContainer = new FakeElement("outer-root");
    target.appendChild(outerContainer);
    const outerRoot = createRoot(outerContainer as unknown as Element);
    let innerRoot: ReturnType<typeof createRoot> | null = null;

    try {
      flushSync(() =>
        outerRoot.render(
          createElement(
            "main",
            {
              mix: [
                on("click", () => calls.push("outer:capture"), {
                  capture: true,
                }),
                on("click", () => calls.push("outer:bubble")),
              ],
            },
            createElement("div", null),
            createPortal(
              createElement("aside", null, "Portal"),
              portalTarget(target),
            ),
          ),
        ),
      );

      const main = outerContainer.childNodes[0] as FakeElement;
      const innerContainer = main.childNodes[0] as FakeElement;
      const createdInnerRoot = createRoot(innerContainer as unknown as Element);
      innerRoot = createdInnerRoot;

      flushSync(() =>
        createdInnerRoot.render(
          createElement("button", {
            mix: [on("click", () => calls.push("inner"))],
          }),
        ),
      );

      const button = innerContainer.childNodes[0] as FakeElement;
      button.dispatch("click");

      expect(calls).toEqual(["outer:capture", "inner", "outer:bubble"]);
    } finally {
      flushSync(() => innerRoot?.unmount());
      flushSync(() => outerRoot.unmount());
    }
  });

  it("does not dispatch nested-root events twice when the nested root lives inside a portal within the outer root", () => {
    const calls: string[] = [];
    const outerContainer = new FakeElement("outer-root");
    const target = new FakeElement("portal-root");
    outerContainer.appendChild(target);
    const outerRoot = createRoot(outerContainer as unknown as Element);
    let innerRoot: ReturnType<typeof createRoot> | null = null;

    try {
      flushSync(() =>
        outerRoot.render(
          createElement(
            "main",
            { mix: [on("click", () => calls.push("outer"))] },
            createPortal(
              createElement(
                "section",
                { mix: [on("click", () => calls.push("portal"))] },
                createElement("div", null),
              ),
              portalTarget(target),
            ),
          ),
        ),
      );

      const section = target.childNodes[0] as FakeElement;
      const innerContainer = section.childNodes[0] as FakeElement;
      const createdInnerRoot = createRoot(innerContainer as unknown as Element);
      innerRoot = createdInnerRoot;

      flushSync(() =>
        createdInnerRoot.render(
          createElement("button", {
            mix: [on("click", () => calls.push("inner"))],
          }),
        ),
      );

      const button = innerContainer.childNodes[0] as FakeElement;
      button.dispatch("click");

      expect(calls).toEqual(["inner", "portal", "outer"]);
    } finally {
      flushSync(() => innerRoot?.unmount());
      flushSync(() => outerRoot.unmount());
    }
  });

  it("removes portal content on unmount", () => {
    const container = new FakeElement("root");
    const target = new FakeElement("portal-root");
    const root = createRoot(container as unknown as Element);

    flushSync(() =>
      root.render(
        createPortal(
          createElement("span", null, "Portal"),
          portalTarget(target),
        ),
      ),
    );
    flushSync(() => root.unmount());

    expect(container.textContent).toBe("");
    expect(target.textContent).toBe("");
  });
});
