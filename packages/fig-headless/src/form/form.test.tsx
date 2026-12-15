// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot, on } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { expect, it, vi, onTestFinished } from "vitest";
import { useCombobox } from "../combobox/combobox.tsx";
import { useField, type FieldOptions } from "../field/field.tsx";
import { useNumberField } from "../number-field/number-field.tsx";
import { useSelect } from "../select/select.tsx";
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

it("does not accumulate capture input listeners across re-renders", async () => {
  let rerender = () => {};
  const addSpy = vi.spyOn(HTMLFormElement.prototype, "addEventListener");
  onTestFinished(() => addSpy.mockRestore());
  function Example(): FigNode {
    const [count, setCount] = useState(0);
    rerender = () => setCount((n) => n + 1);
    const form = useForm({ onSubmit: vi.fn() });
    return (
      <form data-count={count} mix={form.root()}>
        <input aria-label="Name" name="name" />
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
  const initialCaptureAdds = addSpy.mock.calls.filter(
    ([type, , options]) =>
      type === "input" &&
      (options === true ||
        (typeof options === "object" && options?.capture === true)),
  ).length;
  for (let i = 0; i < 15; i++) await act(rerender);
  const finalCaptureAdds = addSpy.mock.calls.filter(
    ([type, , options]) =>
      type === "input" &&
      (options === true ||
        (typeof options === "object" && options?.capture === true)),
  ).length;
  // Dev strict double-bind runs once on initial mount; re-renders add zero listeners.
  expect(finalCaptureAdds).toBe(initialCaptureAdds);
  expect(initialCaptureAdds).toBeLessThanOrEqual(2);
});

it("skips validation when submitter has formnovalidate", async () => {
  const save = vi.fn();
  const fieldValidate = vi.fn(() => "Field error");
  const formValidate = vi.fn(() => "Form error");
  function Example(): FigNode {
    const field = useField({ required: true, validate: fieldValidate });
    const form = useForm({
      fields: [field],
      validate: formValidate,
      onSubmit: save,
    });
    return (
      <form mix={form.root()}>
        <label mix={field.label()}>Name</label>
        <input name="name" mix={field.control()} />
        <button type="submit" name="intent" value="draft" formnovalidate>
          Save draft
        </button>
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
  const draft = container.querySelector<HTMLButtonElement>("button")!;
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: draft,
      }),
    ),
  );
  expect(fieldValidate).not.toHaveBeenCalled();
  expect(formValidate).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledOnce();
});

it("does not let a stale reset microtask abort a synchronous submit", async () => {
  const save = vi.fn();
  const view = await setup({}, { onSubmit: save });
  await view.edit("hello");
  await act(() => {
    view.form.reset();
    view.form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(save).toHaveBeenCalledOnce();
});

it("cancels in-flight sibling field validation when another field receives input", async () => {
  let resolveA!: (message: string | null) => void;
  let signalA!: AbortSignal;
  const save = vi.fn();
  function Example(): FigNode {
    const fieldA = useField({
      validate: (_, __, signal) => {
        signalA = signal;
        return new Promise<string | null>((resolve) => {
          resolveA = resolve;
        });
      },
    });
    const fieldB = useField();
    const form = useForm({
      fields: [fieldA, fieldB],
      onSubmit: save,
    });
    return (
      <form mix={form.root()}>
        <label mix={fieldA.label()}>A</label>
        <input data-a="" name="a" mix={fieldA.control()} />
        <span data-validating="">{String(fieldA.validating)}</span>
        {fieldA.invalid && (
          <p data-error-a="" mix={fieldA.error()}>
            {fieldA.validationMessage}
          </p>
        )}
        <label mix={fieldB.label()}>B</label>
        <input data-b="" name="b" mix={fieldB.control()} />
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
  const inputB = container.querySelector<HTMLInputElement>("[data-b]")!;

  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "true",
  );
  expect(signalA.aborted).toBe(false);

  await act(() => {
    inputB.value = "edited";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(signalA.aborted).toBe(true);
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "false",
  );

  await act(() => resolveA("Stale A error"));
  expect(container.querySelector("[data-error-a]")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("focuses first failing field in order, respects reportValidity fallback, captures submitter, handles non-native invalid fields, and reports onSubmit errors", async () => {
  const save = vi.fn<FormOptions["onSubmit"]>();
  let setNonNativeInvalid = (_next: boolean) => {};
  function Example(): FigNode {
    const [customInvalid, setCustomInvalid] = useState(true);
    setNonNativeInvalid = setCustomInvalid;
    const first = useField({ required: true });
    const custom = useField({ invalid: customInvalid });
    const form = useForm({
      fields: [first, custom],
      onSubmit: save,
    });
    return (
      <form mix={form.root()}>
        <label mix={first.label()}>First</label>
        <input data-first="" name="first" mix={first.control()} />
        <label mix={custom.label()}>Choice</label>
        <button type="button" data-custom="" mix={custom.control()}>
          Pick
        </button>
        <input data-unregistered="" aria-label="Extra" name="extra" required />
        <output>{form.validationMessage}</output>
        <button
          type="submit"
          data-submit=""
          name="action"
          value="publish"
          disabled={form.submitting}
        >
          Publish
        </button>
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
  const firstInput = container.querySelector<HTMLInputElement>("[data-first]")!;
  const customButton =
    container.querySelector<HTMLButtonElement>("[data-custom]")!;
  const extraInput = container.querySelector<HTMLInputElement>(
    "[data-unregistered]",
  )!;
  const submitButton =
    container.querySelector<HTMLButtonElement>("[data-submit]")!;
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", {
          bubbles: true,
          cancelable: true,
          submitter: submitButton,
        }),
      ),
    );

  // First field fails and gets focus.
  await submit();
  expect(document.activeElement).toBe(firstInput);
  expect(save).not.toHaveBeenCalled();

  // First valid -> non-native invalid field fails and gets focus.
  await act(() => {
    firstInput.value = "ok";
    firstInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await submit();
  expect(document.activeElement).toBe(customButton);
  expect(save).not.toHaveBeenCalled();

  // Both registered fields valid -> unregistered required input triggers form.reportValidity().
  await act(() => setNonNativeInvalid(false));
  const reportSpy = vi.spyOn(form, "reportValidity");
  await submit();
  expect(reportSpy).toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();

  // Fill unregistered input -> submitter is captured before button disables, and thrown error surfaces.
  extraInput.value = "filled";
  save.mockImplementationOnce(() => {
    throw new Error("Server unavailable");
  });
  await submit();
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("first")).toBe("ok");
  expect(save.mock.calls[0]?.[0].get("extra")).toBe("filled");
  expect(save.mock.calls[0]?.[0].get("action")).toBe("publish");
  expect(container.querySelector("output")!.textContent).toBe(
    "Server unavailable",
  );
  expect(submitButton.disabled).toBe(false);
});

it("evaluates Field input handling after composed NumberField cancels or refuses edits and respects preventDefault", async () => {
  let preventInput = false;
  function Composed(): FigNode {
    const field = useField({
      validationMode: "onChange",
      validate: (value) => (value === "99" ? "Too big" : null),
    });
    const count = useNumberField({
      defaultValue: 2,
      onValueChange: (value, details) => {
        if (value === 99) details.cancel();
      },
    });
    const controlledField = useField({
      validationMode: "onChange",
      validate: (value) => (value === "99" ? "Too big" : null),
    });
    const controlledCount = useNumberField({ value: 2 });
    const submitField = useField({
      validationMode: "onSubmit",
      validate: (value) => (value === "2" ? "Must change" : null),
    });
    const submitCount = useNumberField({
      defaultValue: 2,
      onValueChange: (value, details) => {
        if (value === 99) details.cancel();
      },
    });
    const form = useForm({ fields: [submitField], onSubmit: vi.fn() });
    return (
      <form mix={form.root()}>
        <label mix={field.label()}>Canceled</label>
        <input data-cancel="" mix={[field.control(), count.input()]} />
        {field.invalid && <p data-err-cancel="">{field.validationMessage}</p>}

        <label mix={controlledField.label()}>Controlled</label>
        <input
          data-controlled=""
          mix={[controlledField.control(), controlledCount.input()]}
        />
        {controlledField.invalid && (
          <p data-err-controlled="">{controlledField.validationMessage}</p>
        )}

        <label mix={submitField.label()}>Submit</label>
        <input
          data-submit-input=""
          mix={[
            on("input", (event) => {
              if (preventInput) event.preventDefault();
            }),
            submitField.control(),
            submitCount.input(),
          ]}
        />
        {submitField.invalid && (
          <p data-err-submit="">{submitField.validationMessage}</p>
        )}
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
  await act(() => root.render(<Composed />));

  const cancelInput =
    container.querySelector<HTMLInputElement>("[data-cancel]")!;
  await act(() => {
    cancelInput.value = "99";
    cancelInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(cancelInput.value).toBe("2");
  expect(container.querySelector("[data-err-cancel]")).toBeNull();

  const controlledInput =
    container.querySelector<HTMLInputElement>("[data-controlled]")!;
  await act(() => {
    controlledInput.value = "99";
    controlledInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(controlledInput.value).toBe("2");
  expect(container.querySelector("[data-err-controlled]")).toBeNull();

  // In onSubmit mode, establish error, then verify canceled/prevented input does NOT clear it.
  const form = container.querySelector("form")!;
  const submitInput = container.querySelector<HTMLInputElement>(
    "[data-submit-input]",
  )!;
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(container.querySelector("[data-err-submit]")?.textContent).toBe(
    "Must change",
  );

  // Refused edit (99 -> canceled back to 2) keeps error.
  await act(() => {
    submitInput.value = "99";
    submitInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(submitInput.value).toBe("2");
  expect(container.querySelector("[data-err-submit]")?.textContent).toBe(
    "Must change",
  );

  // Prevented input keeps error.
  preventInput = true;
  await act(() => {
    submitInput.value = "5";
    submitInput.dispatchEvent(
      new InputEvent("input", { bubbles: true, cancelable: true }),
    );
  });
  expect(container.querySelector("[data-err-submit]")?.textContent).toBe(
    "Must change",
  );

  // Accepted edit clears error.
  preventInput = false;
  await act(() => {
    submitInput.value = "5";
    submitInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(container.querySelector("[data-err-submit]")).toBeNull();
});

it("resolves superseded submit validation against a newer blur check without stealing focus", async () => {
  const save = vi.fn();
  const resolvers: ((message: string | null) => void)[] = [];
  const signals: AbortSignal[] = [];
  function Example(): FigNode {
    const field = useField({
      validationMode: "onBlur",
      validate: (_, __, signal) => {
        signals.push(signal);
        return new Promise<string | null>((resolve) => {
          resolvers.push(resolve);
        });
      },
    });
    const form = useForm({ fields: [field], onSubmit: save });
    return (
      <div>
        <form mix={form.root()}>
          <label mix={field.label()}>Name</label>
          <input data-name="" name="name" mix={field.control()} />
          {field.invalid && (
            <p data-err="" mix={field.error()}>
              {field.validationMessage}
            </p>
          )}
          <button type="submit">Save</button>
        </form>
        <button type="button" data-outside="">
          Outside
        </button>
      </div>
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
  const input = container.querySelector<HTMLInputElement>("[data-name]")!;
  const outside = container.querySelector<HTMLButtonElement>("[data-outside]")!;

  // Start submit validation while focused on input.
  await act(() => {
    input.value = "alice";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    input.focus();
  });
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(resolvers).toHaveLength(1);
  expect(signals[0]!.aborted).toBe(false);

  // User moves focus away (blurs input) while submit validation is in flight.
  await act(() => {
    outside.focus();
  });
  expect(signals[0]!.aborted).toBe(true);
  expect(resolvers).toHaveLength(2);
  expect(document.activeElement).toBe(outside);
  expect(save).not.toHaveBeenCalled();

  // Even without resolving the aborted first promise, resolving the newer blur check
  // as valid completes submission without stealing focus back to the input.
  await act(() => resolvers[1]!(null));
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("name")).toBe("alice");
  expect(document.activeElement).toBe(outside);

  // Repeat when the newer blur check fails: focus moves to input and onSubmit does not run.
  await act(() => {
    input.focus();
  });
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  await act(() => {
    outside.focus();
  });
  expect(resolvers).toHaveLength(4);
  await act(() => resolvers[3]!("Already taken"));
  expect(save).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(input);
  expect(container.querySelector("[data-err]")!.textContent).toBe(
    "Already taken",
  );
});

it("does not abort an in-flight onSubmit on descendant input events", async () => {
  let finishSubmit!: () => void;
  let failSubmit!: (error: Error) => void;
  let submitSignal!: AbortSignal;
  const save = vi.fn((_data: FormData, signal: AbortSignal) => {
    submitSignal = signal;
    return new Promise<void>((resolve, reject) => {
      finishSubmit = resolve;
      failSubmit = reject;
    });
  });

  const view = await setup({}, { onSubmit: save });
  await view.edit("hello");
  await view.submit();

  expect(save).toHaveBeenCalledOnce();
  expect(submitSignal.aborted).toBe(false);
  expect(view.form.querySelector("button")!.disabled).toBe(true);

  // Typing in an input while onSubmit is pending must NOT abort signal or clear submitting.
  await view.edit("typing next message");
  expect(submitSignal.aborted).toBe(false);
  expect(view.form.querySelector("button")!.disabled).toBe(true);

  // Normal completion still clears submitting.
  await act(() => finishSubmit());
  expect(view.form.querySelector("button")!.disabled).toBe(false);

  // Error handling still runs after typing during an in-flight onSubmit.
  await view.submit();
  expect(submitSignal.aborted).toBe(false);
  expect(view.form.querySelector("button")!.disabled).toBe(true);
  await view.edit("drafting again");
  expect(submitSignal.aborted).toBe(false);
  expect(view.form.querySelector("button")!.disabled).toBe(true);
  await act(() => failSubmit(new Error("Network error")));
  expect(view.form.querySelector("output")!.textContent).toBe("Network error");
  expect(view.form.querySelector("button")!.disabled).toBe(false);

  // A new submit aborts an in-flight onSubmit.
  await view.submit();
  const supersededSubmit = submitSignal;
  expect(supersededSubmit.aborted).toBe(false);
  await view.submit();
  expect(supersededSubmit.aborted).toBe(true);
  expect(submitSignal.aborted).toBe(false);

  // Form reset still aborts an in-flight onSubmit.
  const resetTarget = submitSignal;
  await act(() => view.form.reset());
  expect(resetTarget.aborted).toBe(true);
  expect(view.form.querySelector("button")!.disabled).toBe(false);
});

it("keeps existing error and aria-describedby visible while an async re-check is in flight", async () => {
  let resolve!: (message: string | null) => void;
  let mode: "async" | "sync" = "async";
  let fieldApi!: ReturnType<typeof useField>;
  function Example(): FigNode {
    const field = useField({
      validationMode: "onBlur",
      validate: () => {
        if (mode === "sync") return null;
        return new Promise<string | null>((done) => {
          resolve = done;
        });
      },
    });
    fieldApi = field;
    return (
      <form>
        <label mix={field.label()}>Username</label>
        <input mix={field.control()} />
        <span data-validating="">{String(field.validating)}</span>
        {field.invalid && (
          <p data-error="" mix={field.error()}>
            {field.validationMessage}
          </p>
        )}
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
  const input = container.querySelector("input")!;

  // Initial failing async validation sets the error.
  await act(() => {
    input.dispatchEvent(new FocusEvent("blur"));
  });
  await act(() => resolve("Taken"));
  const errorEl = container.querySelector("[data-error]")!;
  expect(errorEl.textContent).toBe("Taken");
  expect(input.getAttribute("aria-describedby")).toBe(errorEl.id);

  // Starting an async re-check must NOT flicker/clear the prior error or aria-describedby.
  await act(() => {
    input.dispatchEvent(new FocusEvent("blur"));
  });
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "true",
  );
  expect(container.querySelector("[data-error]")?.textContent).toBe("Taken");
  expect(input.getAttribute("aria-describedby")).toBe(errorEl.id);

  // Once settled as valid, the error clears.
  await act(() => resolve(null));
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "false",
  );
  expect(container.querySelector("[data-error]")).toBeNull();
  expect(input.hasAttribute("aria-describedby")).toBe(false);

  // Re-establish an error, then confirm sync passing check clears immediately.
  await act(() => {
    input.dispatchEvent(new FocusEvent("blur"));
  });
  await act(() => resolve("Still taken"));
  expect(container.querySelector("[data-error]")?.textContent).toBe(
    "Still taken",
  );
  mode = "sync";
  await act(() => {
    input.dispatchEvent(new FocusEvent("blur"));
  });
  expect(container.querySelector("[data-error]")).toBeNull();

  // Confirm clearValidation() also clears immediately.
  mode = "async";
  await act(() => {
    input.dispatchEvent(new FocusEvent("blur"));
  });
  await act(() => resolve("Error again"));
  expect(container.querySelector("[data-error]")?.textContent).toBe(
    "Error again",
  );
  await act(() => fieldApi.clearValidation());
  expect(container.querySelector("[data-error]")).toBeNull();
});

it.each(["field-first", "number-first"] as const)(
  "preserves submit and async blur errors across NumberField blur normalization (%s)",
  async (order) => {
    const save = vi.fn();
    const resolvers: ((message: string | null) => void)[] = [];
    function Example(): FigNode {
      const count = useNumberField({ name: "count" });
      const field = useField({
        validationMode: "onBlur",
        validate: () =>
          new Promise<string | null>((resolve) => {
            resolvers.push(resolve);
          }),
      });
      const form = useForm({ fields: [field], onSubmit: save });
      return (
        <div>
          <form mix={form.root()}>
            <label mix={field.label()}>Count</label>
            <input
              data-count=""
              mix={
                order === "field-first"
                  ? [field.control(), count.input()]
                  : [count.input(), field.control()]
              }
            />
            {field.invalid && (
              <p data-err="" mix={field.error()}>
                {field.validationMessage}
              </p>
            )}
            <button type="submit">Save</button>
          </form>
          <button type="button" data-outside="">
            Outside
          </button>
        </div>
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
    const input = container.querySelector<HTMLInputElement>("[data-count]")!;
    const outside =
      container.querySelector<HTMLButtonElement>("[data-outside]")!;

    // Scenario 1a: Submit with "1.00", then blur while pending -> resolves valid -> submits without stealing focus.
    await act(() => {
      input.focus();
      input.value = "1.00";
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    await act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );
    expect(resolvers).toHaveLength(1);
    await act(() => {
      outside.focus();
    });
    expect(input.value).toBe("1");
    expect(resolvers).toHaveLength(2);
    expect(document.activeElement).toBe(outside);
    await act(() => resolvers[1]!(null));
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]?.[0].get("count")).toBe("1.00");
    expect(document.activeElement).toBe(outside);

    // Scenario 1b: Submit with "1.00", then blur while pending -> resolves invalid -> focuses input & shows error.
    await act(() => {
      input.focus();
      input.value = "1.00";
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    await act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );
    await act(() => {
      outside.focus();
    });
    expect(input.value).toBe("1");
    expect(resolvers).toHaveLength(4);
    await act(() => resolvers[3]!("Must be whole"));
    expect(save).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(input);
    expect(container.querySelector("[data-err]")?.textContent).toBe(
      "Must be whole",
    );

    // Scenario 2: Ordinary blur after typing "1.00" with async error displays the error.
    await act(() => {
      input.focus();
      input.value = "2.00";
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    expect(container.querySelector("[data-err]")).toBeNull();
    await act(() => {
      outside.focus();
    });
    expect(input.value).toBe("2");
    expect(resolvers).toHaveLength(5);
    await act(() => resolvers[4]!("Blur error"));
    expect(container.querySelector("[data-err]")?.textContent).toBe(
      "Blur error",
    );
  },
);

it("cancels in-flight validation and clears idle messages on Select and Combobox changes without aborting onSubmit", async () => {
  let resolveValidate!: (message: string | null) => void;
  let validateSignal!: AbortSignal;
  let finishSubmit!: () => void;
  let submitSignal!: AbortSignal;
  let validateMode: "pending" | "error" | "pass" = "pending";
  let submitMode: "sync" | "pending" = "sync";
  const save = vi.fn((data: FormData, signal: AbortSignal) => {
    submitSignal = signal;
    if (submitMode === "pending") {
      return new Promise<void>((resolve) => {
        finishSubmit = resolve;
      });
    }
    return undefined;
  });
  const inputEvents = vi.fn();

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["a"],
      defaultOpen: true,
    });
    const singleSelect = useSelect<string>({
      name: "kind",
      defaultValue: "x",
      defaultOpen: true,
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: ["t1"],
      defaultOpen: true,
    });
    const comboField = useField({
      validate: (value) => (value === "bad" ? "Bad query" : null),
    });
    const form = useForm({
      fields: [comboField],
      validate: (_data, signal) => {
        validateSignal = signal;
        if (validateMode === "error") return "Form error";
        if (validateMode === "pass") return null;
        return new Promise<string | null>((resolve) => {
          resolveValidate = resolve;
        });
      },
      onSubmit: save,
    });
    return (
      <form mix={form.root()}>
        <button type="button" aria-label="Fruit" mix={select.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={select.popup()}>
          <div data-select-a="" mix={select.option("a")}>
            A
          </div>
          <div data-select-b="" mix={select.option("b")}>
            B
          </div>
        </div>
        {select.value.map((item) => (
          <input key={item} mix={select.hiddenInput(item)} />
        ))}
        <button
          type="button"
          data-remove-select-a=""
          mix={on("click", () => select.remove("a"))}
        >
          Remove A
        </button>

        <button type="button" aria-label="Kind" mix={singleSelect.trigger()}>
          Kind
        </button>
        <div aria-label="Kind" mix={singleSelect.popup()}>
          <div data-kind-x="" mix={singleSelect.option("x")}>
            X
          </div>
          <div data-kind-y="" mix={singleSelect.option("y")}>
            Y
          </div>
        </div>
        <input mix={singleSelect.hiddenInput()} />

        <label mix={comboField.label()}>Tags</label>
        <input
          data-combo-input=""
          mix={[on("input", inputEvents), comboField.control(), combo.input()]}
        />
        <div mix={combo.popup()}>
          <div data-combo-t1="" mix={combo.option("t1")}>
            t1
          </div>
          <div data-combo-t2="" mix={combo.option("t2")}>
            t2
          </div>
        </div>
        {combo.value.map((item) => (
          <input key={item} mix={combo.hiddenInput(item)} />
        ))}
        <button
          type="button"
          data-remove-combo-t1=""
          mix={on("click", () => combo.remove("t1"))}
        >
          Remove t1
        </button>

        <output>{form.validationMessage}</output>
        <button type="submit" disabled={form.submitting}>
          Save
        </button>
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
  const submitBtn = container.querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  )!;
  const output = container.querySelector("output")!;
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );
  const click = (selector: string) =>
    act(() =>
      container
        .querySelector<HTMLElement>(selector)!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
    );

  // 1. Toggling multi-Select during async form validation cancels validation so stale ["a"] is never submitted.
  await submit();
  expect(validateSignal.aborted).toBe(false);
  expect(submitBtn.disabled).toBe(true);
  await click("[data-select-b]");
  expect(validateSignal.aborted).toBe(true);
  expect(submitBtn.disabled).toBe(false);
  await act(() => resolveValidate(null));
  expect(save).not.toHaveBeenCalled();

  // 2. Toggling multi-Combobox during async form validation cancels validation without firing input on the textbox.
  await submit();
  expect(validateSignal.aborted).toBe(false);
  await click("[data-combo-t2]");
  expect(validateSignal.aborted).toBe(true);
  expect(inputEvents).not.toHaveBeenCalled();
  await act(() => resolveValidate(null));
  expect(save).not.toHaveBeenCalled();

  // 3. Single-Select change during async validation cancels validation.
  await submit();
  expect(validateSignal.aborted).toBe(false);
  await click("[data-kind-y]");
  expect(validateSignal.aborted).toBe(true);
  await act(() => resolveValidate(null));
  expect(save).not.toHaveBeenCalled();

  // 4. remove() on Select and Combobox cancels in-flight validation too.
  await submit();
  await click("[data-remove-select-a]");
  expect(validateSignal.aborted).toBe(true);
  await act(() => resolveValidate(null));
  expect(save).not.toHaveBeenCalled();

  await submit();
  await click("[data-remove-combo-t1]");
  expect(validateSignal.aborted).toBe(true);
  await act(() => resolveValidate(null));
  expect(save).not.toHaveBeenCalled();

  // 4b. Single-Combobox option selection cancels in-flight validation too.
  let singleComboSignal!: AbortSignal;
  let resolveSingleCombo!: (message: string | null) => void;
  const singleComboSave = vi.fn();
  function SingleComboForm(): FigNode {
    const combo = useCombobox<string>({
      name: "single",
      defaultValue: "one",
      defaultOpen: true,
    });
    const form = useForm({
      validate: (_data, signal) => {
        singleComboSignal = signal;
        return new Promise<string | null>((resolve) => {
          resolveSingleCombo = resolve;
        });
      },
      onSubmit: singleComboSave,
    });
    return (
      <form mix={form.root()}>
        <input aria-label="Single" mix={combo.input()} />
        <div mix={combo.popup()}>
          <div data-sc-one="" mix={combo.option("one")}>
            One
          </div>
          <div data-sc-two="" mix={combo.option("two")}>
            Two
          </div>
        </div>
        <input mix={combo.hiddenInput()} />
      </form>
    );
  }
  const scContainer = document.createElement("div");
  document.body.append(scContainer);
  const scRoot = createRoot(scContainer);
  onTestFinished(async () => {
    await act(() => scRoot.unmount());
    scContainer.remove();
  });
  await act(() => scRoot.render(<SingleComboForm />));
  const scForm = scContainer.querySelector("form")!;
  await act(() =>
    scForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(singleComboSignal.aborted).toBe(false);
  await act(() =>
    scContainer
      .querySelector<HTMLElement>("[data-sc-two]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(singleComboSignal.aborted).toBe(true);
  await act(() => resolveSingleCombo(null));
  expect(singleComboSave).not.toHaveBeenCalled();

  // 5. Idle form-level validationMessage clears when Select or Combobox changes.
  validateMode = "error";
  await submit();
  expect(output.textContent).toBe("Form error");
  await click("[data-select-a]");
  expect(output.textContent).toBe("");

  await submit();
  expect(output.textContent).toBe("Form error");
  await click("[data-combo-t1]");
  expect(output.textContent).toBe("");

  // 6. Changing Select or Combobox during an already-running onSubmit does NOT abort onSubmit.
  validateMode = "pass";
  submitMode = "pending";
  await submit();
  expect(save).toHaveBeenCalledOnce();
  expect(submitSignal.aborted).toBe(false);
  expect(submitBtn.disabled).toBe(true);
  await click("[data-select-b]");
  await click("[data-combo-t2]");
  expect(submitSignal.aborted).toBe(false);
  expect(submitBtn.disabled).toBe(true);
  await act(() => finishSubmit());
  expect(submitBtn.disabled).toBe(false);
});

it("cancels validation synchronously before queued continuations on uncanceled reset while honoring prevented reset", async () => {
  let resolveValidation!: (message: string | null) => void;
  let finishSubmit!: () => void;
  let submitSignal!: AbortSignal;
  let validationMode: "pending" | "pass" = "pending";
  let submitMode: "sync" | "pending" = "sync";
  let preventBefore = false;
  let preventAfter = false;
  let stopPropAfter = false;

  const save = vi.fn((_data: FormData, signal: AbortSignal) => {
    submitSignal = signal;
    if (submitMode === "pending") {
      return new Promise<void>((resolve) => {
        finishSubmit = resolve;
      });
    }
    return undefined;
  });

  function Example(): FigNode {
    const form = useForm({
      validate: () => {
        if (validationMode === "pass") return null;
        return new Promise<string | null>((resolve) => {
          resolveValidation = resolve;
        });
      },
      onSubmit: save,
    });
    return (
      <form
        mix={[
          on("reset", (event) => {
            if (preventBefore) event.preventDefault();
          }),
          form.root(),
          on("reset", (event) => {
            if (stopPropAfter) event.stopPropagation();
            if (preventAfter) event.preventDefault();
          }),
        ]}
      >
        <input aria-label="Name" name="name" defaultValue="init" />
        <button type="submit" disabled={form.submitting}>
          Save
        </button>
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
  const submitBtn = container.querySelector("button")!;
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // 1. Uncanceled reset immediately after resolveValidation(null) prevents onSubmit.
  await submit();
  await act(() => {
    resolveValidation(null);
    form.reset();
  });
  expect(save).not.toHaveBeenCalled();
  expect(submitBtn.disabled).toBe(false);

  // 2. Uncanceled reset with stopPropagation() still prevents onSubmit.
  stopPropAfter = true;
  await submit();
  await act(() => {
    resolveValidation(null);
    form.reset();
  });
  expect(save).not.toHaveBeenCalled();
  expect(submitBtn.disabled).toBe(false);
  stopPropAfter = false;

  // 3. Prevented reset (listener AFTER form.root()) allows onSubmit to run.
  preventAfter = true;
  await submit();
  await act(() => {
    resolveValidation(null);
    form.reset();
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(submitSignal.aborted).toBe(false);
  preventAfter = false;

  // 4. Prevented reset (listener BEFORE form.root()) allows onSubmit to run.
  preventBefore = true;
  await submit();
  await act(() => {
    resolveValidation(null);
    form.reset();
  });
  expect(save).toHaveBeenCalledTimes(2);
  expect(submitSignal.aborted).toBe(false);
  preventBefore = false;

  // 5. Prevented reset with stopPropagation() allows onSubmit to run.
  preventAfter = true;
  stopPropAfter = true;
  await submit();
  await act(() => {
    resolveValidation(null);
    form.reset();
  });
  expect(save).toHaveBeenCalledTimes(3);
  preventAfter = false;
  stopPropAfter = false;

  // 6. Prevented reset during submitting keeps onSubmit alive; uncanceled reset aborts it.
  validationMode = "pass";
  submitMode = "pending";
  await submit();
  expect(save).toHaveBeenCalledTimes(4);
  expect(submitSignal.aborted).toBe(false);
  expect(submitBtn.disabled).toBe(true);

  preventAfter = true;
  await act(() => form.reset());
  expect(submitSignal.aborted).toBe(false);
  expect(submitBtn.disabled).toBe(true);

  preventAfter = false;
  await act(() => form.reset());
  expect(submitSignal.aborted).toBe(true);
  expect(submitBtn.disabled).toBe(false);
  await act(() => finishSubmit());

  // 7. Detached form reset still honors prevented vs uncanceled reset during submitting.
  await submit();
  expect(submitSignal.aborted).toBe(false);
  container.remove();
  preventAfter = true;
  await act(() => form.reset());
  expect(submitSignal.aborted).toBe(false);
  preventAfter = false;
  await act(() => form.reset());
  expect(submitSignal.aborted).toBe(true);
  await act(() => finishSubmit());
});

it("clears validating when field.validate is called with a pre-aborted signal while pending", async () => {
  let fieldApi!: ReturnType<typeof useField>;
  function Example(): FigNode {
    const field = useField({
      validate: () => new Promise<string | null>(() => {}),
    });
    fieldApi = field;
    return (
      <form>
        <label mix={field.label()}>Name</label>
        <input mix={field.control()} />
        <span data-validating="">{String(field.validating)}</span>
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

  await act(() => {
    void fieldApi.validate();
  });
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "true",
  );

  let result = true;
  await act(async () => {
    result = await fieldApi.validate(AbortSignal.abort());
  });
  expect(result).toBe(false);
  expect(container.querySelector("[data-validating]")!.textContent).toBe(
    "false",
  );
});

it("cancels validation for external form-associated Combobox and controlled multi-Select cleared to empty", async () => {
  const resolvers: ((message: string | null) => void)[] = [];
  const signals: AbortSignal[] = [];
  let finishSubmit!: () => void;
  let submitSignal!: AbortSignal;
  let submitAsync = false;
  let setSelected = (_next: readonly string[]) => {};
  const save = vi.fn((_data: FormData, signal: AbortSignal) => {
    submitSignal = signal;
    if (submitAsync) {
      return new Promise<void>((resolve) => {
        finishSubmit = resolve;
      });
    }
    return undefined;
  });

  function Example(): FigNode {
    const [selected, setSelectedState] = useState<readonly string[]>(["one"]);
    setSelected = setSelectedState;
    const combo = useCombobox<string>({
      name: "extCombo",
      defaultValue: "a",
      defaultInputValue: "Alpha",
      defaultOpen: true,
    });
    const select = useSelect<string>({
      multiple: true,
      name: "extSelect",
      value: selected,
      onValueChange: setSelectedState,
    });
    const form = useForm({
      validate: (_data, signal) => {
        signals.push(signal);
        return new Promise<string | null>((resolve) => {
          resolvers.push(resolve);
        });
      },
      onSubmit: save,
    });
    return (
      <div>
        <form id="external-form-owner" mix={form.root()}>
          <button type="submit" disabled={form.submitting}>
            Save
          </button>
        </form>
        <input
          form="external-form-owner"
          aria-label="External Combo"
          data-ext-combo=""
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div data-ext-opt-a="" mix={combo.option("a")}>
            Alpha
          </div>
          <div data-ext-opt-b="" mix={combo.option("b")}>
            Beta
          </div>
        </div>
        <input form="external-form-owner" mix={combo.hiddenInput()} />
        <button
          type="button"
          aria-label="External Select"
          mix={select.trigger()}
        >
          External Select
        </button>
        <div aria-label="External Select" mix={select.popup()}>
          <div mix={select.option("one")}>One</div>
        </div>
        {select.value.map((item) => (
          <input
            key={item}
            form="external-form-owner"
            mix={select.hiddenInput(item)}
          />
        ))}
      </div>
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
  const comboInput =
    container.querySelector<HTMLInputElement>("[data-ext-combo]")!;
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // 1. External Combobox: typing clears selection "a" and cancels pending validation.
  await submit();
  expect(signals[0]!.aborted).toBe(false);
  await act(() => {
    comboInput.value = "Al";
    comboInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(signals[0]!.aborted).toBe(true);
  await act(() => resolvers[0]!(null));
  expect(save).not.toHaveBeenCalled();

  // 2. Controlled multi-Select with trigger outside form and only hidden inputs associated via form="owner":
  // clearing ["one"] -> [] unmounts the last hidden input before useBeforePaint, yet still cancels validation.
  await submit();
  expect(signals[1]!.aborted).toBe(false);
  await act(() => setSelected([]));
  expect(signals[1]!.aborted).toBe(true);
  await act(() => resolvers[1]!(null));
  expect(save).not.toHaveBeenCalled();

  // 3. Re-select "b" and verify typing to clear during in-flight onSubmit does NOT abort onSubmit.
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-ext-opt-b]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  submitAsync = true;
  await submit();
  await act(() => resolvers[2]!(null));
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("extCombo")).toBe("b");
  expect(submitSignal.aborted).toBe(false);
  await act(() => {
    comboInput.value = "Be";
    comboInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(submitSignal.aborted).toBe(false);
  await act(() => finishSubmit());
});

it("handles native stopPropagation reset and queued microtask reset with Fig stopPropagation", async () => {
  let resolveValidation!: (message: string | null) => void;
  let figStopProp = false;
  const save = vi.fn();

  function Example(): FigNode {
    const form = useForm({
      validate: () =>
        new Promise<string | null>((resolve) => {
          resolveValidation = resolve;
        }),
      onSubmit: save,
    });
    return (
      <form
        mix={[
          form.root(),
          on("reset", (event) => {
            if (figStopProp) event.stopPropagation();
          }),
        ]}
      >
        <input aria-label="Item" name="item" defaultValue="init" />
        <button type="submit" disabled={form.submitting}>
          Save
        </button>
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
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // 1. Native form.addEventListener("reset", e => e.stopPropagation()): reset during validation blocks onSubmit.
  form.addEventListener("reset", (event) => event.stopPropagation(), {
    once: true,
  });
  await submit();
  await act(() => {
    form.reset();
    resolveValidation(null);
  });
  expect(save).not.toHaveBeenCalled();

  // 2. Fig on("reset", e => e.stopPropagation()) + resolveValidation(null); queueMicrotask(() => form.reset()).
  figStopProp = true;
  await submit();
  await act(() => {
    resolveValidation(null);
    queueMicrotask(() => form.reset());
  });
  expect(save).not.toHaveBeenCalled();
});

it("cancels validation when adding the first selection to empty external Select or Multi-Combobox", async () => {
  const resolvers: ((message: string | null) => void)[] = [];
  const signals: AbortSignal[] = [];
  const save = vi.fn();

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "extSelect",
      defaultValue: [],
      defaultOpen: true,
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "extTag",
      defaultValue: [],
      defaultOpen: true,
    });
    const form = useForm({
      validate: (_data, signal) => {
        signals.push(signal);
        return new Promise<string | null>((resolve) => {
          resolvers.push(resolve);
        });
      },
      onSubmit: save,
    });
    return (
      <div>
        <form id="empty-external-owner" mix={form.root()}>
          <button type="submit" disabled={form.submitting}>
            Save
          </button>
        </form>
        <button
          type="button"
          aria-label="Empty External Select"
          mix={select.trigger()}
        >
          Select
        </button>
        <div aria-label="Empty External Select" mix={select.popup()}>
          <div data-ext-first-select="" mix={select.option("one")}>
            One
          </div>
        </div>
        {select.value.map((item) => (
          <input
            key={item}
            form="empty-external-owner"
            mix={select.hiddenInput(item)}
          />
        ))}
        <input aria-label="Empty External Combo" mix={combo.input()} />
        <div mix={combo.popup()}>
          <div data-ext-first-combo="" mix={combo.option("t1")}>
            t1
          </div>
        </div>
        {combo.value.map((item) => (
          <input
            key={item}
            form="empty-external-owner"
            mix={combo.hiddenInput(item)}
          />
        ))}
      </div>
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
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // 1. Empty external multi-Select -> select "one" during async validation cancels stale empty submit.
  await submit();
  expect(signals[0]!.aborted).toBe(false);
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-ext-first-select]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(signals[0]!.aborted).toBe(true);
  await act(() => resolvers[0]!(null));
  expect(save).not.toHaveBeenCalled();

  // 2. Empty external multi-Combobox -> select "t1" during async validation cancels stale submit.
  await submit();
  expect(signals[1]!.aborted).toBe(false);
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-ext-first-combo]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(signals[1]!.aborted).toBe(true);
  await act(() => resolvers[1]!(null));
  expect(save).not.toHaveBeenCalled();
});

it("waits for pending control resets before building FormData on immediate resubmit and preserves synchronous post-reset selections", async () => {
  const submissions: string[] = [];

  function Example(): FigNode {
    const count = useNumberField({
      name: "count",
      min: 0,
      max: 1,
      step: 0.1,
      defaultValue: 0.2,
    });
    const fruit = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultOpen: true,
    });
    const tags = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultOpen: true,
    });
    const form = useForm({
      onSubmit: (data) => {
        submissions.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <form mix={form.root()}>
        <input aria-label="Count" mix={count.input()} />
        <button type="button" aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div data-apple="" mix={fruit.option("apple")}>
            Apple
          </div>
          <div data-pear="" mix={fruit.option("pear")}>
            Pear
          </div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <input aria-label="Tags" mix={tags.input()} />
        <div mix={tags.popup()}>
          <div data-tag-red="" mix={tags.option("red")}>
            red
          </div>
        </div>
        {tags.value.map((item) => (
          <input key={item} mix={tags.hiddenInput(item)} />
        ))}
        <button
          type="submit"
          data-save=""
          name="intent"
          value="save"
          disabled={form.submitting}
        >
          Save
        </button>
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
  const saveBtn = container.querySelector<HTMLButtonElement>("[data-save]")!;

  // Select Apple and red, then synchronously reset + submit.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-apple]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    container
      .querySelector<HTMLElement>("[data-tag-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });
  await act(() => {
    form.reset();
    form.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: saveBtn,
      }),
    );
  });
  expect(submissions).toEqual(["count=0.2&intent=save"]);

  // Synchronous selection immediately after form.reset() is preserved (not overwritten by deferred reset).
  await act(() => {
    form.reset();
    container
      .querySelector<HTMLElement>("[data-pear]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    container
      .querySelector<HTMLElement>("[data-tag-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });
  expect(new FormData(form).getAll("fruit")).toEqual(["pear"]);
  expect(new FormData(form).getAll("tag")).toEqual(["red"]);
});

it("does not let prevented resets suppress earlier unprevented resets or pending onChange validation", async () => {
  function Example(): FigNode {
    const count = useNumberField({
      name: "count",
      min: 0,
      max: 1,
      step: 0.1,
      defaultValue: 0.2,
    });
    const submitField = useField({
      required: true,
      validate: (value) => (value === "0" ? "Choose more than zero" : null),
    });
    const changeField = useField({
      validationMode: "onChange",
      validate: (value) => (value === "bad" ? "Bad value" : null),
    });
    const form = useForm({
      fields: [submitField],
      onSubmit: vi.fn(),
    });
    return (
      <form mix={form.root()}>
        <label mix={submitField.label()}>Count</label>
        <input data-count="" mix={[submitField.control(), count.input()]} />
        {submitField.invalid && (
          <p data-count-err="" mix={submitField.error()}>
            {submitField.validationMessage}
          </p>
        )}
        <label mix={changeField.label()}>Live</label>
        <input data-live="" defaultValue="ok" mix={changeField.control()} />
        {changeField.invalid && (
          <p data-live-err="" mix={changeField.error()}>
            {changeField.validationMessage}
          </p>
        )}
        <button type="submit">Save</button>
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
  const countInput = container.querySelector<HTMLInputElement>("[data-count]")!;
  const liveInput = container.querySelector<HTMLInputElement>("[data-live]")!;

  // 1. Expose error on Count "0", then synchronously reset twice preventing only the 2nd reset.
  await act(() => {
    countInput.value = "0";
    countInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(countInput.getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector("[data-count-err]")?.textContent).toBe(
    "Choose more than zero",
  );

  await act(() => {
    form.reset();
    form.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    form.reset();
  });
  expect(countInput.value).toBe("0.2");
  expect(countInput.hasAttribute("aria-invalid")).toBe(false);
  expect(container.querySelector("[data-count-err]")).toBeNull();

  // 2. Prevented reset during a pending onChange check does not suppress validation.
  // Dispatch a cancelable reset event because happy-dom's form.reset() mutates input.value even when prevented.
  await act(() => {
    liveInput.value = "bad";
    liveInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
    form.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    form.dispatchEvent(new Event("reset", { bubbles: true, cancelable: true }));
  });
  expect(liveInput.getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector("[data-live-err]")?.textContent).toBe(
    "Bad value",
  );
});

it("honors a window reset preventer dynamically added by a form reset listener during dispatch", async () => {
  let resolveValidation!: (message: string | null) => void;
  let validateSignal!: AbortSignal;
  const save = vi.fn();

  function Example(): FigNode {
    const form = useForm({
      validate: (_data, signal) => {
        validateSignal = signal;
        return new Promise<string | null>((resolve) => {
          resolveValidation = resolve;
        });
      },
      onSubmit: save,
    });
    return (
      <form mix={form.root()}>
        <input aria-label="Item" name="item" defaultValue="init" />
        <button type="submit" disabled={form.submitting}>
          Save
        </button>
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
  input.value = "edited";

  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(validateSignal.aborted).toBe(false);

  form.addEventListener(
    "reset",
    () => {
      window.addEventListener("reset", (event) => event.preventDefault(), {
        once: true,
      });
    },
    { once: true },
  );
  // Dispatch a cancelable reset event because happy-dom's form.reset() ignores preventDefault() on native inputs.
  const resetEvent = new Event("reset", { bubbles: true, cancelable: true });
  await act(() => form.dispatchEvent(resetEvent));
  expect(resetEvent.defaultPrevented).toBe(true);
  expect(input.value).toBe("edited");
  expect(validateSignal.aborted).toBe(false);
  await act(() => resolveValidation(null));
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("item")).toBe("edited");
});

it("never runs onSubmit with stale data after a reset across microtask timings", async () => {
  let resolveValidation!: (message: string | null) => void;
  const events: string[] = [];

  function Example(): FigNode {
    const form = useForm({
      validate: () =>
        new Promise<string | null>((resolve) => {
          resolveValidation = resolve;
        }),
      onSubmit: (data) => {
        const value = data.get("item");
        events.push(`submit:${typeof value === "string" ? value : ""}`);
      },
    });
    return (
      <form mix={form.root()}>
        <input aria-label="Item" name="item" defaultValue="init" />
        <button type="submit" disabled={form.submitting}>
          Save
        </button>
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
  const submit = () =>
    act(() =>
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // Test 0, 1, 2, and 3 microtask ticks between resolveValidation(null) and form.reset().
  for (const ticks of [0, 1, 2, 3]) {
    events.length = 0;
    input.value = `edited-${ticks}`;
    await submit();
    await act(async () => {
      resolveValidation(null);
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      events.push("reset-start");
      form.reset();
      events.push("reset-end");
    });
    const submitIdx = events.findIndex((entry) => entry.startsWith("submit:"));
    const resetIdx = events.indexOf("reset-start");
    // Reset must never complete before onSubmit starts.
    if (submitIdx !== -1) {
      expect(submitIdx).toBeLessThan(resetIdx);
    }
    if (ticks <= 1) {
      expect(submitIdx).toBe(-1);
    }
  }
});

it("flushes deferred resets before synchronous post-reset Select, Combobox, and NumberField edits and submissions", async () => {
  const submissions: string[] = [];
  let setCount!: (next: number | null) => void;

  function Example(): FigNode {
    const count = useNumberField({
      name: "count",
      min: 0,
      max: 10,
      step: 1,
      defaultValue: 2,
    });
    setCount = (next) => count.setValue(next);
    const field = useField({
      required: true,
      validate: async (value) =>
        value === "0" ? "Choose more than zero" : null,
    });
    const fruit = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultOpen: true,
    });
    const tags = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultOpen: true,
    });
    const form = useForm({
      fields: [field],
      onSubmit: (data) => {
        submissions.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <form mix={form.root()}>
        <label mix={field.label()}>Count</label>
        <input data-count="" mix={[field.control(), count.input()]} />
        {field.invalid && (
          <p data-count-error="" mix={field.error()}>
            {field.validationMessage}
          </p>
        )}
        <button type="button" aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div data-apple="" mix={fruit.option("apple")}>
            Apple
          </div>
          <div data-pear="" mix={fruit.option("pear")}>
            Pear
          </div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <input aria-label="Tags" data-tag-input="" mix={tags.input()} />
        <div mix={tags.popup()}>
          <div data-tag-red="" mix={tags.option("red")}>
            red
          </div>
          <div data-tag-ripe="" mix={tags.option("ripe")}>
            ripe
          </div>
        </div>
        {tags.value.map((item) => (
          <input key={item} mix={tags.hiddenInput(item)} />
        ))}
        <button type="submit">Save</button>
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
  const countInput = container.querySelector<HTMLInputElement>("[data-count]")!;
  const tagInput =
    container.querySelector<HTMLInputElement>("[data-tag-input]")!;
  const submitEvent = () =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

  // 1. Multi-Select: select Apple, then synchronously reset + select Pear + submit -> submits ONLY Pear.
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-apple]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  await act(() => {
    form.reset();
    container
      .querySelector<HTMLElement>("[data-pear]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    submitEvent();
  });
  expect(submissions).toEqual(["count=2&fruit=pear"]);

  // 2. Multi-Combobox: select red, then synchronously reset + type into input -> previous tag red is cleared.
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-tag-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(new FormData(form).getAll("tag")).toEqual(["red"]);
  await act(() => {
    form.reset();
    tagInput.value = "ri";
    tagInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(tagInput.value).toBe("ri");
  expect(new FormData(form).getAll("tag")).toEqual([]);

  // 3. NumberField: edit to 8, then synchronously reset + setValue(3) + submit -> submits 3 (not 8).
  await act(() => setCount(8));
  expect(countInput.value).toBe("8");
  await act(() => {
    form.reset();
    setCount(3);
    submitEvent();
  });
  expect(countInput.value).toBe("3");
  expect(submissions).toEqual(["count=2&fruit=pear", "count=3"]);

  // 4. NumberField: edit to 8, then synchronously reset + setValue(0) + submit -> caught by zero validation.
  await act(() => setCount(8));
  await act(() => {
    form.reset();
    setCount(0);
    submitEvent();
  });
  expect(countInput.value).toBe("0");
  expect(container.querySelector("[data-count-error]")?.textContent).toBe(
    "Choose more than zero",
  );
  expect(submissions).toEqual(["count=2&fruit=pear", "count=3"]);
});

it("cancels validation on Form B when first selection mounts hidden inputs on Form B while trigger/input belongs to Form A", async () => {
  const resolversB: ((message: string | null) => void)[] = [];
  const signalsB: AbortSignal[] = [];
  const saveB = vi.fn();

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "splitSelect",
      defaultValue: [],
      defaultOpen: true,
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "splitTag",
      defaultValue: [],
      defaultOpen: true,
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      validate: (_data, signal) => {
        signalsB.push(signal);
        return new Promise<string | null>((resolve) => {
          resolversB.push(resolve);
        });
      },
      onSubmit: saveB,
    });
    return (
      <div>
        <form id="split-form-a" data-form-a="" mix={formA.root()}>
          <button
            type="button"
            aria-label="Split Select"
            mix={select.trigger()}
          >
            Split Select
          </button>
          <input aria-label="Split Combo" mix={combo.input()} />
        </form>
        <div aria-label="Split Select" mix={select.popup()}>
          <div data-split-select-opt="" mix={select.option("one")}>
            One
          </div>
        </div>
        <div mix={combo.popup()}>
          <div data-split-combo-opt="" mix={combo.option("t1")}>
            t1
          </div>
        </div>
        <form id="split-form-b" data-form-b="" mix={formB.root()}>
          <button type="submit" disabled={formB.submitting}>
            Save B
          </button>
          <button type="submit" formnovalidate data-form-b-skip="">
            Skip B
          </button>
        </form>
        {select.value.map((item) => (
          <input
            key={item}
            form="split-form-b"
            mix={select.hiddenInput(item)}
          />
        ))}
        {combo.value.map((item) => (
          <input key={item} form="split-form-b" mix={combo.hiddenInput(item)} />
        ))}
      </div>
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

  const formB = container.querySelector<HTMLFormElement>("[data-form-b]")!;
  const submitB = () =>
    act(() =>
      formB.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      ),
    );

  // 1. Select first item while Form B is validating -> Form B's stale validation is aborted.
  await submitB();
  expect(signalsB[0]!.aborted).toBe(false);
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-split-select-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(signalsB[0]!.aborted).toBe(true);
  await act(() => resolversB[0]!(null));
  expect(saveB).not.toHaveBeenCalled();

  // 2. Combobox first item while Form B is validating -> Form B's stale validation is aborted.
  await submitB();
  expect(signalsB[1]!.aborted).toBe(false);
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-split-combo-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(signalsB[1]!.aborted).toBe(true);
  await act(() => resolversB[1]!(null));
  expect(saveB).not.toHaveBeenCalled();

  // 3. With both options selected, resetting Form A while Form B is validating aborts Form B's stale validation.
  const formA = container.querySelector<HTMLFormElement>("[data-form-a]")!;
  const skipB =
    container.querySelector<HTMLButtonElement>("[data-form-b-skip]")!;
  expect(new FormData(formB).getAll("splitSelect")).toEqual(["one"]);
  expect(new FormData(formB).getAll("splitTag")).toEqual(["t1"]);
  await submitB();
  expect(signalsB[2]!.aborted).toBe(false);
  await act(() => {
    formA.reset();
  });
  expect(signalsB[2]!.aborted).toBe(true);
  expect([...new FormData(formB)]).toEqual([]);
  await act(() => resolversB[2]!(null));
  expect(saveB).not.toHaveBeenCalled();

  // 4. Resolving Form B validation then resetting Form A a microtask later still aborts Form B before onSubmit.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-split-select-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    container
      .querySelector<HTMLElement>("[data-split-combo-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });
  expect(new FormData(formB).getAll("splitSelect")).toEqual(["one"]);
  expect(new FormData(formB).getAll("splitTag")).toEqual(["t1"]);
  await submitB();
  await act(async () => {
    resolversB[3]!(null);
    await Promise.resolve();
    formA.reset();
  });
  expect(signalsB[3]!.aborted).toBe(true);
  expect([...new FormData(formB)]).toEqual([]);
  expect(saveB).not.toHaveBeenCalled();

  // 5. Synchronous formA.reset() followed immediately by formB submit (with formnovalidate) submits empty.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-split-select-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    container
      .querySelector<HTMLElement>("[data-split-combo-opt]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });
  expect(new FormData(formB).getAll("splitSelect")).toEqual(["one"]);
  expect(new FormData(formB).getAll("splitTag")).toEqual(["t1"]);
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: skipB,
      }),
    );
  });
  expect(saveB).toHaveBeenCalledOnce();
  expect([...saveB.mock.calls[0]![0]]).toEqual([]);
});

it("commits remove() and select() synchronously before immediate form submission", async () => {
  const submissions: string[] = [];
  let removeFruit!: (item: string) => void;
  let removeTag!: (item: string) => void;

  function Example(): FigNode {
    const fruit = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["apple"],
      defaultOpen: true,
    });
    const tags = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: ["red"],
      defaultOpen: true,
    });
    removeFruit = (item) => fruit.remove(item);
    removeTag = (item) => tags.remove(item);
    const form = useForm({
      onSubmit: (data) => {
        submissions.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <form mix={form.root()}>
        <button type="button" aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div data-opt-apple="" mix={fruit.option("apple")}>
            Apple
          </div>
          <div data-opt-pear="" mix={fruit.option("pear")}>
            Pear
          </div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <input aria-label="Tags" mix={tags.input()} />
        <div mix={tags.popup()}>
          <div data-opt-red="" mix={tags.option("red")}>
            red
          </div>
          <div data-opt-ripe="" mix={tags.option("ripe")}>
            ripe
          </div>
        </div>
        {tags.value.map((item) => (
          <input key={item} mix={tags.hiddenInput(item)} />
        ))}
        <button type="submit">Save</button>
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
  const submitEvent = () =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

  // 1. Without reset: remove() + immediate submit omits removed defaults.
  await act(() => {
    removeFruit("apple");
    removeTag("red");
    submitEvent();
  });
  expect(submissions).toEqual([""]);

  // 2. With reset: form.reset() + remove() + immediate submit omits removed defaults.
  await act(() => {
    form.reset();
    removeFruit("apple");
    removeTag("red");
    submitEvent();
  });
  expect(submissions).toEqual(["", ""]);

  // 3. Without reset: option click + immediate submit includes newly selected values.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-opt-pear]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    container
      .querySelector<HTMLElement>("[data-opt-ripe]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    submitEvent();
  });
  expect(submissions).toEqual(["", "", "fruit=pear&tag=ripe"]);
});

it("cancels submission when form.reset() runs inside the formdata event", async () => {
  const save = vi.fn();
  const NativeFormData = globalThis.FormData;
  // happy-dom's FormData constructor does not dispatch the HTML formdata event;
  // mirror the browser contract so this unit test exercises the exact path.
  class BrowserFormData extends NativeFormData {
    constructor(form?: HTMLFormElement, submitter?: HTMLElement | null) {
      super(form, submitter);
      if (form) {
        form.dispatchEvent(new Event("formdata", { bubbles: true }));
      }
    }
  }
  globalThis.FormData = BrowserFormData;
  onTestFinished(() => {
    globalThis.FormData = NativeFormData;
  });

  function Example(): FigNode {
    const form = useForm({ onSubmit: save });
    return (
      <form mix={form.root()}>
        <input aria-label="Item" name="item" defaultValue="initial" />
        <button type="submit">Save</button>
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
  const input = container.querySelector<HTMLInputElement>("input")!;

  // 1. Unprevented form.reset() inside formdata cancels submission before onSubmit runs.
  input.value = "edited";
  form.addEventListener("formdata", () => form.reset(), { once: true });
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(save).not.toHaveBeenCalled();
  expect(input.value).toBe("initial");

  // 2. Prevented form.reset() inside formdata allows submission to proceed.
  input.value = "edited";
  form.addEventListener(
    "formdata",
    () => {
      form.addEventListener("reset", (event) => event.preventDefault(), {
        once: true,
      });
      form.reset();
    },
    { once: true },
  );
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("item")).toBe("edited");
});

it("cancels submission when formdata listeners mutate inputs or remove selections", async () => {
  const save = vi.fn();
  let removeFruit!: (item: string) => void;
  const NativeFormData = globalThis.FormData;
  class BrowserFormData extends NativeFormData {
    constructor(form?: HTMLFormElement, submitter?: HTMLElement | null) {
      super(form, submitter);
      if (form) {
        form.dispatchEvent(new Event("formdata", { bubbles: true }));
      }
    }
  }
  globalThis.FormData = BrowserFormData;
  onTestFinished(() => {
    globalThis.FormData = NativeFormData;
  });

  function Example(): FigNode {
    const fruit = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["apple"],
    });
    removeFruit = (item) => fruit.remove(item);
    const form = useForm({ onSubmit: save });
    return (
      <form mix={form.root()}>
        <input aria-label="Item" name="item" required />
        <button type="button" aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div mix={fruit.option("apple")}>Apple</div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <button type="submit">Save</button>
        <button type="submit" formnovalidate data-skip="">
          Skip
        </button>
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
  const input =
    container.querySelector<HTMLInputElement>('input[name="item"]')!;
  const skip = container.querySelector<HTMLButtonElement>("[data-skip]")!;

  // 1. Mutating an empty required input and dispatching input inside formdata cancels stale submission.
  form.addEventListener(
    "formdata",
    () => {
      input.value = "valid";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    },
    { once: true },
  );
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(input.value).toBe("valid");
  expect(save).not.toHaveBeenCalled();

  // 2. Removing a selection inside formdata cancels submission (even with formnovalidate).
  form.addEventListener("formdata", () => removeFruit("apple"), { once: true });
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: skip,
      }),
    ),
  );
  expect(save).not.toHaveBeenCalled();
  expect(new NativeFormData(form).getAll("fruit")).toEqual([]);

  // 3. Subsequent clean submission proceeds with the updated state.
  await act(() =>
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    ),
  );
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].get("item")).toBe("valid");
  expect(save.mock.calls[0]?.[0].getAll("fruit")).toEqual([]);
});

it("commits split-owner Combobox resets synchronously on immediate input and restores defaultValue onto Form B", async () => {
  const resolversB: ((message: string | null) => void)[] = [];
  const signalsB: AbortSignal[] = [];
  const saveB = vi.fn();
  let removeDefaultTag!: (item: string) => void;

  function Example(): FigNode {
    const emptyCombo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: [],
      defaultOpen: true,
    });
    const defaultCombo = useCombobox<string>({
      multiple: true,
      name: "defaultTag",
      defaultValue: ["red"],
      defaultOpen: true,
    });
    removeDefaultTag = (item) => defaultCombo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      validate: (_data, signal) => {
        signalsB.push(signal);
        return new Promise<string | null>((resolve) => {
          resolversB.push(resolve);
        });
      },
      onSubmit: saveB,
    });
    return (
      <div>
        <form id="r8-form-a" data-r8-form-a="" mix={formA.root()}>
          <input
            aria-label="Split Empty Combo"
            data-r8-empty-input=""
            mix={emptyCombo.input()}
          />
          <input
            aria-label="Split Default Combo"
            data-r8-default-input=""
            mix={defaultCombo.input()}
          />
        </form>
        <div mix={emptyCombo.popup()}>
          <div data-r8-empty-red="" mix={emptyCombo.option("red")}>
            red
          </div>
        </div>
        <div mix={defaultCombo.popup()}>
          <div data-r8-default-red="" mix={defaultCombo.option("red")}>
            red
          </div>
        </div>
        <form id="r8-form-b" data-r8-form-b="" mix={formB.root()}>
          <button type="submit" disabled={formB.submitting}>
            Save B
          </button>
          <button type="submit" formnovalidate data-r8-form-b-skip="">
            Skip B
          </button>
        </form>
        {emptyCombo.value.map((item) => (
          <input
            key={`empty-${item}`}
            form="r8-form-b"
            mix={emptyCombo.hiddenInput(item)}
          />
        ))}
        {defaultCombo.value.map((item) => (
          <input
            key={`default-${item}`}
            form="r8-form-b"
            mix={defaultCombo.hiddenInput(item)}
          />
        ))}
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-r8-form-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-r8-form-b]")!;
  const skipB = container.querySelector<HTMLButtonElement>(
    "[data-r8-form-b-skip]",
  )!;
  const emptyInput = container.querySelector<HTMLInputElement>(
    "[data-r8-empty-input]",
  )!;
  const submitB = (submitter?: HTMLElement) =>
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter,
      }),
    );

  // Remove defaultTag first so we isolate the emptyCombo split-owner case.
  await act(() => removeDefaultTag("red"));
  expect([...new FormData(formB)]).toEqual([]);

  // R8 #1a: select "red" on emptyCombo, then synchronously formA.reset() + input + formB submit (formnovalidate).
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-r8-empty-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(new FormData(formB).getAll("tag")).toEqual(["red"]);
  await act(() => {
    formA.reset();
    emptyInput.value = "ri";
    emptyInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
    submitB(skipB);
  });
  expect(emptyInput.value).toBe("ri");
  expect(saveB).toHaveBeenCalledTimes(1);
  expect(saveB.mock.calls[0]![0].getAll("tag")).toEqual([]);

  // R8 #1b: same when input value equals reset query ("") (early-return path in changeInput).
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-r8-empty-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  expect(new FormData(formB).getAll("tag")).toEqual(["red"]);
  await act(() => {
    formA.reset();
    emptyInput.value = "";
    emptyInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
    submitB(skipB);
  });
  expect(saveB).toHaveBeenCalledTimes(2);
  expect(saveB.mock.calls[1]![0].getAll("tag")).toEqual([]);

  // R8 #1c: queued validation on Form B aborts without calling onSubmit when formA.reset() + input runs.
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-r8-empty-red]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })),
  );
  await act(() => submitB());
  expect(signalsB[0]!.aborted).toBe(false);
  await act(async () => {
    resolversB[0]!(null);
    await Promise.resolve();
    formA.reset();
    emptyInput.value = "ri";
    emptyInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(signalsB[0]!.aborted).toBe(true);
  expect(saveB).toHaveBeenCalledTimes(2);

  // R8 #2a: defaultValue: ["red"] removed (Form B hidden input unmounted) -> formA.reset() + immediate submit B submits defaultTag=red.
  await act(() => removeDefaultTag("red"));
  expect([...new FormData(formB)]).toEqual([]);
  await act(() => {
    formA.reset();
    submitB(skipB);
  });
  expect(saveB).toHaveBeenCalledTimes(3);
  expect(saveB.mock.calls[2]![0].getAll("defaultTag")).toEqual(["red"]);

  // R8 #2b: defaultValue: ["red"] removed -> queued validation on Form B aborts when formA.reset() restores it.
  await act(() => removeDefaultTag("red"));
  expect([...new FormData(formB)]).toEqual([]);
  await act(() => submitB());
  expect(signalsB[1]!.aborted).toBe(false);
  await act(async () => {
    resolversB[1]!(null);
    await Promise.resolve();
    formA.reset();
  });
  expect(signalsB[1]!.aborted).toBe(true);
  expect(new FormData(formB).getAll("defaultTag")).toEqual(["red"]);
  expect(saveB).toHaveBeenCalledTimes(3);
});

it("commits single-select Combobox clearing synchronously before bubbling input autosave submits", async () => {
  const submissions: string[] = [];

  function Example(): FigNode {
    const tag = useCombobox<string>({
      name: "tag",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const form = useForm({
      onSubmit: (data) => {
        const value = data.get("tag");
        submissions.push(typeof value === "string" ? value : "");
      },
    });
    return (
      <form mix={form.root()}>
        <div
          mix={on("input", (event) => {
            const owner = (event.currentTarget as HTMLElement).closest("form");
            owner?.dispatchEvent(
              new SubmitEvent("submit", { bubbles: true, cancelable: true }),
            );
          })}
        >
          <input aria-label="Single Tag" data-single-tag="" mix={tag.input()} />
          <div mix={tag.popup()}>
            <div mix={tag.option("red")}>Red</div>
          </div>
          <input mix={tag.hiddenInput()} />
        </div>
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

  const input = container.querySelector<HTMLInputElement>("[data-single-tag]")!;
  expect(
    container.querySelector<HTMLInputElement>('input[type="hidden"]')!.value,
  ).toBe("red");

  await act(() => {
    input.value = "Re";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(input.value).toBe("Re");
  expect(
    container.querySelector<HTMLInputElement>('input[type="hidden"]')!.value,
  ).toBe("");
  expect(submissions).toEqual([""]);
});

it("does not delay an independent form submission when an unrelated form resets", async () => {
  const submissionsB: string[] = [];

  function Example(): FigNode {
    const comboA = useCombobox<string>({
      name: "tagA",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form data-indep-a="" mix={formA.root()}>
          <input aria-label="Tag A" mix={comboA.input()} />
          <div mix={comboA.popup()}>
            <div mix={comboA.option("red")}>Red</div>
          </div>
          <input mix={comboA.hiddenInput()} />
        </form>
        <form data-indep-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-indep-b-input=""
            name="note"
            defaultValue="before"
          />
          <button
            type="submit"
            data-indep-b-submit=""
            name="intent"
            value="save"
          >
            Save B
          </button>
        </form>
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-indep-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-indep-b]")!;
  const inputB = container.querySelector<HTMLInputElement>(
    "[data-indep-b-input]",
  )!;
  const buttonB = container.querySelector<HTMLButtonElement>(
    "[data-indep-b-submit]",
  )!;

  // 1. Unprevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);

  // 2. Prevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  inputB.value = "before-prevented";
  buttonB.disabled = false;
  await act(() => {
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual([
    "note=before&intent=save",
    "note=before-prevented&intent=save",
  ]);
});

it("releases former form owner immediately when Field or selection trigger is reassigned from form B to form A", async () => {
  const submissionsB: string[] = [];

  function Example({
    owner,
  }: {
    owner: "reassigned-a" | "reassigned-b";
  }): FigNode {
    const field = useField();
    const select = useSelect<string>({ name: "fruit", defaultValue: "apple" });
    const combo = useCombobox<string>({
      name: "tag",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="reassigned-a" data-reassigned-a="" mix={formA.root()} />
        <form id="reassigned-b" data-reassigned-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-reassigned-b-input=""
            name="note"
            defaultValue="before"
          />
          <button
            type="submit"
            data-reassigned-b-submit=""
            name="intent"
            value="save"
          >
            Save B
          </button>
        </form>
        <input aria-label="Moved Field" form={owner} mix={field.control()} />
        <button aria-label="Moved Select" form={owner} mix={select.trigger()}>
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("apple")}>Apple</div>
        </div>
        <input aria-label="Moved Combo" form={owner} mix={combo.input()} />
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
        </div>
      </div>
    );
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(() => root.unmount());
    container.remove();
  });
  await act(() => root.render(<Example owner="reassigned-b" />));
  await act(() => root.render(<Example owner="reassigned-a" />));

  const formA = container.querySelector<HTMLFormElement>(
    "[data-reassigned-a]",
  )!;
  const formB = container.querySelector<HTMLFormElement>(
    "[data-reassigned-b]",
  )!;
  const inputB = container.querySelector<HTMLInputElement>(
    "[data-reassigned-b-input]",
  )!;
  const buttonB = container.querySelector<HTMLButtonElement>(
    "[data-reassigned-b-submit]",
  )!;

  // 1. Unprevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);

  // 2. Prevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  inputB.value = "before-prevented";
  buttonB.disabled = false;
  await act(() => {
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual([
    "note=before&intent=save",
    "note=before-prevented&intent=save",
  ]);
});

it("releases former form owner immediately when keyed visible Select and Combobox controls move from form B to form A", async () => {
  const submissionsB: string[] = [];

  function Example({ owner }: { owner: "keyed-a" | "keyed-b" }): FigNode {
    const select = useSelect<string>({ name: "fruit", defaultValue: "apple" });
    const combo = useCombobox<string>({
      name: "tag",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="keyed-a" data-keyed-a="" mix={formA.root()} />
        <form id="keyed-b" data-keyed-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-keyed-b-input=""
            name="note"
            defaultValue="before"
          />
          <button
            type="submit"
            data-keyed-b-submit=""
            name="intent"
            value="save"
          >
            Save B
          </button>
        </form>
        <button
          key={`select-${owner}`}
          aria-label="Keyed Select"
          form={owner}
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("apple")}>Apple</div>
        </div>
        <input
          key={`combo-${owner}`}
          aria-label="Keyed Combo"
          form={owner}
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
        </div>
      </div>
    );
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(() => root.unmount());
    container.remove();
  });
  await act(() => root.render(<Example owner="keyed-b" />));
  await act(() => root.render(<Example owner="keyed-a" />));

  const formA = container.querySelector<HTMLFormElement>("[data-keyed-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-keyed-b]")!;
  const inputB = container.querySelector<HTMLInputElement>(
    "[data-keyed-b-input]",
  )!;
  const buttonB = container.querySelector<HTMLButtonElement>(
    "[data-keyed-b-submit]",
  )!;

  // 1. Unprevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);

  // 2. Prevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
  inputB.value = "before-prevented";
  buttonB.disabled = false;
  await act(() => {
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual([
    "note=before&intent=save",
    "note=before-prevented&intent=save",
  ]);
});

it("keeps Form B retained for removed defaultValue hidden inputs when only the visible Select and Combobox controls move to Form A", async () => {
  const submissionsB: string[] = [];
  let removeSelect!: (item: string) => void;
  let removeCombo!: (item: string) => void;

  function Example({
    owner,
    keyed,
  }: {
    owner: "kept-a" | "kept-b";
    keyed: boolean;
  }): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["red"],
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: ["red"],
    });
    removeSelect = (item) => select.remove(item);
    removeCombo = (item) => combo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="kept-a" data-kept-a="" mix={formA.root()} />
        <form id="kept-b" data-kept-b="" mix={formB.root()} />
        <button
          key={keyed ? `select-${owner}` : "select"}
          aria-label="Kept Select"
          form={owner}
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("red")}>Red</div>
        </div>
        {select.value.map((item) => (
          <input
            key={`select-hidden-${item}`}
            form="kept-b"
            mix={select.hiddenInput(item)}
          />
        ))}
        <input
          key={keyed ? `combo-${owner}` : "combo"}
          aria-label="Kept Combo"
          form={owner}
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
        </div>
        {combo.value.map((item) => (
          <input
            key={`combo-hidden-${item}`}
            form="kept-b"
            mix={combo.hiddenInput(item)}
          />
        ))}
      </div>
    );
  }

  for (const keyed of [false, true]) {
    submissionsB.length = 0;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(() => root.render(<Example owner="kept-b" keyed={keyed} />));

      const formA = container.querySelector<HTMLFormElement>("[data-kept-a]")!;
      const formB = container.querySelector<HTMLFormElement>("[data-kept-b]")!;
      expect(new FormData(formB).getAll("fruit")).toEqual(["red"]);
      expect(new FormData(formB).getAll("tag")).toEqual(["red"]);

      // 1. Remove "red" while both visible controls and hidden inputs belong to Form B.
      await act(() => {
        removeSelect("red");
        removeCombo("red");
      });
      expect([...new FormData(formB)]).toEqual([]);

      // 2. Move ONLY the visible controls from Form B to Form A.
      await act(() => root.render(<Example owner="kept-a" keyed={keyed} />));

      // 3. Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits ["red"].
      await act(() => {
        formA.reset();
        formB.dispatchEvent(
          new SubmitEvent("submit", { bubbles: true, cancelable: true }),
        );
      });
      expect(submissionsB).toEqual(["fruit=red&tag=red"]);
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  }
});

it("keeps Form B retained for removed default hidden inputs when a remaining hidden input moves from Form B to Form A", async () => {
  const submissionsB: string[] = [];
  let removeSelect!: (item: string) => void;
  let removeCombo!: (item: string) => void;

  function Example({
    blueOwner,
    keyed,
  }: {
    blueOwner: "partial-a" | "partial-b";
    keyed: boolean;
  }): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["red", "blue"],
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: ["red", "blue"],
    });
    removeSelect = (item) => select.remove(item);
    removeCombo = (item) => combo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="partial-a" data-partial-a="" mix={formA.root()} />
        <form id="partial-b" data-partial-b="" mix={formB.root()} />
        <button
          aria-label="Partial Select"
          form="partial-a"
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("red")}>Red</div>
          <div mix={select.option("blue")}>Blue</div>
        </div>
        {select.value.map((item) => {
          const owner = item === "blue" ? blueOwner : "partial-b";
          return (
            <input
              key={keyed ? `select-${item}-${owner}` : `select-${item}`}
              form={owner}
              mix={select.hiddenInput(item)}
            />
          );
        })}
        <input
          aria-label="Partial Combo"
          form="partial-a"
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
          <div mix={combo.option("blue")}>Blue</div>
        </div>
        {combo.value.map((item) => {
          const owner = item === "blue" ? blueOwner : "partial-b";
          return (
            <input
              key={keyed ? `combo-${item}-${owner}` : `combo-${item}`}
              form={owner}
              mix={combo.hiddenInput(item)}
            />
          );
        })}
      </div>
    );
  }

  for (const keyed of [false, true]) {
    submissionsB.length = 0;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(() =>
        root.render(<Example blueOwner="partial-b" keyed={keyed} />),
      );

      const formA =
        container.querySelector<HTMLFormElement>("[data-partial-a]")!;
      const formB =
        container.querySelector<HTMLFormElement>("[data-partial-b]")!;
      expect(new FormData(formB).getAll("fruit")).toEqual(["red", "blue"]);
      expect(new FormData(formB).getAll("tag")).toEqual(["red", "blue"]);

      // 1. Remove "red" while both hidden inputs belong to Form B.
      await act(() => {
        removeSelect("red");
        removeCombo("red");
      });
      expect(new FormData(formB).getAll("fruit")).toEqual(["blue"]);
      expect(new FormData(formB).getAll("tag")).toEqual(["blue"]);

      // 2. Reassign remaining "blue" hidden input from Form B to Form A.
      await act(() =>
        root.render(<Example blueOwner="partial-a" keyed={keyed} />),
      );
      expect([...new FormData(formB)]).toEqual([]);

      // 3. Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits red.
      await act(() => {
        formA.reset();
        formB.dispatchEvent(
          new SubmitEvent("submit", { bubbles: true, cancelable: true }),
        );
      });
      expect(submissionsB).toEqual(["fruit=red&tag=red"]);
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  }
});

it("releases Form B immediately when keyed sole selected hidden inputs move to Form A without selection change", async () => {
  const submissionsB: string[] = [];

  for (const withDefault of [true, false]) {
    submissionsB.length = 0;

    function Example({ owner }: { owner: "kh-a" | "kh-b" }): FigNode {
      const select = useSelect<string>({
        multiple: true,
        name: "fruit",
        defaultValue: withDefault ? ["red"] : [],
      });
      const combo = useCombobox<string>({
        multiple: true,
        name: "tag",
        defaultValue: withDefault ? ["red"] : [],
      });
      const formA = useForm({ onSubmit: vi.fn() });
      const formB = useForm({
        onSubmit: (data) => {
          submissionsB.push(
            new URLSearchParams(
              [...data].map(([key, value]) => [
                key,
                typeof value === "string" ? value : value.name,
              ]),
            ).toString(),
          );
        },
      });
      return (
        <div>
          <form id="kh-a" data-kh-a="" mix={formA.root()} />
          <form id="kh-b" data-kh-b="" mix={formB.root()}>
            <input
              aria-label="Note B"
              data-kh-b-input=""
              name="note"
              defaultValue="before"
            />
            <button
              type="submit"
              data-kh-b-submit=""
              name="intent"
              value="save"
            >
              Save B
            </button>
          </form>
          <button
            aria-label="Keyed Hidden Select"
            form="kh-a"
            data-kh-select-trigger=""
            mix={select.trigger()}
          >
            Fruit
          </button>
          <div mix={select.popup()}>
            <div data-kh-select-red="" mix={select.option("red")}>
              Red
            </div>
          </div>
          {select.value.map((item) => (
            <input
              key={`select-${item}-${owner}`}
              form={owner}
              mix={select.hiddenInput(item)}
            />
          ))}
          <input
            aria-label="Keyed Hidden Combo"
            form="kh-a"
            data-kh-combo-input=""
            mix={combo.input()}
          />
          <div mix={combo.popup()}>
            <div data-kh-combo-red="" mix={combo.option("red")}>
              Red
            </div>
          </div>
          {combo.value.map((item) => (
            <input
              key={`combo-${item}-${owner}`}
              form={owner}
              mix={combo.hiddenInput(item)}
            />
          ))}
        </div>
      );
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(() => root.render(<Example owner="kh-b" />));

      if (!withDefault) {
        await act(() => {
          container
            .querySelector<HTMLElement>("[data-kh-select-trigger]")!
            .click();
          container.querySelector<HTMLElement>("[data-kh-select-red]")!.click();
          container.querySelector<HTMLElement>("[data-kh-combo-red]")!.click();
        });
      }

      const formA = container.querySelector<HTMLFormElement>("[data-kh-a]")!;
      const formB = container.querySelector<HTMLFormElement>("[data-kh-b]")!;
      const inputB =
        container.querySelector<HTMLInputElement>("[data-kh-b-input]")!;
      const buttonB =
        container.querySelector<HTMLButtonElement>("[data-kh-b-submit]")!;
      expect(new FormData(formB).getAll("fruit")).toEqual(["red"]);
      expect(new FormData(formB).getAll("tag")).toEqual(["red"]);

      // Move sole selected hidden inputs from Form B to Form A via key change (selection unchanged).
      await act(() => root.render(<Example owner="kh-a" />));
      expect(new FormData(formB).getAll("fruit")).toEqual([]);
      expect(new FormData(formB).getAll("tag")).toEqual([]);
      expect(new FormData(formA).getAll("fruit")).toEqual(["red"]);
      expect(new FormData(formA).getAll("tag")).toEqual(["red"]);

      // 1. Unprevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
      await act(() => {
        formA.reset();
        formB.dispatchEvent(
          new SubmitEvent("submit", {
            bubbles: true,
            cancelable: true,
            submitter: buttonB,
          }),
        );
        inputB.value = "after";
        inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
        buttonB.disabled = true;
      });
      expect(submissionsB).toEqual(["note=before&intent=save"]);

      // 2. Prevented A.reset() followed synchronously by B submit, then edit B + disable submitter.
      inputB.value = "before-prevented";
      buttonB.disabled = false;
      await act(() => {
        formA.addEventListener("reset", (event) => event.preventDefault(), {
          once: true,
        });
        formA.reset();
        formB.dispatchEvent(
          new SubmitEvent("submit", {
            bubbles: true,
            cancelable: true,
            submitter: buttonB,
          }),
        );
        inputB.value = "after-prevented";
        inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
        buttonB.disabled = true;
      });
      expect(submissionsB).toEqual([
        "note=before&intent=save",
        "note=before-prevented&intent=save",
      ]);
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  }
});

it("clears retained Form B ownership when non-default Select and Combobox hidden inputs return to empty defaultValue", async () => {
  const submissionsB: string[] = [];
  let removeSelect!: (item: string) => void;
  let removeCombo!: (item: string) => void;

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: [],
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: [],
    });
    removeSelect = (item) => select.remove(item);
    removeCombo = (item) => combo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="empty-def-a" data-ed-a="" mix={formA.root()} />
        <form id="empty-def-b" data-ed-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-ed-b-input=""
            name="note"
            defaultValue="before"
          />
          <button type="submit" data-ed-b-submit="" name="intent" value="save">
            Save B
          </button>
        </form>
        <button
          aria-label="Empty Default Select"
          form="empty-def-a"
          data-ed-select-trigger=""
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div data-ed-select-red="" mix={select.option("red")}>
            Red
          </div>
        </div>
        {select.value.map((item) => (
          <input
            key={`select-${item}`}
            form="empty-def-b"
            mix={select.hiddenInput(item)}
          />
        ))}
        <input
          aria-label="Empty Default Combo"
          form="empty-def-a"
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div data-ed-combo-red="" mix={combo.option("red")}>
            Red
          </div>
        </div>
        {combo.value.map((item) => (
          <input
            key={`combo-${item}`}
            form="empty-def-b"
            mix={combo.hiddenInput(item)}
          />
        ))}
      </div>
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

  // Select "red" on both (mounts hidden inputs on Form B), then remove "red" (returns to defaultValue: []).
  await act(() => {
    container.querySelector<HTMLElement>("[data-ed-select-trigger]")!.click();
    container.querySelector<HTMLElement>("[data-ed-select-red]")!.click();
    container.querySelector<HTMLElement>("[data-ed-combo-red]")!.click();
  });
  await act(() => {
    removeSelect("red");
    removeCombo("red");
  });

  const formA = container.querySelector<HTMLFormElement>("[data-ed-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-ed-b]")!;
  const inputB =
    container.querySelector<HTMLInputElement>("[data-ed-b-input]")!;
  const buttonB =
    container.querySelector<HTMLButtonElement>("[data-ed-b-submit]")!;

  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);
});

it("does not retain Form B when removing a non-default multi-selection item on Form B while another remains on Form A", async () => {
  const submissionsB: string[] = [];
  let removeSelect!: (item: string) => void;
  let removeCombo!: (item: string) => void;

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: [],
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: [],
    });
    removeSelect = (item) => select.remove(item);
    removeCombo = (item) => combo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="r13-nondef-a" data-r13-nondef-a="" mix={formA.root()} />
        <form id="r13-nondef-b" data-r13-nondef-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-r13-nondef-b-input=""
            name="note"
            defaultValue="before"
          />
          <button
            type="submit"
            data-r13-nondef-b-submit=""
            name="intent"
            value="save"
          >
            Save B
          </button>
        </form>
        <button
          aria-label="Non-default Select"
          form="r13-nondef-a"
          data-r13-nondef-select-trigger=""
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div data-r13-nondef-select-red="" mix={select.option("red")}>
            Red
          </div>
          <div data-r13-nondef-select-blue="" mix={select.option("blue")}>
            Blue
          </div>
        </div>
        {select.value.map((item) => (
          <input
            key={`select-${item}`}
            form={item === "red" ? "r13-nondef-b" : "r13-nondef-a"}
            mix={select.hiddenInput(item)}
          />
        ))}
        <input
          aria-label="Non-default Combo"
          form="r13-nondef-a"
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div data-r13-nondef-combo-red="" mix={combo.option("red")}>
            Red
          </div>
          <div data-r13-nondef-combo-blue="" mix={combo.option("blue")}>
            Blue
          </div>
        </div>
        {combo.value.map((item) => (
          <input
            key={`combo-${item}`}
            form={item === "red" ? "r13-nondef-b" : "r13-nondef-a"}
            mix={combo.hiddenInput(item)}
          />
        ))}
      </div>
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

  // Select "red" (Form B) and "blue" (Form A) on both Select and Combobox.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-r13-nondef-select-trigger]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-select-red]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-select-blue]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-combo-red]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-combo-blue]")!
      .click();
  });

  const formA = container.querySelector<HTMLFormElement>(
    "[data-r13-nondef-a]",
  )!;
  const formB = container.querySelector<HTMLFormElement>(
    "[data-r13-nondef-b]",
  )!;
  const inputB = container.querySelector<HTMLInputElement>(
    "[data-r13-nondef-b-input]",
  )!;
  const buttonB = container.querySelector<HTMLButtonElement>(
    "[data-r13-nondef-b-submit]",
  )!;
  expect(new FormData(formB).getAll("fruit")).toEqual(["red"]);
  expect(new FormData(formB).getAll("tag")).toEqual(["red"]);
  expect(new FormData(formA).getAll("fruit")).toEqual(["blue"]);
  expect(new FormData(formA).getAll("tag")).toEqual(["blue"]);

  // Remove "red" (leaves non-default ["blue"] on Form A).
  await act(() => {
    removeSelect("red");
    removeCombo("red");
  });
  expect(new FormData(formB).getAll("fruit")).toEqual([]);
  expect(new FormData(formB).getAll("tag")).toEqual([]);

  // 1. Unprevented A.reset() followed synchronously by B submit + edit B + disable button.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);

  // 2. Prevented A.reset() after repeating select/remove flow still lets B submit synchronously.
  await act(() => {
    container
      .querySelector<HTMLElement>("[data-r13-nondef-select-red]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-select-blue]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-combo-red]")!
      .click();
    container
      .querySelector<HTMLElement>("[data-r13-nondef-combo-blue]")!
      .click();
  });
  await act(() => {
    removeSelect("red");
    removeCombo("red");
  });
  inputB.value = "before-prevented";
  buttonB.disabled = false;
  await act(() => {
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual([
    "note=before&intent=save",
    "note=before-prevented&intent=save",
  ]);
});

it("retains Form B for removed default items when key={index} reuses the hidden input DOM node for another item", async () => {
  const submissionsB: string[] = [];
  let removeSelect!: (item: string) => void;
  let removeCombo!: (item: string) => void;

  function Example(): FigNode {
    const select = useSelect<string>({
      multiple: true,
      name: "fruit",
      defaultValue: ["red", "blue"],
    });
    const combo = useCombobox<string>({
      multiple: true,
      name: "tag",
      defaultValue: ["red", "blue"],
    });
    removeSelect = (item) => select.remove(item);
    removeCombo = (item) => combo.remove(item);
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="r13-idx-a" data-r13-idx-a="" mix={formA.root()} />
        <form id="r13-idx-b" data-r13-idx-b="" mix={formB.root()} />
        <button
          aria-label="Index Reuse Select"
          form="r13-idx-a"
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div mix={select.option("red")}>Red</div>
          <div mix={select.option("blue")}>Blue</div>
        </div>
        <div>
          {select.value.map((item, index) => (
            <input
              key={index}
              data-r13-idx-select={index}
              form={item === "red" ? "r13-idx-b" : "r13-idx-a"}
              mix={select.hiddenInput(item)}
            />
          ))}
        </div>
        <input
          aria-label="Index Reuse Combo"
          form="r13-idx-a"
          mix={combo.input()}
        />
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
          <div mix={combo.option("blue")}>Blue</div>
        </div>
        <div>
          {combo.value.map((item, index) => (
            <input
              key={index}
              data-r13-idx-combo={index}
              form={item === "red" ? "r13-idx-b" : "r13-idx-a"}
              mix={combo.hiddenInput(item)}
            />
          ))}
        </div>
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-r13-idx-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-r13-idx-b]")!;
  const selectSlot0 = container.querySelector<HTMLInputElement>(
    '[data-r13-idx-select="0"]',
  )!;
  const comboSlot0 = container.querySelector<HTMLInputElement>(
    '[data-r13-idx-combo="0"]',
  )!;
  expect(new FormData(formB).getAll("fruit")).toEqual(["red"]);
  expect(new FormData(formB).getAll("tag")).toEqual(["red"]);
  expect(new FormData(formA).getAll("fruit")).toEqual(["blue"]);
  expect(new FormData(formA).getAll("tag")).toEqual(["blue"]);

  // Remove "red" -> key={index} reuses slot 0's <input> DOM node for "blue" on Form A.
  await act(() => {
    removeSelect("red");
    removeCombo("red");
  });
  expect(
    container.querySelector<HTMLInputElement>('[data-r13-idx-select="0"]'),
  ).toBe(selectSlot0);
  expect(
    container.querySelector<HTMLInputElement>('[data-r13-idx-combo="0"]'),
  ).toBe(comboSlot0);
  expect(selectSlot0.getAttribute("form")).toBe("r13-idx-a");
  expect(comboSlot0.getAttribute("form")).toBe("r13-idx-a");
  expect([...new FormData(formB)]).toEqual([]);

  // Reset Form A and immediately submit Form B -> Form B waits for Form A's reset and submits red.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(submissionsB).toEqual(["fruit=red&tag=red"]);
});

it("retains Form B when a single Combobox unmounts its conditional hidden input on clear", async () => {
  const submissionsB: string[] = [];

  function Example(): FigNode {
    const combo = useCombobox<string>({
      name: "tag",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="r15-s1-a" data-r15-s1-a="" mix={formA.root()}>
          <input
            aria-label="Single Combo"
            data-r15-s1-input=""
            mix={combo.input()}
          />
        </form>
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
          <div mix={combo.option("blue")}>Blue</div>
        </div>
        <form id="r15-s1-b" data-r15-s1-b="" mix={formB.root()} />
        {combo.value !== null && (
          <input
            data-r15-s1-hidden=""
            form="r15-s1-b"
            mix={combo.hiddenInput()}
          />
        )}
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-r15-s1-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-r15-s1-b]")!;
  const input = container.querySelector<HTMLInputElement>(
    "[data-r15-s1-input]",
  )!;
  expect(new FormData(formB).get("tag")).toBe("red");

  // Type to clear -> unmounts conditional hidden input on Form B.
  await act(() => {
    input.value = "";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  expect(container.querySelector("[data-r15-s1-hidden]")).toBeNull();
  expect([...new FormData(formB)]).toEqual([]);

  // Synchronously reset Form A and submit Form B -> Form B waits and submits tag=red.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(submissionsB).toEqual(["tag=red"]);
});

it("retains Form B when a single Select keyed hidden input switches owners on selection", async () => {
  const submissionsB: string[] = [];

  function Example(): FigNode {
    const select = useSelect<string>({
      name: "fruit",
      defaultValue: "red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="r15-s2-a" data-r15-s2-a="" mix={formA.root()} />
        <form id="r15-s2-b" data-r15-s2-b="" mix={formB.root()} />
        <button
          aria-label="Single Select"
          form="r15-s2-a"
          data-r15-s2-trigger=""
          mix={select.trigger()}
        >
          Fruit
        </button>
        <div mix={select.popup()}>
          <div data-r15-s2-red="" mix={select.option("red")}>
            Red
          </div>
          <div data-r15-s2-blue="" mix={select.option("blue")}>
            Blue
          </div>
        </div>
        <input
          key={select.value ?? "empty"}
          data-r15-s2-hidden={select.value ?? "empty"}
          form={select.value === "red" ? "r15-s2-b" : "r15-s2-a"}
          mix={select.hiddenInput()}
        />
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-r15-s2-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-r15-s2-b]")!;
  expect(new FormData(formB).get("fruit")).toBe("red");

  // Select "blue" -> unmounts B's keyed hidden input and mounts A's.
  await act(() => {
    container.querySelector<HTMLElement>("[data-r15-s2-trigger]")!.click();
    container.querySelector<HTMLElement>("[data-r15-s2-blue]")!.click();
  });
  expect([...new FormData(formB)]).toEqual([]);
  expect(new FormData(formA).get("fruit")).toBe("blue");

  // Synchronously reset Form A and submit Form B -> Form B waits and submits fruit=red.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(submissionsB).toEqual(["fruit=red"]);
});

it("releases Form B immediately when an always-mounted empty single Combobox hidden input moves B to A", async () => {
  const submissionsB: string[] = [];
  let setOwner!: (next: "a" | "b") => void;

  function Example(): FigNode {
    const [owner, updateOwner] = useState<"a" | "b">("b");
    setOwner = updateOwner;
    const combo = useCombobox<string>({
      name: "tag",
      defaultValue: "red",
      defaultInputValue: "Red",
    });
    const formA = useForm({ onSubmit: vi.fn() });
    const formB = useForm({
      onSubmit: (data) => {
        submissionsB.push(
          new URLSearchParams(
            [...data].map(([key, value]) => [
              key,
              typeof value === "string" ? value : value.name,
            ]),
          ).toString(),
        );
      },
    });
    return (
      <div>
        <form id="r15-s3-a" data-r15-s3-a="" mix={formA.root()}>
          <input
            aria-label="Moved Empty Combo"
            data-r15-s3-input=""
            mix={combo.input()}
          />
        </form>
        <div mix={combo.popup()}>
          <div mix={combo.option("red")}>Red</div>
        </div>
        <form id="r15-s3-b" data-r15-s3-b="" mix={formB.root()}>
          <input
            aria-label="Note B"
            data-r15-s3-b-input=""
            name="note"
            defaultValue="before"
          />
          <button
            type="submit"
            data-r15-s3-b-submit=""
            name="intent"
            value="save"
          >
            Save B
          </button>
        </form>
        <input
          data-r15-s3-hidden=""
          form={owner === "b" ? "r15-s3-b" : "r15-s3-a"}
          mix={combo.hiddenInput()}
        />
      </div>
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

  const formA = container.querySelector<HTMLFormElement>("[data-r15-s3-a]")!;
  const formB = container.querySelector<HTMLFormElement>("[data-r15-s3-b]")!;
  const comboInput = container.querySelector<HTMLInputElement>(
    "[data-r15-s3-input]",
  )!;
  const inputB = container.querySelector<HTMLInputElement>(
    "[data-r15-s3-b-input]",
  )!;
  const buttonB = container.querySelector<HTMLButtonElement>(
    "[data-r15-s3-b-submit]",
  )!;
  expect(new FormData(formB).get("tag")).toBe("red");

  // Clear value (value = null) while hidden input stays mounted, then move B -> A.
  await act(() => {
    comboInput.value = "";
    comboInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await act(() => setOwner("a"));
  expect(new FormData(formB).get("tag")).toBeNull();

  // 1. Unprevented A.reset(); B submit; edit B; disable button -> B submits synchronously.
  await act(() => {
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual(["note=before&intent=save"]);
  expect(new FormData(formA).get("tag")).toBe("red");

  // 2. Repeat flow with prevented A.reset() -> B still submits synchronously.
  await act(() => setOwner("b"));
  await act(() => {
    comboInput.value = "";
    comboInput.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await act(() => setOwner("a"));
  inputB.value = "before-prevented";
  buttonB.disabled = false;
  await act(() => {
    formA.addEventListener("reset", (event) => event.preventDefault(), {
      once: true,
    });
    formA.reset();
    formB.dispatchEvent(
      new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: buttonB,
      }),
    );
    inputB.value = "after-prevented";
    inputB.dispatchEvent(new InputEvent("input", { bubbles: true }));
    buttonB.disabled = true;
  });
  expect(submissionsB).toEqual([
    "note=before&intent=save",
    "note=before-prevented&intent=save",
  ]);
});
