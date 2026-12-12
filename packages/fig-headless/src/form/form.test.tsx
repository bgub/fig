// @vitest-environment happy-dom
import type { FigNode } from "@bgub/fig";
import { createRoot } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { expect, it, vi, onTestFinished } from "vitest";
import { useField, type FieldOptions } from "../field/field.tsx";
import { useForm, type FormOptions } from "./form.tsx";

async function setup(options: FieldOptions, formOptions: FormOptions) {
  function Example(): FigNode {
    const field = useField(options);
    const form = useForm({ ...formOptions, fields: [field] });
    return (
      <form mix={form.root()}>
        <label mix={field.label()}>Name</label>
        <input name="name" mix={field.control()} />
        {field.invalid && <p mix={field.error()}>{field.validationMessage}</p>}
        <output>{form.validationMessage}</output>
        <button disabled={form.submitting}>Save</button>
      </form>
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(() => root.unmount());
    container.remove();
  });
  await act(() => root.render(<Example />));
  const form = container.querySelector("form")!;
  const input = form.querySelector("input")!;
  const edit = (value: string) =>
    act(() => {
      input.value = value;
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );
  return { form, input, edit, submit };
}

it("validates in field order before form checks and submission", async () => {
  const save = vi.fn();
  const validate = vi.fn((value: string) =>
    value === "taken" ? "Already used" : null,
  );
  const view = await setup(
    { required: true, validate },
    {
      validate: (data) => (data.get("name") === "team" ? "Reserved" : null),
      onSubmit: save,
    },
  );
  await view.submit();
  expect(validate).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(view.input);
  expect(view.input.getAttribute("aria-invalid")).toBe("true");
  await view.edit("taken");
  await view.submit();
  const error = view.form.querySelector("p")!;
  expect(error.textContent).toBe("Already used");
  expect(view.input.getAttribute("aria-describedby")).toBe(error.id);
  await view.edit("team");
  await view.submit();
  expect(view.form.querySelector("output")!.textContent).toBe("Reserved");
  expect(save).not.toHaveBeenCalled();
  await view.edit("ok");
  await view.submit();
  expect(save.mock.calls[0]?.[0].get("name")).toBe("ok");
});

it("discards superseded validation and clears blur errors on reset", async () => {
  let resolve!: (message: string) => void;
  let signal!: AbortSignal;
  const view = await setup(
    {
      validationMode: "onBlur",
      validate(value, _, lifetime) {
        if (value === "old") {
          signal = lifetime;
          return new Promise<string>((done) => {
            resolve = done;
          });
        }
        return "Current error";
      },
    },
    { onSubmit: vi.fn() },
  );
  await view.edit("old");
  await view.submit();
  await view.edit("new");
  expect(signal.aborted).toBe(true);
  await act(() => {
    view.input.focus();
    view.input.blur();
  });
  await act(() => resolve("Stale error"));
  expect(view.form.querySelector("p")!.textContent).toBe("Current error");
  await act(() => view.form.reset());
  expect(view.form.querySelector("p")).toBeNull();
});

it("checks changes immediately and prevents a stale form approval from submitting", async () => {
  const save = vi.fn();
  let finish!: (message: null) => void;
  let pending!: AbortSignal;
  const view = await setup(
    {
      validationMode: "onChange",
      validate: (value) => (value.length < 3 ? "Too short" : null),
    },
    {
      validate: (_, signal) => {
        pending = signal;
        return new Promise<null>((resolve) => {
          finish = resolve;
        });
      },
      onSubmit: save,
    },
  );
  await view.edit("x");
  expect(view.form.querySelector("p")?.textContent).toBe("Too short");
  await view.edit("valid");
  expect(view.form.querySelector("p")).toBeNull();
  await view.submit();
  await view.edit("changed");
  expect(pending.aborted).toBe(true);
  await act(() => finish(null));
  expect(save).not.toHaveBeenCalled();
  expect(view.form.querySelector("button")!.disabled).toBe(false);
});
