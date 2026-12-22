// @vitest-environment happy-dom
import {
  type FigNode,
  readPromise,
  Suspense,
  transition,
  useState,
} from "@bgub/fig";
import {
  createPortal,
  createRoot,
  type FigRoot,
  flushSync,
} from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import {
  Popover,
  type PopoverOpenChangeHandler,
  type PopoverParts,
  usePopover,
} from "./popover.tsx";

const roots: FigRoot[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) await act(() => root.unmount());
  }
  document.body.replaceChildren();
});

describe("Popover", () => {
  it("does not show a suspended open request during an unrelated urgent commit", async () => {
    const pending = new Promise<void>(() => {});
    let open = () => {};
    let urgent = () => {};
    function Example(): FigNode {
      const [count, setCount] = useState(0);
      const popover = usePopover();
      open = () => transition(() => popover.setOpen(true));
      urgent = () => flushSync(() => setCount((value) => value + 1));
      if (popover.open) readPromise(pending);
      return (
        <>
          <button data-trigger="" mix={popover.trigger()}>
            {count}
          </button>
          <div data-popover="" mix={popover.popover()} />
        </>
      );
    }
    const container = await render(
      <Suspense fallback="Loading">
        <Example />
      </Suspense>,
    );
    await act(open);
    await act(urgent);
    expect(requiredElement(container, "[data-trigger]").textContent).toBe("1");
    expect(
      requiredElement(container, "[data-trigger]").getAttribute(
        "aria-expanded",
      ),
    ).toBe("false");
    expect(requiredElement(container, "[data-popover]").hidden).toBe(true);
  });

  it("does not publish controlled open state from a suspended render", async () => {
    const pending = new Promise<void>(() => {});
    const changes: boolean[] = [];
    let update = () => {};
    function Suspending({ open }: { open: boolean }): FigNode {
      const popover = usePopover({
        open,
        onOpenChange: (next) => changes.push(next),
      });
      if (open) readPromise(pending);
      return (
        <>
          <button data-trigger="" mix={popover.trigger()}>
            Open
          </button>
          <div mix={popover.popover()} />
        </>
      );
    }
    function App(): FigNode {
      const [open, setOpen] = useState(false);
      update = () => transition(() => setOpen(true));
      return (
        <Suspense fallback="Loading">
          <Suspending open={open} />
        </Suspense>
      );
    }
    const container = await render(<App />);
    await act(update);
    const trigger = requiredElement(container, "[data-trigger]");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await click(trigger);
    expect(changes).toEqual([true]);
  });

  it.each([false, true])(
    "restores internal state when control is released (defaultOpen: %s)",
    async (defaultOpen) => {
      function SwitchControl({ controlled }: { controlled: boolean }): FigNode {
        const popover = usePopover({
          defaultOpen,
          open: controlled ? !defaultOpen : undefined,
        });
        return (
          <>
            <button data-trigger="" mix={popover.trigger()}>
              Open
            </button>
            <div data-popover="" mix={popover.popover()} />
          </>
        );
      }
      const container = await render(<SwitchControl controlled />);
      const popup = requiredElement(container, "[data-popover]");
      expect(popup.hidden).toBe(defaultOpen);
      await act(() =>
        roots.at(-1)?.render(<SwitchControl controlled={false} />),
      );
      expect(popup.hidden).toBe(!defaultOpen);
      await click(requiredElement(container, "[data-trigger]"));
      expect(popup.hidden).toBe(defaultOpen);
    },
  );

  it("wires the trigger to the popover and publishes one anchor name", async () => {
    const container = await render(<Example />);
    const trigger = requiredElement(container, "[data-trigger]");
    const popover = requiredElement(container, "[data-popover]");

    expect(popover.getAttribute("popover")).toBe("auto");
    expect(trigger.getAttribute("aria-controls")).toBe(popover.id);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    // Placement is CSS anchor positioning, so the widget only names the pair.
    const anchorName = trigger.style.getPropertyValue("anchor-name");
    expect(anchorName.startsWith("--fig-popover-")).toBe(true);
    expect(trigger.style.getPropertyValue("anchor-name")).toBe(anchorName);
    expect(popover.style.getPropertyValue("position-anchor")).toBe(anchorName);
  });

  it("toggles without popover support and reports the change", async () => {
    const changes: Array<{ event: string | null; open: boolean }> = [];
    const container = await render(
      <Example
        onOpenChange={(open, details) =>
          changes.push({ event: details.event?.type ?? null, open })
        }
      />,
    );
    const trigger = requiredElement(container, "[data-trigger]");
    const popover = requiredElement(container, "[data-popover]");

    // happy-dom has no popover API, which is the fallback path: no top layer
    // and no light dismiss, but the markup still shows and hides.
    expect(popover.hidden).toBe(true);
    expect(trigger.getAttribute("popovertarget")).toBe(popover.id);

    await click(trigger);

    expect(popover.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(changes).toEqual([{ event: "click", open: true }]);

    await click(trigger);
    expect(popover.hidden).toBe(true);
  });

  it("follows a toggle the element reported", async () => {
    const changes: boolean[] = [];
    const container = await render(
      <Example onOpenChange={(open) => changes.push(open)} />,
    );
    const popover = requiredElement(container, "[data-popover]");
    const trigger = requiredElement(container, "[data-trigger]");

    await toggle(popover, "open");

    expect(changes).toEqual([true]);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    // A light dismissal arrives the same way.
    await toggle(popover, "closed");
    expect(changes).toEqual([true, false]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it.each([true, false])(
    "ignores a delayed toggle after a newer request: %s",
    async (initial) => {
      let parts: PopoverParts | undefined;
      const changes: boolean[] = [];
      const container = await render(
        <Example
          onParts={(value) => {
            parts = value;
          }}
          onOpenChange={(open) => changes.push(open)}
        />,
      );
      const popup = requiredElement(container, "[data-popover]");
      await beforeToggle(popup, initial ? "open" : "closed");
      await act(() => parts?.setOpen(!initial));
      const before = [...changes];
      await toggle(popup, initial ? "open" : "closed");
      expect(
        requiredElement(container, "[data-trigger]").getAttribute(
          "aria-expanded",
        ),
      ).toBe(String(!initial));
      expect(changes).toEqual(before);
    },
  );

  it("lets a handler refuse a toggle the element proposed", async () => {
    const container = await render(
      <Example onOpenChange={(_open, details) => details.cancel()} />,
    );
    const popover = requiredElement(container, "[data-popover]");

    const event = await beforeToggle(popover, "open");

    expect(event.defaultPrevented).toBe(true);
    expect(
      requiredElement(container, "[data-trigger]").getAttribute(
        "aria-expanded",
      ),
    ).toBe("false");
  });

  it("opens and closes without an activation event", async () => {
    let parts: PopoverParts | undefined;
    const changes: Array<{ event: string | null; open: boolean }> = [];
    const container = await render(
      <Example
        onOpenChange={(open, details) =>
          changes.push({ event: details.event?.type ?? null, open })
        }
        onParts={(value) => {
          parts = value;
        }}
      />,
    );
    const popover = requiredElement(container, "[data-popover]");

    await act(() => parts?.setOpen(true));

    expect(popover.hidden).toBe(false);
    expect(changes).toEqual([{ event: null, open: true }]);
  });

  it("lets a controlled owner retry an ignored imperative change", async () => {
    let changes = 0;
    let parts: PopoverParts | undefined;
    function Controlled(): FigNode {
      const popover = usePopover({
        onOpenChange: () => (changes += 1),
        open: false,
      });
      parts = popover;
      return (
        <>
          <button mix={popover.trigger()}>Open</button>
          <div data-popover="" mix={popover.popover()} />
        </>
      );
    }
    const container = await render(<Controlled />);

    await act(() => parts?.setOpen(true));
    await act(() => parts?.setOpen(true));

    expect(changes).toBe(2);
    expect(requiredElement(container, "[data-popover]").hidden).toBe(true);
  });

  it("follows a caller-supplied id on the popover", async () => {
    const container = await render(
      <Popover id="custom-popover">
        {(popover) => (
          <div>
            <button data-trigger="" mix={popover.trigger()}>
              Open
            </button>
            <div data-popover="" mix={popover.popover()}>
              Content
            </div>
          </div>
        )}
      </Popover>,
    );

    expect(requiredElement(container, "[data-popover]").id).toBe(
      "custom-popover",
    );
    expect(
      requiredElement(container, "[data-trigger]").getAttribute(
        "aria-controls",
      ),
    ).toBe("custom-popover");
  });
});

function Example(props: {
  onOpenChange?: PopoverOpenChangeHandler;
  onParts?: (parts: PopoverParts) => void;
}): FigNode {
  const popover = usePopover({ onOpenChange: props.onOpenChange });
  props.onParts?.(popover);

  return (
    <div>
      <button data-trigger="" mix={popover.trigger()}>
        Open
      </button>
      <div data-popover="" mix={popover.popover()}>
        Content
      </div>
    </div>
  );
}

async function render(node: FigNode): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(() => root.render(node));
  return container;
}

function requiredElement(container: Element, selector: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`Expected ${selector}.`);
  return element;
}

async function click(element: HTMLElement): Promise<void> {
  await act(() =>
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }),
    ),
  );
}

function toggleEvent(type: string, newState: "open" | "closed"): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "newState", { value: newState });
  return event;
}

async function beforeToggle(
  popover: HTMLElement,
  newState: "open" | "closed",
): Promise<Event> {
  const event = toggleEvent("beforetoggle", newState);
  await act(() => popover.dispatchEvent(event));
  return event;
}

async function toggle(
  popover: HTMLElement,
  newState: "open" | "closed",
): Promise<void> {
  const event = toggleEvent("toggle", newState);
  await act(() => popover.dispatchEvent(event));
}

it("follows committed naming parts and preserves focus outside on dismissal", async () => {
  function Panel({
    show = true,
    custom = false,
  }: {
    show?: boolean;
    custom?: boolean;
  }) {
    const popup = usePopover({ defaultOpen: true });
    return (
      <>
        <button mix={popup.trigger()}>Open</button>
        <div aria-label={custom ? "Custom" : undefined} mix={popup.popover()}>
          {show && (
            <>
              <h2 id="title" mix={popup.title()}>
                Heading
              </h2>
              <p mix={popup.description()}>Help</p>
            </>
          )}
          <input autofocus />
        </div>
        <button data-next="">Next</button>
      </>
    );
  }
  const host = await render(<Panel />);
  const panel = requiredElement(host, '[role="dialog"]');
  expect(panel.getAttribute("aria-labelledby")).toBe("title");
  expect(panel.getAttribute("aria-describedby")).toBe(
    requiredElement(host, "p").id,
  );
  expect(document.activeElement).toBe(requiredElement(host, "input"));
  await act(() => roots.at(-1)!.render(<Panel custom />));
  expect(panel.hasAttribute("aria-labelledby")).toBe(false);
  await act(() => roots.at(-1)!.render(<Panel show={false} />));
  expect(panel.hasAttribute("aria-describedby")).toBe(false);
  const trigger = requiredElement(host, "button");
  await act(() => trigger.focus());
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const outside = requiredElement(host, "[data-next]");
  await act(() => outside.focus());
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(outside);
});

it("leaves focus on the trigger without autofocus and returns it after focus enters", async () => {
  const host = await render(<Example />);
  const trigger = requiredElement(host, "button");
  const panel = requiredElement(host, '[role="dialog"]');
  trigger.focus();
  await click(trigger);
  expect(panel.hidden).toBe(false);
  expect(document.activeElement).toBe(trigger);
  await act(() => panel.focus());
  expect(document.activeElement).toBe(panel);
  await click(trigger);
  expect(panel.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);
});

it("returns focus from a portaled descendant when the parent closes", async () => {
  let close = () => {};
  function Nested() {
    const panel = usePopover({ defaultOpen: true });
    const child = usePopover();
    close = () => panel.setOpen(false);
    return (
      <>
        <button mix={panel.trigger()}>Panel</button>
        <div aria-label="Panel" mix={panel.popover()}>
          <button data-child="" mix={child.trigger()}>
            Details
          </button>
        </div>
        {createPortal(
          <div aria-label="Details" mix={child.popover()}>
            <input autofocus />
          </div>,
          document.body,
        )}
      </>
    );
  }
  const host = await render(<Nested />);
  const trigger = requiredElement(host, "button");
  await click(requiredElement(host, "[data-child]"));
  expect(document.activeElement).toBe(requiredElement(document.body, "input"));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await act(close);
  expect(document.activeElement).toBe(trigger);
});

it("does not steal focus back to autofocus when focus moves before a native open commits", async () => {
  const changes: boolean[] = [];
  function Panel() {
    const popup = usePopover({ onOpenChange: (open) => changes.push(open) });
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          Open
        </button>
        <div data-popover="" mix={popup.popover()}>
          <input data-filter="" autofocus />
          <button data-apply="">Apply</button>
        </div>
        <button data-outside="">Outside</button>
      </>
    );
  }
  const host = await render(<Panel />);
  const panel = requiredElement(host, "[data-popover]");
  const filter = requiredElement(host, "[data-filter]");
  const apply = requiredElement(host, "[data-apply]");
  const outside = requiredElement(host, "[data-outside]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  // Native popovertarget opens and focuses [autofocus], then focus moves to
  // another control inside the popover before Fig commits open = true.
  panel.showPopover();
  expect(document.activeElement).toBe(filter);
  apply.focus();
  await act(() => {});
  expect(document.activeElement).toBe(apply);

  // Close cleanly, then open natively and move focus outside before commit.
  await act(() => panel.hidePopover());
  changes.length = 0;
  panel.showPopover();
  expect(document.activeElement).toBe(filter);
  outside.focus();
  await act(() => {});
  expect(nativeOpen).toBe(false);
  expect(document.activeElement).toBe(outside);
  expect(changes).toEqual([true, false]);
});

it("focuses a lazy autofocus target mounted after a native open", async () => {
  function LazyPanel() {
    const popup = usePopover();
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          Open
        </button>
        <div data-popover="" mix={popup.popover()}>
          {popup.open && <input data-filter="" autofocus />}
        </div>
      </>
    );
  }
  const host = await render(<LazyPanel />);
  const trigger = requiredElement(host, "[data-trigger]");
  const panel = requiredElement(host, "[data-popover]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  trigger.focus();
  panel.showPopover();
  expect(document.activeElement).toBe(trigger);
  await act(() => {});
  expect(document.activeElement).toBe(requiredElement(host, "[data-filter]"));
});

it("dismisses a controlled popover when focus moves outside before a native open commits", async () => {
  const changes: boolean[] = [];
  function ControlledPanel() {
    const [open, setOpen] = useState(false);
    const popup = usePopover({
      open,
      onOpenChange: (next) => {
        changes.push(next);
        setOpen(next);
      },
    });
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          Open
        </button>
        <div data-popover="" mix={popup.popover()}>
          <input data-filter="" autofocus />
          <button data-apply="">Apply</button>
        </div>
        <button data-outside="">Outside</button>
      </>
    );
  }
  const host = await render(<ControlledPanel />);
  const trigger = requiredElement(host, "[data-trigger]");
  const panel = requiredElement(host, "[data-popover]");
  const filter = requiredElement(host, "[data-filter]");
  const outside = requiredElement(host, "[data-outside]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  panel.showPopover();
  expect(document.activeElement).toBe(filter);
  outside.focus();
  await act(() => {});
  expect(nativeOpen).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(outside);
  expect(changes).toEqual([true, false]);
});

it("focuses a lazy autofocus target when focus is on a trigger descendant", async () => {
  function LazyPanel() {
    const popup = usePopover();
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          <span data-label="" tabindex={0}>
            Open
          </span>
        </button>
        <div data-popover="" mix={popup.popover()}>
          {popup.open && <input data-filter="" autofocus />}
        </div>
      </>
    );
  }
  const host = await render(<LazyPanel />);
  const label = requiredElement(host, "[data-label]");
  const panel = requiredElement(host, "[data-popover]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  label.focus();
  panel.showPopover();
  expect(document.activeElement).toBe(label);
  await act(() => {});
  expect(document.activeElement).toBe(requiredElement(host, "[data-filter]"));
});

it("closes a controlled popover via setOpen(false) before a native open commits without double-firing", async () => {
  const changes: boolean[] = [];
  let parts: PopoverParts | undefined;
  function ControlledPanel() {
    const [open, setOpen] = useState(false);
    const popup = usePopover({
      open,
      onOpenChange: (next) => {
        changes.push(next);
        setOpen(next);
      },
    });
    parts = popup;
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          Open
        </button>
        <div data-popover="" mix={popup.popover()}>
          <input data-filter="" autofocus />
        </div>
        <button data-outside="">Outside</button>
      </>
    );
  }
  const host = await render(<ControlledPanel />);
  const trigger = requiredElement(host, "[data-trigger]");
  const panel = requiredElement(host, "[data-popover]");
  const outside = requiredElement(host, "[data-outside]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  panel.showPopover();
  parts?.setOpen(false);
  outside.focus();
  await act(() => {});
  expect(nativeOpen).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(changes).toEqual([true, false]);
});

it("does not double-fire onOpenChange when setOpen(false) precedes outside focus before commit", async () => {
  const changes: boolean[] = [];
  let parts: PopoverParts | undefined;
  function Panel() {
    const popup = usePopover({ onOpenChange: (next) => changes.push(next) });
    parts = popup;
    return (
      <>
        <button data-trigger="" mix={popup.trigger()}>
          Open
        </button>
        <div data-popover="" mix={popup.popover()}>
          <input data-filter="" autofocus />
        </div>
        <button data-outside="">Outside</button>
      </>
    );
  }
  const host = await render(<Panel />);
  const panel = requiredElement(host, "[data-popover]");
  const outside = requiredElement(host, "[data-outside]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
      panel.querySelector<HTMLElement>("[autofocus]")?.focus();
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  panel.showPopover();
  parts?.setOpen(false);
  outside.focus();
  await act(() => {});
  expect(nativeOpen).toBe(false);
  expect(changes).toEqual([true, false]);
});

it("does not reveal a suspended transition open during an urgent commit after a prior native close", async () => {
  const pending = new Promise<void>(() => {});
  let close = () => {};
  let suspendOpen = () => {};
  let urgent = () => {};
  let canSuspend = false;
  function Example(): FigNode {
    const [count, setCount] = useState(0);
    const popover = usePopover();
    close = () => popover.setOpen(false);
    suspendOpen = () => transition(() => popover.setOpen(true));
    urgent = () => flushSync(() => setCount((value) => value + 1));
    if (canSuspend && popover.open) readPromise(pending);
    return (
      <>
        <button data-trigger="" mix={popover.trigger()}>
          {count}
        </button>
        <div data-popover="" mix={popover.popover()} />
      </>
    );
  }
  const host = await render(
    <Suspense fallback="Loading">
      <Example />
    </Suspense>,
  );
  const panel = requiredElement(host, "[data-popover]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  // Open natively, then close imperatively so useBeforePaint's hidePopover()
  // dispatches beforetoggle("closed") after useBeforeLayout and leaves
  // tracker.native === false at rest.
  await act(() => panel.showPopover());
  expect(nativeOpen).toBe(true);
  await act(close);
  expect(nativeOpen).toBe(false);

  canSuspend = true;
  await act(suspendOpen);
  await act(urgent);
  expect(requiredElement(host, "[data-trigger]").textContent).toBe("1");
  expect(nativeOpen).toBe(false);
});

it("does not hide a still-open popover during an urgent commit while a closing transition suspends", async () => {
  const pending = new Promise<void>(() => {});
  let open = () => {};
  let suspendClose = () => {};
  let urgent = () => {};
  let canSuspend = false;
  function Example(): FigNode {
    const [count, setCount] = useState(0);
    const popover = usePopover();
    open = () => popover.setOpen(true);
    suspendClose = () => transition(() => popover.setOpen(false));
    urgent = () => flushSync(() => setCount((value) => value + 1));
    if (canSuspend && !popover.open) readPromise(pending);
    return (
      <>
        <button data-trigger="" mix={popover.trigger()}>
          {count}
        </button>
        <div data-popover="" mix={popover.popover()} />
      </>
    );
  }
  const host = await render(
    <Suspense fallback="Loading">
      <Example />
    </Suspense>,
  );
  const panel = requiredElement(host, "[data-popover]");
  let nativeOpen = false;
  const nativeMatches = panel.matches.bind(panel);
  Object.assign(panel, {
    showPopover() {
      nativeOpen = true;
      panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
    },
    hidePopover() {
      nativeOpen = false;
      panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
    },
    matches(selector: string) {
      return selector === ":popover-open"
        ? nativeOpen
        : nativeMatches(selector);
    },
  });

  await act(open);
  expect(nativeOpen).toBe(true);

  canSuspend = true;
  await act(suspendClose);
  await act(urgent);
  expect(requiredElement(host, "[data-trigger]").textContent).toBe("1");
  expect(
    requiredElement(host, "[data-trigger]").getAttribute("aria-expanded"),
  ).toBe("true");
  expect(nativeOpen).toBe(true);
});

it.each(["focus", "hide", "setOpen"] as const)(
  "handles pre-commit setOpen(false) -> setOpen(true) followed by %s dismissal on a controlled popover",
  async (dismissMode) => {
    const changes: boolean[] = [];
    let parts: PopoverParts | undefined;
    function ControlledPanel() {
      const [open, setOpen] = useState(false);
      const popup = usePopover({
        open,
        onOpenChange: (next) => {
          changes.push(next);
          setOpen(next);
        },
      });
      parts = popup;
      return (
        <>
          <button data-trigger="" mix={popup.trigger()}>
            Open
          </button>
          <div data-popover="" mix={popup.popover()}>
            <input data-filter="" autofocus />
          </div>
          <button data-outside="">Outside</button>
        </>
      );
    }
    const host = await render(<ControlledPanel />);
    const panel = requiredElement(host, "[data-popover]");
    const outside = requiredElement(host, "[data-outside]");
    let nativeOpen = false;
    const nativeMatches = panel.matches.bind(panel);
    Object.assign(panel, {
      showPopover() {
        nativeOpen = true;
        panel.dispatchEvent(toggleEvent("beforetoggle", "open"));
        panel.querySelector<HTMLElement>("[autofocus]")?.focus();
      },
      hidePopover() {
        nativeOpen = false;
        panel.dispatchEvent(toggleEvent("beforetoggle", "closed"));
      },
      matches(selector: string) {
        return selector === ":popover-open"
          ? nativeOpen
          : nativeMatches(selector);
      },
    });

    panel.showPopover();
    parts?.setOpen(false);
    parts?.setOpen(true);
    if (dismissMode === "focus") outside.focus();
    else if (dismissMode === "hide") panel.hidePopover();
    else parts?.setOpen(false);
    await act(() => {});
    expect(nativeOpen).toBe(false);
    expect(parts?.open).toBe(false);
    expect(changes).toEqual([true, false, true, false]);
  },
);
