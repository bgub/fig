// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { expect, it, onTestFinished, vi } from "vitest";
import { useField } from "../field/field.tsx";
import { NumberField, useNumberField } from "./number-field.tsx";

async function mount(node: FigNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(() => root.unmount());
    host.remove();
  });
  await act(() => root.render(node));
  return { host, root };
}

function mockBadInput(input: HTMLInputElement, badInput: boolean) {
  let isBad = badInput;
  const proto = Object.getPrototypeOf(input) as HTMLInputElement;
  const valueDesc = Object.getOwnPropertyDescriptor(proto, "value")!;
  Object.defineProperty(input, "validity", {
    configurable: true,
    get: () => ({
      badInput: isBad,
      customError: false,
      patternMismatch: false,
      rangeOverflow: false,
      rangeUnderflow: false,
      stepMismatch: false,
      tooLong: false,
      tooShort: false,
      typeMismatch: false,
      valid: !isBad,
      valueMissing: false,
    }),
  });
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => (isBad ? "" : (valueDesc.get!.call(input) as string)),
    set(next: string) {
      isBad = false;
      valueDesc.set!.call(input, next);
    },
  });
  return {
    setBad(next: boolean) {
      isBad = next;
    },
    isBad: () => isBad,
  };
}

it("accepts empty input, restores canceled edits and resets the submitted value", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(() =>
      root.render(
        <form>
          <NumberField
            name="count"
            defaultValue={2}
            min={0}
            max={4}
            onValueChange={(value, details) => {
              if (value === 3) details.cancel();
            }}
          >
            {(field) => (
              <>
                <input aria-label="Count" mix={field.input()} />
                <button mix={field.increment()}>More</button>
                <button mix={field.decrement()}>Less</button>
                <output>{field.value ?? "empty"}</output>
              </>
            )}
          </NumberField>
        </form>,
      ),
    );
    const form = host.querySelector("form")!;
    const input = host.querySelector("input")!;
    const edit = (value: string) =>
      act(() => {
        input.value = value;
        input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
    expect(input.type).toBe("number");
    await edit("3");
    expect(input.value).toBe("2");
    await edit("");
    expect(host.querySelector("output")!.textContent).toBe("empty");
    await edit("4");
    const inc = host.querySelector("button")!;
    expect(inc.disabled).toBe(false);
    expect(inc.getAttribute("aria-disabled")).toBe("true");
    expect(new FormData(form).get("count")).toBe("4");
    await act(() => form.reset());
    expect(input.value).toBe("2");
  } finally {
    await act(() => root.unmount());
    host.remove();
  }
});

it("restores a controlled value after a refused edit and respects read-only input", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const changes: (number | null)[] = [];
  const render = (readOnly: boolean) =>
    act(() =>
      root.render(
        <NumberField
          value={1}
          readOnly={readOnly}
          onValueChange={(value) => changes.push(value)}
        >
          {(field) => (
            <>
              <input aria-label="Count" mix={field.input()} />
              <button mix={field.increment()}>More</button>
            </>
          )}
        </NumberField>,
      ),
    );
  try {
    await render(false);
    const input = host.querySelector("input")!;
    const edit = () =>
      act(() => {
        input.value = "5";
        input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
    await edit();
    expect(input.value).toBe("1");
    await render(true);
    await edit();
    expect(input.value).toBe("1");
    expect(host.querySelector("button")!.disabled).toBe(true);
    expect(changes).toEqual([5]);
  } finally {
    await act(() => root.unmount());
    host.remove();
  }
});

it("steps empty, controlled, canceled, and step=any inputs safely", async () => {
  const changes: (number | null)[] = [];
  let cancelNext = false;
  function UncontrolledStep() {
    const field = useNumberField({
      min: 0,
      max: 5,
      onValueChange: (value, details) => {
        changes.push(value);
        if (cancelNext) details.cancel();
      },
    });
    return (
      <>
        <input aria-label="Count" mix={field.input()} />
        <button data-inc="" mix={field.increment()}>
          More
        </button>
        <button data-dec="" mix={field.decrement()}>
          Less
        </button>
      </>
    );
  }
  const { host } = await mount(<UncontrolledStep />);
  const input = host.querySelector("input")!;
  const inc = host.querySelector<HTMLButtonElement>("[data-inc]")!;
  const dec = host.querySelector<HTMLButtonElement>("[data-dec]")!;

  expect(input.value).toBe("");
  await act(() => inc.click());
  expect(input.value).toBe("1");
  expect(changes).toEqual([1]);

  cancelNext = true;
  await act(() => inc.click());
  expect(input.value).toBe("1");
  expect(changes).toEqual([1, 2]);

  cancelNext = false;
  dec.focus();
  await act(() => dec.click());
  expect(input.value).toBe("0");
  // At min bound, decrement uses aria-disabled so focus stays on the button.
  expect(dec.disabled).toBe(false);
  expect(dec.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(dec);
  // Clicking again while at min bound is ignored.
  await act(() => dec.click());
  expect(input.value).toBe("0");
  expect(changes).toEqual([1, 2, 0]);

  const controlledChanges: (number | null)[] = [];
  const controlled = await mount(
    <NumberField
      value={2}
      onValueChange={(value) => controlledChanges.push(value)}
    >
      {(field) => (
        <>
          <input aria-label="Controlled" mix={field.input()} />
          <button data-inc="" mix={field.increment()}>
            More
          </button>
          <button data-dec="" mix={field.decrement()}>
            Less
          </button>
        </>
      )}
    </NumberField>,
  );
  const controlledInput = controlled.host.querySelector("input")!;
  await act(() =>
    controlled.host.querySelector<HTMLButtonElement>("[data-inc]")!.click(),
  );
  expect(controlledChanges).toEqual([3]);
  expect(controlledInput.value).toBe("2");

  const anyStep = await mount(
    <NumberField defaultValue={1}>
      {(field) => (
        <>
          <input aria-label="Any" step="ANY" mix={field.input()} />
          <button data-inc="" mix={field.increment()}>
            More
          </button>
          <button data-dec="" mix={field.decrement()}>
            Less
          </button>
        </>
      )}
    </NumberField>,
  );
  const anyInc = anyStep.host.querySelector<HTMLButtonElement>("[data-inc]")!;
  const anyDec = anyStep.host.querySelector<HTMLButtonElement>("[data-dec]")!;
  expect(anyInc.disabled).toBe(true);
  expect(anyDec.disabled).toBe(true);
  // Even if disabled is removed imperatively, step() does not throw InvalidStateError.
  anyInc.disabled = false;
  await expect(act(() => anyInc.click())).resolves.toBeUndefined();
});

it("reflects Field, host, and fieldset constraints on step buttons", async () => {
  let setFieldDisabled = (_next: boolean) => {};
  let setHostReadOnly = (_next: boolean) => {};
  let setFieldsetDisabled = (_next: boolean) => {};
  function Composed() {
    const [fieldDisabled, setFD] = useState(true);
    const [hostReadOnly, setRO] = useState(false);
    const [fieldsetDisabled, setFSD] = useState(false);
    setFieldDisabled = setFD;
    setHostReadOnly = setRO;
    setFieldsetDisabled = setFSD;
    const field = useField({ disabled: fieldDisabled });
    const count = useNumberField({ defaultValue: 4 });
    return (
      <fieldset disabled={fieldsetDisabled}>
        <label mix={field.label()}>Count</label>
        <input
          min={0}
          max={4}
          readonly={hostReadOnly}
          mix={[field.control(), count.input()]}
        />
        <button data-inc="" mix={count.increment()}>
          More
        </button>
        <button data-dec="" mix={count.decrement()}>
          Less
        </button>
      </fieldset>
    );
  }
  const { host } = await mount(<Composed />);
  const inc = host.querySelector<HTMLButtonElement>("[data-inc]")!;
  const dec = host.querySelector<HTMLButtonElement>("[data-dec]")!;
  expect(inc.disabled).toBe(true);
  expect(dec.disabled).toBe(true);

  await act(() => setFieldDisabled(false));
  // Host max={4} marks increment aria-disabled at 4, while decrement enables.
  expect(inc.disabled).toBe(false);
  expect(inc.getAttribute("aria-disabled")).toBe("true");
  expect(dec.disabled).toBe(false);
  expect(dec.hasAttribute("aria-disabled")).toBe(false);

  await act(() => setHostReadOnly(true));
  expect(dec.disabled).toBe(true);

  await act(() => setHostReadOnly(false));
  expect(dec.disabled).toBe(false);

  // happy-dom does not implement inherited fieldset :disabled matching.
  const input = host.querySelector("input")!;
  const origMatches = input.matches.bind(input);
  let fieldsetMatches = false;
  vi.spyOn(input, "matches").mockImplementation(
    (selector) =>
      (fieldsetMatches && selector === ":disabled") || origMatches(selector),
  );
  fieldsetMatches = true;
  await act(() => setFieldsetDisabled(true));
  expect(dec.disabled).toBe(true);
});

it("preserves decimal/negative typing while focused, canonicalizes on blur, and clears badInput", async () => {
  const changes: (number | null)[] = [];
  let setFieldValue: (next: number | null) => void = () => {};
  let rerender = () => {};
  function Example() {
    const [, bump] = useState(0);
    rerender = () => bump((n) => n + 1);
    const field = useNumberField({
      step: 0.01,
      onValueChange: (value, details) => {
        changes.push(value);
        // Refuse null to prove intermediate "." / "-" are not rejected.
        if (value === null) details.cancel();
      },
    });
    setFieldValue = (next) => field.setValue(next);
    return (
      <form>
        <input aria-label="Amount" mix={field.input()} />
        <output>{field.value ?? "empty"}</output>
      </form>
    );
  }
  const { host } = await mount(<Example />);
  const form = host.querySelector("form")!;
  const input = host.querySelector("input")!;
  const bad = mockBadInput(input, false);
  input.focus();

  const fireInput = () =>
    act(() => {
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });

  // Type "0", then "." (badInput), then "0" ("0.0"), then "5" ("0.05").
  input.value = "0";
  await fireInput();
  expect(changes).toEqual([0]);

  bad.setBad(true);
  await fireInput();
  expect(changes).toEqual([0]);
  expect(bad.isBad()).toBe(true);
  await act(rerender);
  expect(bad.isBad()).toBe(true);

  input.value = "0.0";
  await fireInput();
  await act(rerender);
  expect(input.value).toBe("0.0");

  input.value = "0.05";
  await fireInput();
  expect(input.value).toBe("0.05");
  expect(changes).toEqual([0, 0.05]);

  // Type "-.5" and blur -> canonicalized to "-0.5".
  bad.setBad(true);
  await fireInput();
  expect(changes).toEqual([0, 0.05]);
  input.value = "-.5";
  await fireInput();
  expect(input.value).toBe("-.5");
  expect(changes).toEqual([0, 0.05, -0.5]);

  await act(() => {
    input.blur();
    input.dispatchEvent(new FocusEvent("blur"));
  });
  expect(input.value).toBe("-0.5");

  // setValue() updates value and handles non-finite -> null, and clears badInput even when already null.
  await act(() => setFieldValue(1.05));
  expect(input.value).toBe("1.05");
  await act(() => setFieldValue(Number.NaN));
  // null was canceled by onValueChange above, so value stays 1.05.
  expect(input.value).toBe("1.05");

  // Separate field starting at null: clearing badInput via setValue(null) and form.reset() assigns "".
  let clearValue: (next: number | null) => void = () => {};
  const clearable = await mount(
    <NumberField>
      {(field) => {
        clearValue = (next) => field.setValue(next);
        return (
          <form>
            <input aria-label="Clearable" mix={field.input()} />
          </form>
        );
      }}
    </NumberField>,
  );
  const clearForm = clearable.host.querySelector("form")!;
  const clearInput = clearable.host.querySelector("input")!;
  const clearBad = mockBadInput(clearInput, true);
  expect(clearBad.isBad()).toBe(true);
  await act(() => clearValue(null));
  expect(clearBad.isBad()).toBe(false);
  expect(clearInput.value).toBe("");

  clearBad.setBad(true);
  await act(() => clearForm.reset());
  expect(clearBad.isBad()).toBe(false);
  expect(clearInput.value).toBe("");
  expect(form).toBeInstanceOf(HTMLFormElement);
});

it("prefers host name, min, max, and step props consistently over root options", async () => {
  const { host } = await mount(
    <form>
      <NumberField
        name="opt-name"
        min={0}
        max={100}
        step="any"
        defaultValue={10}
      >
        {(field) => (
          <>
            <input
              aria-label="Quantity"
              name="host-name"
              min={8}
              max={12}
              step={2}
              mix={field.input()}
            />
            <button data-inc="" mix={field.increment()}>
              More
            </button>
            <button data-dec="" mix={field.decrement()}>
              Less
            </button>
          </>
        )}
      </NumberField>
    </form>,
  );
  const form = host.querySelector("form")!;
  const input = host.querySelector("input")!;
  const inc = host.querySelector<HTMLButtonElement>("[data-inc]")!;
  const dec = host.querySelector<HTMLButtonElement>("[data-dec]")!;

  expect(input.name).toBe("host-name");
  expect(input.min).toBe("8");
  expect(input.max).toBe("12");
  expect(input.step).toBe("2");
  expect(new FormData(form).get("host-name")).toBe("10");

  // Host step={2} overrides options.step="any", so step buttons are enabled.
  expect(inc.disabled).toBe(false);
  expect(dec.disabled).toBe(false);

  // Stepping uses host step={2} and host max={12} bound.
  inc.focus();
  await act(() => inc.click());
  expect(input.value).toBe("12");
  expect(inc.disabled).toBe(false);
  expect(inc.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(inc);

  // Stepping down uses host step={2} and host min={8} bound.
  dec.focus();
  await act(() => dec.click());
  expect(input.value).toBe("10");
  expect(inc.hasAttribute("aria-disabled")).toBe(false);
  await act(() => dec.click());
  expect(input.value).toBe("8");
  expect(dec.disabled).toBe(false);
  expect(dec.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(dec);
});

it("preserves synchronous edits and post-reset stepping from max without deferred reset overwrite", async () => {
  let api!: ReturnType<typeof useNumberField>;
  function Example() {
    const count = useNumberField({
      name: "count",
      min: 0,
      max: 5,
      step: 1,
      defaultValue: 2,
    });
    api = count;
    return (
      <form>
        <input aria-label="Count" mix={count.input()} />
        <button data-more="" mix={count.increment()}>
          More
        </button>
        <span data-value="">{count.value ?? "empty"}</span>
      </form>
    );
  }
  const { host } = await mount(<Example />);
  const form = host.querySelector("form")!;
  const input = host.querySelector("input")!;
  const more = host.querySelector<HTMLButtonElement>("[data-more]")!;
  const output = host.querySelector("[data-value]")!;

  // 1. Synchronous setValue(3) immediately after form.reset() is preserved.
  await act(() => {
    input.value = "4";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(output.textContent).toBe("4");
  await act(() => {
    form.reset();
    api.setValue(3);
  });
  expect(input.value).toBe("3");
  expect(output.textContent).toBe("3");

  // 2. Same value as pre-reset (3) set synchronously after form.reset() is preserved.
  await act(() => {
    form.reset();
    api.setValue(3);
  });
  expect(input.value).toBe("3");
  expect(output.textContent).toBe("3");

  // 3. Stepping up synchronously after form.reset() even when previously at max (aria-disabled).
  await act(() => api.setValue(5));
  expect(more.getAttribute("aria-disabled")).toBe("true");
  await act(() => {
    form.reset();
    // Native form.reset() resets input.value to defaultValue ("2") before microtask runs.
    input.value = "2";
    more.click();
  });
  expect(input.value).toBe("3");
  expect(output.textContent).toBe("3");
  expect(more.hasAttribute("aria-disabled")).toBe(false);
});

it("flushes pending resets before synchronous setValue/edit and updates DOM value immediately", async () => {
  const changes: (number | null)[] = [];
  let cancelNext = false;
  let api!: ReturnType<typeof useNumberField>;
  function Example() {
    const count = useNumberField({
      name: "count",
      min: 0,
      max: 1,
      step: 0.1,
      defaultValue: 0.2,
      onValueChange: (value, details) => {
        changes.push(value);
        if (cancelNext) details.cancel();
      },
    });
    api = count;
    return (
      <form>
        <input aria-label="Count" mix={count.input()} />
        <output>{count.value ?? "empty"}</output>
      </form>
    );
  }
  const { host } = await mount(<Example />);
  const form = host.querySelector("form")!;
  const input = host.querySelector("input")!;

  await act(() => api.setValue(0.8));
  expect(input.value).toBe("0.8");
  changes.length = 0;

  // Synchronous form.reset() + setValue(0.3) updates input.value immediately (before async render).
  await act(() => {
    form.reset();
    api.setValue(0.3);
    expect(input.value).toBe("0.3");
    expect(changes).toEqual([0.3]);
  });
  expect(input.value).toBe("0.3");
  expect(host.querySelector("output")!.textContent).toBe("0.3");

  // Synchronous form.reset() + setValue(0.3) back to pre-reset value still notifies change from 0.2 -> 0.3.
  changes.length = 0;
  await act(() => {
    form.reset();
    api.setValue(0.3);
  });
  expect(changes).toEqual([0.3]);
  expect(input.value).toBe("0.3");

  // Synchronous form.reset() + canceled input edit reverts to post-reset 0.2, not pre-reset 0.3.
  changes.length = 0;
  cancelNext = true;
  await act(() => {
    form.reset();
    input.value = "0.9";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(changes).toEqual([0.9]);
  expect(input.value).toBe("0.2");
  expect(host.querySelector("output")!.textContent).toBe("0.2");
});

it.each([
  ["999", 20],
  ["-5", 0],
  ["2.5", 3],
  ["", null],
] as const)(
  "commits %s without interrupting editing",
  async (text, expected) => {
    const { host } = await mount(
      <NumberField min={0} max={20}>
        {(field) => (
          <>
            <input aria-label="Amount" mix={field.input()} />
            <output>{field.value ?? "empty"}</output>
          </>
        )}
      </NumberField>,
    );
    const node = host.querySelector("input")!;
    node.focus();
    await act(() => {
      node.value = text;
      node.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(node.value).toBe(text);
    await act(() => node.blur());
    expect(node.value).toBe(String(expected ?? ""));
    expect(host.querySelector("output")!.textContent).toBe(
      String(expected ?? "empty"),
    );
  },
);

it("uses the host step base, custom page size and live bounds, leaving opt-outs alone", async () => {
  const { host } = await mount(
    <>
      <NumberField step={2} largeStep={0.4}>
        {(field) => (
          <input
            aria-label="Amount"
            min={0.1}
            max={1.1}
            step={0.2}
            mix={field.input()}
          />
        )}
      </NumberField>
      <NumberField min={0} max={1} allowOutOfRange snapOnStep={false}>
        {(field) => <input aria-label="Raw" mix={field.input()} />}
      </NumberField>
    </>,
  );
  const [node, raw] = host.querySelectorAll("input");
  for (const input of [node, raw]) {
    input.focus();
    await act(() => {
      input.value = input === node ? "0.6" : "2.5";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  expect(raw.value).toBe("2.5");
  expect(node.value).toBe("0.7");
  for (const [key, expected] of [
    ["Home", "0.1"],
    ["PageUp", "0.5"],
    ["End", "1.1"],
    ["PageDown", "0.7"],
  ]) {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    });
    await act(() => node.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(node.value).toBe(expected);
  }
});

it.each([
  "pointerup",
  "pointercancel",
  "pointerleave",
  "blur",
  "disabled",
  "unmount",
])("stops repeated steps on %s", async (reason) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const values: (number | null)[] = [];
  function Counter({ disabled = false }: { disabled?: boolean }) {
    const count = useNumberField({
      defaultValue: 4,
      disabled,
      onValueChange: (value) => values.push(value),
    });
    return (
      <>
        <input aria-label="Count" mix={count.input()} />
        <button mix={count.decrement()}>Less</button>
      </>
    );
  }
  const { host, root } = await mount(<Counter />);
  const button = host.querySelector("button")!;
  await act(() =>
    button.dispatchEvent(
      new PointerEvent("pointerdown", { button: 0, bubbles: true }),
    ),
  );
  await act(() => {
    vi.advanceTimersByTime(399);
  });
  expect(values).toEqual([]);
  await act(() => {
    vi.advanceTimersByTime(61);
  });
  expect(values).toEqual([3, 2]);
  await act(() => {
    if (reason === "unmount") root.render(null);
    else if (reason === "disabled") root.render(<Counter disabled />);
    else button.dispatchEvent(new PointerEvent(reason, { bubbles: true }));
  });
  await act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(values).toEqual([3, 2]);
});

it("keeps native steps based on the default value across change and blur", async () => {
  const { host } = await mount(
    <NumberField defaultValue={7} step={5}>
      {(field) => (
        <>
          <input aria-label="Offset" mix={field.input()} />
          <button mix={field.increment()}>More</button>
        </>
      )}
    </NumberField>,
  );
  const input = host.querySelector("input")!;
  expect(input.value).toBe("7");
  input.focus();
  await act(() => host.querySelector("button")!.click());
  await act(() => input.blur());
  expect(input.value).toBe("12");
  input.focus();
  await act(() => {
    input.stepUp();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(input.value).toBe("17");
});

it.each([
  ["999", 20],
  ["2.5", 3],
  ["5.1", 5],
] as const)(
  "normalizes controlled %s before same-task blur validation",
  async (text, expected) => {
    const changes: (number | null)[] = [];
    const validated: string[] = [];
    function Example() {
      const [value, setValue] = useState<number | null>(5);
      const field = useField({
        validationMode: "onBlur",
        validate: (value) => {
          validated.push(value);
          return null;
        },
      });
      const count = useNumberField({
        value,
        min: 0,
        max: 20,
        step: 1,
        onValueChange: (next) => {
          changes.push(next);
          setValue(next);
        },
      });
      return (
        <input aria-label="Count" mix={[field.control(), count.input()]} />
      );
    }
    const { host } = await mount(<Example />);
    const input = host.querySelector("input")!;
    await act(() => {
      input.focus();
      input.blur();
    });
    expect(changes).toEqual([]);
    expect(input.value).toBe("5");
    await act(() => {
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.blur();
    });
    expect(changes).toEqual([Number(text), expected]);
    expect(input.value).toBe(String(expected));
    expect(validated).toEqual(["5", String(expected)]);
  },
);

it("leaves untouched controlled numbers alone, including after a refused edit", async () => {
  const changes = vi.fn();
  const { host } = await mount(
    <>
      <NumberField value={9.99} onValueChange={changes}>
        {(field) => <input aria-label="Amount" mix={field.input()} />}
      </NumberField>
      <NumberField value={99} max={20} onValueChange={changes}>
        {(field) => <input aria-label="Overflow" mix={field.input()} />}
      </NumberField>
    </>,
  );
  const [amount, overflow] = host.querySelectorAll("input");
  await act(() => {
    amount.focus();
    overflow.focus();
    overflow.blur();
  });
  expect(amount.value).toBe("9.99");
  expect(overflow.value).toBe("99");
  expect(changes).not.toHaveBeenCalled();
  overflow.focus();
  await act(() => {
    overflow.value = "8";
    overflow.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(() => overflow.blur());
  expect(changes).toHaveBeenCalledTimes(1);
  expect(overflow.value).toBe("99");
});
