// @vitest-environment happy-dom
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { expect, it } from "vitest";
import { NumberField } from "./number-field.tsx";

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
    expect(host.querySelector("button")!.disabled).toBe(true);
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
