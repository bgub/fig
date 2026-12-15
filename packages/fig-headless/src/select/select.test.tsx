// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot, type FigRoot, flushSync, on } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Select, type SelectValueChangeHandler, useSelect } from "./select.tsx";

const roots: FigRoot[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) await act(() => root.unmount());
  }
  document.body.replaceChildren();
});

describe("Select", () => {
  it("ignores typeahead keystrokes during IME composition", async () => {
    const container = await render(<Example />);
    const trigger = required(container, "[data-trigger]");
    await act(() =>
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "b",
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(options(container)[0].getAttribute("aria-selected")).toBe("true");
    expect(options(container)[1].getAttribute("aria-selected")).toBe("false");
  });

  it("keeps a multi-character typeahead search across selection renders", async () => {
    const container = await render(<Example />);
    const trigger = required(container, "[data-trigger]");
    await keydown(trigger, "b");
    await keydown(trigger, "l");
    expect(trigger.textContent).toBe("blueberry");
  });

  it("selects the first enabled option and wires a listbox popup", async () => {
    const container = await render(<Example />);
    const trigger = required(container, "[data-trigger]");
    const popup = required(container, '[role="listbox"]');
    const [apple] = options(container);

    expect(trigger.getAttribute("role")).toBe("combobox");
    expect(trigger.getAttribute("aria-controls")).toBe(popup.id);
    expect(popup.getAttribute("aria-labelledby")).toBe(trigger.id);
    expect(apple.getAttribute("aria-selected")).toBe("true");
    expect(trigger.textContent).toBe("apple");
  });

  it("moves active descendant with arrows and selects with Enter", async () => {
    const changes: string[] = [];
    const container = await render(
      <Example onValueChange={(value) => changes.push(value ?? "none")} />,
    );
    const trigger = required(container, "[data-trigger]");

    await keydown(trigger, "ArrowDown");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      options(container)[1].id,
    );

    await keydown(trigger, "Enter");
    expect(trigger.textContent).toBe("banana");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(changes.at(-1)).toBe("banana");
  });

  it("reveals keyboard highlights but does not scroll pointer highlights", async () => {
    const container = await render(<Example />);
    const trigger = required(container, "[data-trigger]");
    const [apple, banana, blueberry] = options(container);
    const revealApple = vi.fn();
    const revealBanana = vi.fn();
    const revealBlueberry = vi.fn();
    apple.scrollIntoView = revealApple;
    banana.scrollIntoView = revealBanana;
    blueberry.scrollIntoView = revealBlueberry;

    await keydown(trigger, "ArrowDown");
    expect(revealBanana).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
    await act(() =>
      blueberry.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerType: "mouse",
        }),
      ),
    );
    expect(revealBlueberry).not.toHaveBeenCalled();
    await keydown(trigger, "Home");
    expect(revealApple).toHaveBeenCalledTimes(1);
    await keydown(trigger, "End");
    await keydown(trigger, "End");
    expect(revealBlueberry).toHaveBeenCalledTimes(2);
    await keydown(trigger, "b");
    await keydown(trigger, "b");
    expect(revealBanana).toHaveBeenCalledTimes(2);
  });

  it("reveals the selected option when opening without keyboard navigation", async () => {
    const container = await render(<Example defaultValue="blueberry" />);
    const reveal = vi.fn();
    options(container)[2].scrollIntoView = reveal;
    await click(required(container, "[data-trigger]"));
    expect(reveal).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
  });

  it("skips disabled options during typeahead", async () => {
    const container = await render(<Example disabledBanana={true} />);
    const trigger = required(container, "[data-trigger]");

    await keydown(trigger, "b");

    expect(trigger.textContent).toBe("blueberry");
  });

  it("keeps native button options out of sequential focus", async () => {
    function Buttons(): FigNode {
      const select = useSelect();
      return (
        <>
          <button mix={select.trigger()}>Choose</button>
          <div mix={select.popup()}>
            <button mix={select.option("apple")}>Apple</button>
          </div>
        </>
      );
    }
    const container = await render(<Buttons />);
    expect(options(container)[0].tabIndex).toBe(-1);
    expect((options(container)[0] as HTMLButtonElement).type).toBe("button");
  });

  it("updates the popup name when a custom trigger id changes", async () => {
    let rename = () => {};
    function RenamedSelect(): FigNode {
      const select = useSelect();
      const [id, setId] = useState("before");
      rename = () => setId("after");
      return (
        <>
          <button id={id} mix={select.trigger()}>
            Fruit
          </button>
          <div mix={select.popup()}>
            <div mix={select.option("apple")}>Apple</div>
          </div>
        </>
      );
    }
    const container = await render(<RenamedSelect />);
    await act(rename);
    expect(
      required(container, '[role="listbox"]').getAttribute("aria-labelledby"),
    ).toBe("after");
  });

  it("preserves an authored label while switching back to automatic labelling", async () => {
    let advance = () => {};
    function ChangingLabel(): FigNode {
      const widget = useSelect();
      const [step, setStep] = useState(0);
      advance = () => setStep(step + 1);
      return (
        <>
          <span id="external">External name</span>
          <button id={`trigger-${step}`} mix={widget.trigger()}>
            Actions
          </button>
          <div
            aria-labelledby={step === 1 ? "external" : undefined}
            mix={widget.popup()}
          >
            <div mix={widget.option("apple")}>Apple</div>
          </div>
        </>
      );
    }
    const container = await render(<ChangingLabel />);
    const popup = required(container, '[role="listbox"]');
    expect(popup.getAttribute("aria-labelledby")).toBe("trigger-0");
    await act(advance);
    expect(popup.getAttribute("aria-labelledby")).toBe("external");
    await act(advance);
    expect(popup.getAttribute("aria-labelledby")).toBe("trigger-2");
  });

  it("submits and resets its uncontrolled selection", async () => {
    const container = await render(
      <form>
        <Example defaultValue="banana" name="fruit" />
      </form>,
    );
    const form = required(container, "form") as HTMLFormElement;
    const trigger = required(container, "[data-trigger]");

    await click(trigger);
    await click(options(container)[0]);
    expect(new FormData(form).get("fruit")).toBe("apple");

    await act(async () => {
      form.reset();
      await Promise.resolve();
    });
    expect(new FormData(form).get("fruit")).toBe("banana");
  });
});

function Example(props: {
  defaultValue?: string | null;
  disabledBanana?: boolean;
  name?: string;
  onValueChange?: SelectValueChangeHandler<string>;
}): FigNode {
  const select = useSelect<string>(props);
  return (
    <>
      <button data-trigger="" mix={select.trigger()}>
        {select.value ?? "Choose"}
      </button>
      <div mix={select.popup()}>
        <div mix={select.option("apple")}>Apple</div>
        <div mix={select.option("banana", { disabled: props.disabledBanana })}>
          Banana
        </div>
        <div mix={select.option("blueberry")}>Blueberry</div>
      </div>
      <input mix={select.hiddenInput()} />
    </>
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

function required(container: Element, selector: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`Expected ${selector}.`);
  return element;
}

function options(container: Element): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')];
}

async function click(element: HTMLElement): Promise<void> {
  await act(() =>
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }),
    ),
  );
}

async function keydown(element: HTMLElement, key: string): Promise<void> {
  await act(() =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }),
    ),
  );
}

it("does not select through an open popup whose native trigger is disabled", async () => {
  const changes: Array<string | null> = [];
  function Disabled(): FigNode {
    const select = useSelect<string>({
      defaultValue: "apple",
      open: true,
      onValueChange: (value) => changes.push(value),
    });
    return (
      <>
        <button disabled mix={select.trigger()}>
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("apple")}>Apple</div>
          <div mix={select.option("banana")}>Banana</div>
        </div>
      </>
    );
  }
  const container = await render(<Disabled />);
  await click(options(container)[1]);
  expect(changes).toEqual([]);
  expect(options(container)[0].getAttribute("aria-selected")).toBe("true");
});

it("closes after a controlled owner synchronously accepts selection", async () => {
  function App(): FigNode {
    const [value, setValue] = useState<string | null>("apple");
    const select = useSelect({
      value,
      defaultOpen: true,
      onValueChange: (next) => flushSync(() => setValue(next)),
    });
    return (
      <>
        <button data-trigger="" mix={select.trigger()}>
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("apple")}>Apple</div>
          <div mix={select.option("banana")}>Banana</div>
        </div>
      </>
    );
  }
  const container = await render(<App />);
  await click(options(container)[1]);
  expect(options(container)[1].getAttribute("aria-selected")).toBe("true");
  expect(
    required(container, "[data-trigger]").getAttribute("aria-expanded"),
  ).toBe("false");
});

it("toggles multiple options without closing and submits repeated names", async () => {
  function Multi() {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["a"],
      getFormValue: (v) => v.toUpperCase(),
    });
    return (
      <form>
        <button mix={select.trigger()}>Fruit</button>
        <div mix={select.popup()}>
          <div mix={select.option("a")}>Apple</div>
          <div mix={select.option("b")}>Banana</div>
        </div>
        {select.value.map((v) => (
          <input key={v} mix={select.hiddenInput(v)} />
        ))}
      </form>
    );
  }
  const host = await render(<Multi />);
  const form = host.querySelector("form")!;
  const trigger = required(host, "button");
  const values = () => new FormData(form).getAll("fruit");
  const [a, b] = options(host);
  await keydown(trigger, "ArrowDown");
  await keydown(trigger, "Enter");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(
    required(host, '[role="listbox"]').getAttribute("aria-multiselectable"),
  ).toBe("true");
  expect(values()).toEqual(["A", "B"]);
  await click(a!);
  await click(b!);
  expect(values()).toEqual([]);
  await act(() => form.reset());
  expect(values()).toEqual(["A"]);
});

it("proposes each multiple selection against the controlled value", async () => {
  const changes: (readonly string[])[] = [];
  function Multi() {
    const select = useSelect<string>({
      multiple: true,
      value: [],
      open: true,
      onValueChange: (v) => changes.push(v),
    });
    return (
      <>
        <button mix={select.trigger()}>Fruit</button>
        <div mix={select.popup()}>
          <div mix={select.option("a")}>Apple</div>
        </div>
      </>
    );
  }
  const host = await render(<Multi />);
  const apple = options(host)[0]!;
  await click(apple);
  await click(apple);
  expect(changes).toEqual([["a"], ["a"]]);
  expect(apple.getAttribute("aria-selected")).toBe("false");
});

it("respects disabled, readOnly, and fieldset disabled in multiple mode and keeps remove() fresh", async () => {
  let setFlags = (_next: {
    disabled?: boolean;
    readOnly?: boolean;
    fieldsetDisabled?: boolean;
  }) => {};
  let capturedRemove: ((item: string) => void) | undefined;
  function Multi() {
    const [flags, set] = useState<{
      disabled?: boolean;
      readOnly?: boolean;
      fieldsetDisabled?: boolean;
    }>({});
    setFlags = set;
    const select = useSelect<string>({
      multiple: true,
      defaultValue: ["a", "b"],
      open: true,
      disabled: flags.disabled,
      readOnly: flags.readOnly,
    });
    if (!flags.disabled && !flags.readOnly && !flags.fieldsetDisabled) {
      capturedRemove = (item) => select.remove(item);
    }
    return (
      <fieldset disabled={flags.fieldsetDisabled}>
        <button mix={select.trigger()}>Fruit</button>
        <div mix={select.popup()}>
          <div mix={select.option("a")}>Apple</div>
          <div mix={select.option("b")}>Banana</div>
          <div mix={select.option("c")}>Cherry</div>
        </div>
        <output>{select.value.join(",")}</output>
      </fieldset>
    );
  }
  const host = await render(<Multi />);
  const output = () => required(host, "output").textContent;
  const trigger = required(host, "button");
  const [, , cherry] = options(host);

  // Stale captured remove() observes committed disabled/readOnly updates.
  await act(() => setFlags({ disabled: true }));
  await act(() => capturedRemove!("a"));
  await click(cherry!);
  expect(output()).toBe("a,b");

  await act(() => setFlags({ readOnly: true }));
  await act(() => capturedRemove!("a"));
  await click(cherry!);
  expect(output()).toBe("a,b");

  // happy-dom does not implement inherited fieldset :disabled matching.
  const origMatches = trigger.matches.bind(trigger);
  let fieldsetMatches = true;
  const matchesSpy = vi
    .spyOn(trigger, "matches")
    .mockImplementation(
      (selector) =>
        (fieldsetMatches && selector === ":disabled") || origMatches(selector),
    );
  await act(() => setFlags({ fieldsetDisabled: true }));
  await act(() => capturedRemove!("a"));
  await click(cherry!);
  expect(output()).toBe("a,b");

  fieldsetMatches = false;
  matchesSpy.mockRestore();
  await act(() => setFlags({}));
  await act(() => capturedRemove!("a"));
  expect(output()).toBe("b");
});

it("resets an empty multiple <Select multiple> after remove()", async () => {
  const host = await render(
    <form>
      <Select multiple name="fruit" defaultValue={["a"]}>
        {(select) => (
          <>
            <button data-trigger="" mix={select.trigger()}>
              Fruit
            </button>
            <div mix={select.popup()}>
              <div mix={select.option("a")}>Apple</div>
              <div mix={select.option("b")}>Banana</div>
            </div>
            {select.value.map((item) => (
              <input key={item} mix={select.hiddenInput(item)} />
            ))}
            <button
              type="button"
              data-clear=""
              mix={on("click", () => select.remove("a"))}
            >
              Clear
            </button>
          </>
        )}
      </Select>
    </form>,
  );
  const form = host.querySelector("form")!;
  const values = () => new FormData(form).getAll("fruit");
  expect(values()).toEqual(["a"]);
  await click(required(host, "[data-clear]"));
  expect(values()).toEqual([]);
  await act(() => form.reset());
  expect(values()).toEqual(["a"]);
});

it("starts empty on explicit null, composes synchronous movement and reopens at the selection", async () => {
  const host = await render(
    <>
      <Example defaultValue={null} />
      <button data-outside="">Next</button>
    </>,
  );
  const trigger = required(host, "[data-trigger]");
  const [first, second, last] = options(host);
  expect(trigger.hasAttribute("data-placeholder")).toBe(true);
  trigger.focus();
  await keydown(trigger, "Enter");
  await act(() => {
    for (const key of ["End", "Home", "ArrowDown", "ArrowDown"])
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
  });
  expect(trigger.getAttribute("aria-activedescendant")).toBe(last.id);
  await keydown(trigger, "ArrowUp");
  await keydown(trigger, "Enter");
  expect(trigger.hasAttribute("data-placeholder")).toBe(false);
  await keydown(trigger, "Home");
  expect(first.hasAttribute("data-highlighted")).toBe(true);
  await act(() => required(host, "[data-outside]").focus());
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await keydown(trigger, "Enter");
  expect(trigger.getAttribute("aria-activedescendant")).toBe(second.id);
});

it("disables each submitted value when the root or trigger becomes disabled", async () => {
  function Form({ root, button }: { root?: boolean; button?: boolean }) {
    const select = useSelect({
      multiple: true,
      defaultValue: ["a", "b"],
      name: "choices",
      disabled: root,
    });
    return (
      <form>
        <button disabled={button} mix={select.trigger()}>
          Choices
        </button>
        {select.value.map((value) => (
          <input mix={select.hiddenInput(value)} />
        ))}
      </form>
    );
  }
  const host = await render(<Form button />);
  const data = () =>
    new FormData(host.querySelector("form")!).getAll("choices");
  expect(data()).toEqual([]);
  await act(() => roots.at(-1)!.render(<Form root />));
  expect(data()).toEqual([]);
  await act(() => roots.at(-1)!.render(<Form />));
  expect(data()).toEqual(["a", "b"]);
});

it("requests a controlled opening once for synchronous keys and retries after refusal", async () => {
  const requests: boolean[] = [];
  const host = await render(
    <Select open={false} onOpenChange={(open) => requests.push(open)}>
      {(select) => (
        <>
          <button mix={select.trigger()}>Choose</button>
          <div mix={select.popup()}>
            <div mix={select.option("a")}>A</div>
            <div mix={select.option("b")}>B</div>
          </div>
        </>
      )}
    </Select>,
  );
  const trigger = required(host, "button");
  await act(() => {
    for (const key of ["Home", "ArrowDown"])
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
  });
  expect(requests).toEqual([true]);
  await keydown(trigger, "ArrowDown");
  expect(requests).toEqual([true, true]);
});
