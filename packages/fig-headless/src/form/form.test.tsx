// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot, on } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { expect, it, vi, onTestFinished } from "vitest";
import { useField, type FieldOptions } from "../field/field.tsx";
import { useNumberField } from "../number-field/number-field.tsx";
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
