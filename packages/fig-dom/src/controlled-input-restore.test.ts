// @vitest-environment happy-dom
import { createElement as h, useState } from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync, on } from "./index.ts";

const roots: FigRoot[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  document.body.replaceChildren();
});
function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}
function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("a controlled input whose handler ignores input reverts to its value", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(h("input", { value: "a", mix: on("input", () => {}) })),
  );
  const input = container.querySelector("input")!;
  await act(() => type(input, "ab"));
  expect(input.value).toBe("a");
});

it("restores once, after the last of several edits in one task", async () => {
  const { container, root } = mount();
  await act(() => root.render(h("input", { value: "a" })));
  const input = container.querySelector("input")!;
  const seen: string[] = [];
  type(input, "ab");
  // Queued between the two restorations: the first one must be skipped.
  queueMicrotask(() => seen.push(input.value));
  type(input, "abc");
  await Promise.resolve();
  expect(seen).toEqual(["abc"]);
  expect(input.value).toBe("a");
});

it("skips the earlier restoration when one event object is dispatched twice", async () => {
  const { container, root } = mount();
  await act(() => root.render(h("input", { value: "a" })));
  const input = container.querySelector("input")!;
  const event = new Event("input", { bubbles: true });
  const seen: string[] = [];
  input.value = "ab";
  input.dispatchEvent(event);
  queueMicrotask(() => seen.push(input.value));
  input.value = "abc";
  input.dispatchEvent(event);
  await Promise.resolve();
  expect(seen).toEqual(["abc"]);
  expect(input.value).toBe("a");
});

it("leaves an input alone once its handler removes it", async () => {
  function App() {
    const [shown, setShown] = useState(true);
    return shown
      ? h("input", { value: "a", mix: on("input", () => setShown(false)) })
      : null;
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  const input = container.querySelector("input")!;
  await act(() => type(input, "ab"));
  expect(container.querySelector("input")).toBe(null);
  expect(input.value).toBe("ab");
});

it("a controlled textarea reverts", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(h("textarea", { value: "a", mix: on("input", () => {}) })),
  );
  const ta = container.querySelector("textarea")!;
  await act(() => type(ta, "ab"));
  expect(ta.value).toBe("a");
});

it("a controlled checkbox reverts when not updated", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(
      h("input", {
        type: "checkbox",
        checked: false,
        mix: on("click", () => {}),
      }),
    ),
  );
  const box = container.querySelector("input")!;
  await act(() => box.click());
  expect(box.checked).toBe(false);
});

it("restores both radios when the group ignores a change", async () => {
  const { container, root } = mount();
  const seen: boolean[] = [];
  await act(() =>
    root.render(
      h(
        "div",
        {
          mix: on("change", (event) => {
            seen.push((event.target as HTMLInputElement).checked);
          }),
        },
        h("input", { type: "radio", name: "r", checked: true }),
        h("input", { type: "radio", name: "r", checked: false }),
      ),
    ),
  );
  const [a, b] = container.querySelectorAll("input");
  await act(() => b.click());
  expect(seen).toEqual([true]);
  expect([a.checked, b.checked]).toEqual([true, false]);
});

it("restores only radios with the same form owner", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render([
      h(
        "form",
        { key: "first" },
        h("input", { type: "radio", name: "r", checked: true }),
        h("input", { type: "radio", name: "r", checked: false }),
      ),
      h(
        "form",
        { key: "second" },
        h("input", { type: "radio", name: "r", checked: false }),
      ),
    ]),
  );
  const [a, b, other] = container.querySelectorAll("input");
  other.checked = true;
  await act(() => b.click());
  expect([a.checked, b.checked, other.checked]).toEqual([true, false, true]);
});

it("keeps edits accepted by an input handler", async () => {
  function App() {
    const [value, setValue] = useState("a");
    return h("input", {
      value,
      mix: on("input", (event) =>
        setValue((event.target as HTMLInputElement).value),
      ),
    });
  }
  const { container, root } = mount();
  await act(() => root.render(h(App, null)));
  const input = container.querySelector("input")!;
  input.focus();
  await act(() => {
    input.value = "abc";
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.value).toBe("abc");
  expect(input.selectionStart).toBe(2);
});

it("reverts controlled single and multiple select elements on ignored change", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render([
      h(
        "select",
        { key: "single", value: "a", mix: on("change", () => {}) },
        h("option", { value: "a" }, "A"),
        h("option", { value: "b" }, "B"),
      ),
      h(
        "select",
        {
          key: "multi",
          multiple: true,
          value: ["a"],
          mix: on("change", () => {}),
        },
        h("option", { value: "a" }, "A"),
        h("option", { value: "b" }, "B"),
      ),
    ]),
  );
  const [single, multi] = container.querySelectorAll("select");
  expect(single.value).toBe("a");
  await act(() => {
    single.value = "b";
    single.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(single.value).toBe("a");

  const [optA, optB] = multi.querySelectorAll("option");
  expect([optA.selected, optB.selected]).toEqual([true, false]);
  await act(() => {
    optA.selected = false;
    optB.selected = true;
    multi.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect([optA.selected, optB.selected]).toEqual([true, false]);
});

it("keeps a controlled radio checked when an uncontrolled same-name peer is clicked", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(
      h(
        "form",
        null,
        h("input", { type: "radio", name: "g", checked: true }),
        h("input", { type: "radio", name: "g" }),
      ),
    ),
  );
  const [controlled, uncontrolled] = container.querySelectorAll("input");
  expect([controlled.checked, uncontrolled.checked]).toEqual([true, false]);
  await act(() => uncontrolled.click());
  expect([controlled.checked, uncontrolled.checked]).toEqual([true, false]);
});

it("routes uncaught render errors from controlled input handlers through onUncaughtError and still restores sibling roots", async () => {
  const caught: unknown[] = [];
  const container1 = document.createElement("div");
  const container2 = document.createElement("div");
  document.body.append(container1, container2);
  const root1 = createRoot(container1, {
    onUncaughtError(error) {
      caught.push(error);
    },
  });
  const root2 = createRoot(container2);
  roots.push(root1, root2);

  function ThrowingControl() {
    const [broken, setBroken] = useState(false);
    if (broken) throw new Error("boom-from-input");
    return h("input", {
      value: "ok",
      mix: on("input", () => setBroken(true)),
    });
  }

  await act(() => {
    root1.render(h(ThrowingControl, null));
    root2.render(h("input", { value: "safe", mix: on("input", () => {}) }));
  });

  const input1 = container1.querySelector("input")!;
  const input2 = container2.querySelector("input")!;

  type(input1, "trigger");
  type(input2, "corrupted");
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(caught).toHaveLength(1);
  expect((caught[0] as Error).message).toBe("boom-from-input");
  expect(input2.value).toBe("safe");
});
