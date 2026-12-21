// @vitest-environment happy-dom
import { createElement as h } from "@bgub/fig";
import { afterEach, expect, it } from "vitest";
import { act } from "./act.ts";
import { createRoot, type FigRoot, flushSync } from "./index.ts";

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

it("range input with max set after value keeps value", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(
      h("input", {
        type: "range",
        value: "150",
        min: "0",
        max: "200",
      }),
    ),
  );
  expect((container.firstChild as HTMLInputElement).value).toBe("150");
});

it("range input with value prop before min/max in prop order", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(
      h("input", {
        value: "150",
        type: "range",
        max: "200",
        min: "0",
      } as never),
    ),
  );
  expect((container.firstChild as HTMLInputElement).value).toBe("150");
});

it("applies a new range maximum before updating the value", async () => {
  const { container, root } = mount();
  const range = (value: string, max: string) =>
    h("input", { type: "range", value, max });
  await act(() => root.render(range("50", "100")));
  const input = container.firstChild as HTMLInputElement;
  await act(() => root.render(range("150", "200")));
  expect(input.value).toBe("150");
});

it("applies range constraints before the initial default value", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(h("input", { type: "range", defaultValue: "150", max: "200" })),
  );
  expect((container.firstChild as HTMLInputElement).value).toBe("150");
});

it("keeps a fractional value when switching from range to number with step", async () => {
  const { container, root } = mount();
  await act(() =>
    root.render(h("input", { value: "1", type: "range", max: "10" })),
  );
  const input = container.firstChild as HTMLInputElement;
  await act(() =>
    root.render(h("input", { value: "12.5", type: "number", step: "0.5" })),
  );
  expect(input.value).toBe("12.5");
  expect(input.step).toBe("0.5");
});
