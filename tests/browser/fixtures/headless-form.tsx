/** @jsxImportSource @bgub/fig-dom */
import { useState } from "@bgub/fig";
import { createRoot, flushSync, on } from "@bgub/fig-dom";
import { useField } from "@bgub/fig-headless/field";
import { useForm } from "@bgub/fig-headless/form";
import { useNumberField } from "@bgub/fig-headless/number-field";
import { useSelect } from "@bgub/fig-headless/select";
import { useCombobox } from "@bgub/fig-headless/combobox";

interface HeadlessFormTestBridge {
  blurResolvers: Record<
    "field-first" | "number-first",
    ((message: string | null) => void)[]
  >;
  selectionResolvers: ((message: string | null) => void)[];
  selectionSignals: AbortSignal[];
  selectionSubmitResolvers: (() => void)[];
  selectionSubmitSignals: AbortSignal[];
  selectionSubmitAsync: boolean;
  resetValidationResolvers: ((message: string | null) => void)[];
  resetSubmitResolvers: (() => void)[];
  resetSubmitSignals: AbortSignal[];
  resetSubmitAsync: boolean;
  resolveResetAndReset: (prevent: boolean) => void;
  extValidationResolvers: ((message: string | null) => void)[];
  extValidationSignals: AbortSignal[];
  extSubmitResolvers: (() => void)[];
  extSubmitSignals: AbortSignal[];
  extSubmitAsync: boolean;
  resetBtnResolvers: ((message: string | null) => void)[];
  resetBtnSignals: AbortSignal[];
  resetBtnSubmitResolvers: (() => void)[];
  resetBtnSubmitSignals: AbortSignal[];
  resetBtnSubmitAsync: boolean;
  figStopProp: boolean;
  figPreventReset: boolean;
  resolveBtnValidationAndQueuedReset: () => void;
}

declare global {
  interface Window {
    __headlessFormTest: HeadlessFormTestBridge;
  }
}

const bridge: HeadlessFormTestBridge = {
  blurResolvers: { "field-first": [], "number-first": [] },
  selectionResolvers: [],
  selectionSignals: [],
  selectionSubmitResolvers: [],
  selectionSubmitSignals: [],
  selectionSubmitAsync: false,
  resetValidationResolvers: [],
  resetSubmitResolvers: [],
  resetSubmitSignals: [],
  resetSubmitAsync: false,
  resolveResetAndReset: () => {},
  extValidationResolvers: [],
  extValidationSignals: [],
  extSubmitResolvers: [],
  extSubmitSignals: [],
  extSubmitAsync: false,
  resetBtnResolvers: [],
  resetBtnSignals: [],
  resetBtnSubmitResolvers: [],
  resetBtnSubmitSignals: [],
  resetBtnSubmitAsync: false,
  figStopProp: false,
  figPreventReset: false,
  resolveBtnValidationAndQueuedReset: () => {},
};
window.__headlessFormTest = bridge;

function serializeFormData(data: FormData): string {
  return new URLSearchParams(
    [...data].map(([key, value]) => [
      key,
      typeof value === "string" ? value : value.name,
    ]),
  ).toString();
}

function BlurNormForm(props: { order: "field-first" | "number-first" }) {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const count = useNumberField({ name: "amount", step: 0.01 });
  const field = useField({
    validationMode: "onBlur",
    validate: () =>
      new Promise<string | null>((resolve) => {
        bridge.blurResolvers[props.order].push(resolve);
      }),
  });
  const form = useForm({
    fields: [field],
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <form data-blur-form={props.order} mix={form.root()}>
      <label mix={field.label()}>Amount {props.order}</label>
      <input
        data-blur-input={props.order}
        mix={
          props.order === "field-first"
            ? [field.control(), count.input()]
            : [count.input(), field.control()]
        }
      />
      <input
        type="text"
        aria-label={`Next ${props.order}`}
        data-blur-next={props.order}
      />
      <button type="submit">Submit {props.order}</button>
      {field.invalid && (
        <p data-blur-error={props.order} mix={field.error()}>
          {field.validationMessage}
        </p>
      )}
      <span data-blur-output={props.order}>
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function SelectionRaceForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const fruit = useSelect<string>({
    multiple: true,
    name: "fruit",
    defaultValue: ["a"],
  });
  const tags = useCombobox<string>({
    multiple: true,
    name: "tag",
    defaultValue: ["t1"],
  });
  const form = useForm({
    validate: (_data, signal) => {
      bridge.selectionSignals.push(signal);
      return new Promise<string | null>((resolve) => {
        bridge.selectionResolvers.push(resolve);
      });
    },
    onSubmit: (data, signal) => {
      bridge.selectionSubmitSignals.push(signal);
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
      if (bridge.selectionSubmitAsync) {
        return new Promise<void>((resolve) => {
          bridge.selectionSubmitResolvers.push(resolve);
        });
      }
      return undefined;
    },
  });
  return (
    <form data-selection-form="" mix={form.root()}>
      <button type="button" aria-label="Choices" mix={fruit.trigger()}>
        Choices
      </button>
      <div aria-label="Choices" mix={fruit.popup()}>
        <div mix={fruit.option("a")}>Alpha</div>
        <div mix={fruit.option("b")}>Beta</div>
      </div>
      {fruit.value.map((item) => (
        <input key={item} mix={fruit.hiddenInput(item)} />
      ))}
      <input aria-label="Labels" mix={tags.input()} />
      <div mix={tags.popup()}>
        {["t1", "t2"]
          .filter((tag) => tag.startsWith(tags.inputValue))
          .map((tag) => (
            <div key={tag} mix={tags.option(tag)}>
              {tag}
            </div>
          ))}
      </div>
      {tags.value.map((tag) => (
        <input key={tag} mix={tags.hiddenInput(tag)} />
      ))}
      <button type="submit" data-selection-submit="" disabled={form.submitting}>
        Send Selection
      </button>
      <span data-selection-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function ResetRaceForm() {
  const [submitCount, setSubmitCount] = useState(0);
  const [submitted, setSubmitted] = useState("");
  const form = useForm({
    validate: () => {
      if (bridge.resetSubmitAsync) return null;
      return new Promise<string | null>((resolve) => {
        bridge.resetValidationResolvers.push(resolve);
      });
    },
    onSubmit: (data, signal) => {
      bridge.resetSubmitSignals.push(signal);
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
      if (bridge.resetSubmitAsync) {
        return new Promise<void>((resolve) => {
          bridge.resetSubmitResolvers.push(resolve);
        });
      }
      return undefined;
    },
  });
  return (
    <form
      data-reset-race-form=""
      bind={(node) => {
        const formEl = node as HTMLFormElement;
        bridge.resolveResetAndReset = (prevent) => {
          if (prevent) {
            formEl.addEventListener(
              "reset",
              (event) => event.preventDefault(),
              { once: true },
            );
          }
          const resolve = bridge.resetValidationResolvers.pop();
          resolve?.(null);
          formEl.reset();
        };
      }}
      mix={form.root()}
    >
      <input aria-label="Race Item" name="item" defaultValue="initial" />
      <button type="submit" data-reset-submit="" disabled={form.submitting}>
        Send Race
      </button>
      <span data-reset-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function ExternalSelectionForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const [selected, setSelected] = useState<readonly string[]>(["one"]);
  const combo = useCombobox<string>({
    name: "extCombo",
    defaultValue: "a",
    defaultInputValue: "Alpha",
  });
  const select = useSelect<string>({
    multiple: true,
    name: "extSelect",
    value: selected,
    onValueChange: setSelected,
  });
  const form = useForm({
    validate: (_data, signal) => {
      bridge.extValidationSignals.push(signal);
      return new Promise<string | null>((resolve) => {
        bridge.extValidationResolvers.push(resolve);
      });
    },
    onSubmit: (data, signal) => {
      bridge.extSubmitSignals.push(signal);
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
      if (bridge.extSubmitAsync) {
        return new Promise<void>((resolve) => {
          bridge.extSubmitResolvers.push(resolve);
        });
      }
      return undefined;
    },
  });
  return (
    <section>
      <form id="external-owner" data-ext-form="" mix={form.root()}>
        <button type="submit" data-ext-submit="" disabled={form.submitting}>
          Send External
        </button>
        <span data-ext-output="">
          {submitCount}:{submitted}
        </span>
      </form>
      <input
        form="external-owner"
        aria-label="External Combo"
        data-ext-combo-input=""
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("a")}>Alpha</div>
        <div mix={combo.option("b")}>Beta</div>
      </div>
      <input form="external-owner" mix={combo.hiddenInput()} />
      <button type="button" aria-label="External Select" mix={select.trigger()}>
        External Select
      </button>
      <div aria-label="External Select" mix={select.popup()}>
        <div mix={select.option("one")}>One</div>
      </div>
      {select.value.map((item) => (
        <input
          key={item}
          form="external-owner"
          mix={select.hiddenInput(item)}
        />
      ))}
      <button
        type="button"
        data-ext-clear-select=""
        mix={on("click", () => setSelected([]))}
      >
        Clear External Select
      </button>
    </section>
  );
}

function ResetButtonForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const qty = useNumberField({ name: "qty", defaultValue: 1 });
  const form = useForm({
    validate: (_data, signal) => {
      bridge.resetBtnSignals.push(signal);
      if (bridge.resetBtnSubmitAsync) return null;
      return new Promise<string | null>((resolve) => {
        bridge.resetBtnResolvers.push(resolve);
      });
    },
    onSubmit: (data, signal) => {
      bridge.resetBtnSubmitSignals.push(signal);
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
      if (bridge.resetBtnSubmitAsync) {
        return new Promise<void>((resolve) => {
          bridge.resetBtnSubmitResolvers.push(resolve);
        });
      }
      return undefined;
    },
  });
  return (
    <form
      data-reset-btn-form=""
      bind={(node) => {
        const formEl = node as HTMLFormElement;
        bridge.resolveBtnValidationAndQueuedReset = () => {
          const resolve = bridge.resetBtnResolvers.pop();
          resolve?.(null);
          queueMicrotask(() => formEl.reset());
        };
      }}
      mix={[
        form.root(),
        on("reset", (event) => {
          if (bridge.figStopProp) event.stopPropagation();
          if (bridge.figPreventReset) event.preventDefault();
        }),
      ]}
    >
      <input aria-label="Reset Qty" data-reset-qty="" mix={qty.input()} />
      <span data-reset-qty-value="">{qty.value ?? "empty"}</span>
      <button type="submit" data-reset-btn-submit="" disabled={form.submitting}>
        Submit Qty
      </button>
      <button type="reset" data-reset-btn-reset="">
        Restore Qty
      </button>
      <span data-reset-btn-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function Example() {
  const [result, setResult] = useState("");
  const count = useNumberField({
    name: "count",
    min: 0,
    max: 1,
    step: 0.1,
    defaultValue: 0.2,
  });
  const field = useField({
    required: true,
    validate: async (value) => (value === "0" ? "Choose more than zero" : null),
  });
  const form = useForm({
    fields: [field],
    onSubmit: (data) =>
      setResult(
        new URLSearchParams(
          [...data].map(([key, value]) => [
            key,
            typeof value === "string" ? value : value.name,
          ]),
        ).toString(),
      ),
  });
  const fruit = useSelect<string>({ multiple: true, name: "fruit" });
  const tags = useCombobox<string>({ multiple: true, name: "tag" });
  const [priceLog, setPriceLog] = useState<string[]>([]);
  const price = useNumberField({
    name: "price",
    step: 0.01,
    onValueChange: (value, details) => {
      setPriceLog((items) => [...items, String(value)]);
      if (value === null) details.cancel();
    },
  });
  const badField = useField();
  const badNumber = useNumberField({ name: "bad", step: 0.01 });
  const badForm = useForm({
    fields: [badField],
    onSubmit: () => setResult("bad-submitted"),
  });
  return (
    <>
      <form mix={form.root()}>
        <label mix={field.label()}>Count</label>
        <input mix={[field.control(), count.input()]} />
        {field.invalid && <p mix={field.error()}>{field.validationMessage}</p>}
        <button mix={count.increment()}>More</button>
        <button mix={count.decrement()}>Less</button>
        <button aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div mix={fruit.option("apple")}>Apple</div>
          <div mix={fruit.option("pear")}>Pear</div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <input aria-label="Tags" mix={tags.input()} />
        <div mix={tags.popup()}>
          {["red", "ripe"]
            .filter((tag) => tag.startsWith(tags.inputValue))
            .map((tag) => (
              <div key={tag} mix={tags.option(tag)}>
                {tag}
              </div>
            ))}
        </div>
        {tags.value.map((tag) => (
          <div key={tag}>
            <input mix={tags.hiddenInput(tag)} />
            <button type="button" mix={on("click", () => tags.remove(tag))}>
              Remove {tag}
            </button>
          </div>
        ))}
        <button type="submit">Save</button>
        <button type="reset">Reset</button>
        <output>{result}</output>
      </form>
      <section>
        <input aria-label="Price" mix={price.input()} />
        <span data-price-value="">{price.value ?? "empty"}</span>
        <span data-price-log="">{priceLog.join(",")}</span>
      </section>
      <form data-bad-form="" mix={badForm.root()}>
        <label mix={badField.label()}>Bad Input</label>
        <input mix={[badField.control(), badNumber.input()]} />
        {badField.invalid && (
          <p data-bad-error="" mix={badField.error()}>
            {badField.validationMessage}
          </p>
        )}
        <button type="submit">Submit Bad</button>
        <button type="button" mix={on("click", () => badNumber.setValue(null))}>
          Clear Bad
        </button>
      </form>
      <BlurNormForm order="field-first" />
      <BlurNormForm order="number-first" />
      <SelectionRaceForm />
      <ResetRaceForm />
      <ExternalSelectionForm />
      <ResetButtonForm />
    </>
  );
}

flushSync(() =>
  createRoot(document.getElementById("fixture")!).render(<Example />),
);
