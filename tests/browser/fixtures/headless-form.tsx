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
  resetRaceEvents: string[];
  resolveResetAndReset: (prevent: boolean) => void;
  resolveResetAfterTicks: (ticks: number) => Promise<void>;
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
  emptyExtResolvers: ((message: string | null) => void)[];
  emptyExtSignals: AbortSignal[];
  splitFormBResolvers: ((message: string | null) => void)[];
  splitFormBSignals: AbortSignal[];
  splitDefaultResolvers: ((message: string | null) => void)[];
  splitDefaultSignals: AbortSignal[];
  removeSplitDefaultTag: (item: string) => void;
  setMainCountValue: (next: number | null) => void;
  removeImmediateFruit: (item: string) => void;
  removeImmediateTag: (item: string) => void;
  removeFormDataFruit: (item: string) => void;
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
  resetRaceEvents: [],
  resolveResetAndReset: () => {},
  resolveResetAfterTicks: async () => {},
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
  emptyExtResolvers: [],
  emptyExtSignals: [],
  splitFormBResolvers: [],
  splitFormBSignals: [],
  splitDefaultResolvers: [],
  splitDefaultSignals: [],
  removeSplitDefaultTag: () => {},
  setMainCountValue: () => {},
  removeImmediateFruit: () => {},
  removeImmediateTag: () => {},
  removeFormDataFruit: () => {},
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
      const serialized = serializeFormData(data);
      bridge.resetRaceEvents.push(`submit:${serialized}`);
      bridge.resetSubmitSignals.push(signal);
      setSubmitCount((n) => n + 1);
      setSubmitted(serialized);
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
        bridge.resolveResetAfterTicks = async (ticks) => {
          const resolve = bridge.resetValidationResolvers.pop();
          resolve?.(null);
          for (let i = 0; i < ticks; i++) await Promise.resolve();
          bridge.resetRaceEvents.push("reset-start");
          formEl.reset();
          bridge.resetRaceEvents.push("reset-end");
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

function EmptyExternalSelectionForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const select = useSelect<string>({
    multiple: true,
    name: "emptyExtSelect",
    defaultValue: [],
  });
  const combo = useCombobox<string>({
    multiple: true,
    name: "emptyExtTag",
    defaultValue: [],
  });
  const form = useForm({
    validate: (_data, signal) => {
      bridge.emptyExtSignals.push(signal);
      return new Promise<string | null>((resolve) => {
        bridge.emptyExtResolvers.push(resolve);
      });
    },
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="empty-external-owner" data-empty-ext-form="" mix={form.root()}>
        <button
          type="submit"
          data-empty-ext-submit=""
          disabled={form.submitting}
        >
          Send Empty External
        </button>
        <span data-empty-ext-output="">
          {submitCount}:{submitted}
        </span>
      </form>
      <button
        type="button"
        aria-label="Empty External Select"
        data-empty-ext-select-trigger=""
        mix={select.trigger()}
      >
        Empty External Select
      </button>
      <div aria-label="Empty External Select" mix={select.popup()}>
        <div data-empty-ext-opt-one="" mix={select.option("one")}>
          First Option
        </div>
      </div>
      {select.value.map((item) => (
        <input
          key={item}
          form="empty-external-owner"
          mix={select.hiddenInput(item)}
        />
      ))}
      <input
        aria-label="Empty External Combo"
        data-empty-ext-combo-input=""
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div data-empty-ext-opt-t1="" mix={combo.option("t1")}>
          First Tag
        </div>
      </div>
      {combo.value.map((item) => (
        <input
          key={item}
          form="empty-external-owner"
          mix={combo.hiddenInput(item)}
        />
      ))}
    </section>
  );
}

function SplitOwnerSelectionForm() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const select = useSelect<string>({
    multiple: true,
    name: "splitSelect",
    defaultValue: [],
  });
  const combo = useCombobox<string>({
    multiple: true,
    name: "splitTag",
    defaultValue: [],
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    validate: (_data, signal) => {
      bridge.splitFormBSignals.push(signal);
      return new Promise<string | null>((resolve) => {
        bridge.splitFormBResolvers.push(resolve);
      });
    },
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="split-owner-a" data-split-form-a="" mix={formA.root()}>
        <button
          type="button"
          aria-label="Split Owner Select"
          data-split-select-trigger=""
          mix={select.trigger()}
        >
          Split Owner Select
        </button>
        <input
          aria-label="Split Owner Combo"
          data-split-combo-input=""
          mix={combo.input()}
        />
      </form>
      <div aria-label="Split Owner Select" mix={select.popup()}>
        <div data-split-select-opt-one="" mix={select.option("one")}>
          Split One
        </div>
      </div>
      <div mix={combo.popup()}>
        <div data-split-combo-opt-t1="" mix={combo.option("t1")}>
          Split Tag 1
        </div>
      </div>
      <form id="split-owner-b" data-split-form-b="" mix={formB.root()}>
        <button
          type="submit"
          data-split-form-b-submit=""
          disabled={formB.submitting}
        >
          Send Split B
        </button>
        <button type="submit" formnovalidate data-split-form-b-skip="">
          Skip Split B
        </button>
        <span data-split-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      {select.value.map((item) => (
        <input key={item} form="split-owner-b" mix={select.hiddenInput(item)} />
      ))}
      {combo.value.map((item) => (
        <input key={item} form="split-owner-b" mix={combo.hiddenInput(item)} />
      ))}
    </section>
  );
}

function OnChangeResetForm() {
  const field = useField({
    validationMode: "onChange",
    validate: (value) => (value === "bad" ? "Bad value" : null),
  });
  const form = useForm({
    fields: [field],
    onSubmit: () => {},
  });
  return (
    <form data-onchange-reset-form="" mix={form.root()}>
      <label mix={field.label()}>Live Check</label>
      <input
        data-onchange-reset-input=""
        defaultValue="ok"
        mix={field.control()}
      />
      {field.invalid && (
        <p data-onchange-reset-error="" mix={field.error()}>
          {field.validationMessage}
        </p>
      )}
    </form>
  );
}

function ImmediateSelectionSubmitForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const fruit = useSelect<string>({
    multiple: true,
    name: "fruit",
    defaultValue: ["apple"],
  });
  const tags = useCombobox<string>({
    multiple: true,
    name: "tag",
    defaultValue: ["red"],
  });
  bridge.removeImmediateFruit = (item) => fruit.remove(item);
  bridge.removeImmediateTag = (item) => tags.remove(item);
  const form = useForm({
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <form data-immediate-remove-form="" mix={form.root()}>
      <button
        type="button"
        aria-label="Quick Produce"
        data-immediate-fruit-trigger=""
        mix={fruit.trigger()}
      >
        Quick Produce
      </button>
      <div aria-label="Quick Produce" mix={fruit.popup()}>
        <div data-immediate-fruit-apple="" mix={fruit.option("apple")}>
          Choice A
        </div>
        <div data-immediate-fruit-pear="" mix={fruit.option("pear")}>
          Choice B
        </div>
      </div>
      {fruit.value.map((item) => (
        <input key={item} mix={fruit.hiddenInput(item)} />
      ))}
      <input
        aria-label="Quick Markers"
        data-immediate-tag-input=""
        mix={tags.input()}
      />
      <div mix={tags.popup()}>
        <div data-immediate-tag-red="" mix={tags.option("red")}>
          m1
        </div>
        <div data-immediate-tag-ripe="" mix={tags.option("ripe")}>
          m2
        </div>
      </div>
      {tags.value.map((item) => (
        <input key={item} mix={tags.hiddenInput(item)} />
      ))}
      <button type="submit">Send Quick</button>
      <span data-immediate-remove-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function FormDataResetForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const form = useForm({
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <form data-formdata-reset-form="" mix={form.root()}>
      <input
        aria-label="Draft Item"
        data-formdata-reset-input=""
        name="item"
        defaultValue="initial"
      />
      <button type="submit" data-formdata-reset-submit="">
        Send Draft
      </button>
      <span data-formdata-reset-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function FormDataEditForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const fruit = useSelect<string>({
    multiple: true,
    name: "fruit",
    defaultValue: ["apple"],
  });
  bridge.removeFormDataFruit = (item) => fruit.remove(item);
  const form = useForm({
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <form data-formdata-edit-form="" mix={form.root()}>
      <input
        aria-label="Required Item"
        data-formdata-edit-input=""
        name="item"
        required
      />
      <button type="button" aria-label="Draft Produce" mix={fruit.trigger()}>
        Draft Produce
      </button>
      <div aria-label="Draft Produce" mix={fruit.popup()}>
        <div mix={fruit.option("apple")}>Draft Option</div>
      </div>
      {fruit.value.map((item) => (
        <input key={item} mix={fruit.hiddenInput(item)} />
      ))}
      <button type="submit" data-formdata-edit-submit="">
        Send Edit
      </button>
      <button type="submit" formnovalidate data-formdata-edit-skip="">
        Skip Edit
      </button>
      <span data-formdata-edit-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function SplitDefaultResetForm() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const combo = useCombobox<string>({
    multiple: true,
    name: "tag",
    defaultValue: ["red"],
  });
  bridge.removeSplitDefaultTag = (item) => combo.remove(item);
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    validate: (_data, signal) => {
      bridge.splitDefaultSignals.push(signal);
      return new Promise<string | null>((resolve) => {
        bridge.splitDefaultResolvers.push(resolve);
      });
    },
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form
        id="split-default-a"
        data-split-default-form-a=""
        mix={formA.root()}
      >
        <input
          aria-label="Split Default Combo"
          data-split-default-combo-input=""
          mix={combo.input()}
        />
      </form>
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>red</div>
      </div>
      <form
        id="split-default-b"
        data-split-default-form-b=""
        mix={formB.root()}
      >
        <button
          type="submit"
          data-split-default-submit=""
          disabled={formB.submitting}
        >
          Send Split Default B
        </button>
        <button type="submit" formnovalidate data-split-default-skip="">
          Skip Split Default B
        </button>
        <span data-split-default-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      {combo.value.map((item) => (
        <input
          key={item}
          form="split-default-b"
          mix={combo.hiddenInput(item)}
        />
      ))}
    </section>
  );
}

function SingleComboAutosaveForm() {
  const [submitted, setSubmitted] = useState("");
  const [submitCount, setSubmitCount] = useState(0);
  const tag = useCombobox<string>({
    name: "tag",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const form = useForm({
    onSubmit: (data) => {
      setSubmitCount((n) => n + 1);
      setSubmitted(serializeFormData(data));
    },
  });
  return (
    <form
      data-autosave-form=""
      mix={[
        form.root(),
        on("input", (event) => {
          const target = event.currentTarget;
          if (target instanceof HTMLFormElement) target.requestSubmit();
        }),
      ]}
    >
      <input
        aria-label="Autosave Tag"
        data-autosave-input=""
        mix={tag.input()}
      />
      <div mix={tag.popup()}>
        <div mix={tag.option("red")}>Red</div>
      </div>
      <input mix={tag.hiddenInput()} />
      <span data-autosave-output="">
        {submitCount}:{submitted}
      </span>
    </form>
  );
}

function ComboFieldOnChangeSection(props: {
  mode: "uncontrolled" | "controlled";
}) {
  const [value, setValue] = useState<string | null>("red");
  const [inputValue, setInputValue] = useState("Red");
  const combo = useCombobox<string>(
    props.mode === "controlled"
      ? {
          name: "tag",
          value,
          onValueChange: (next) => setValue(next),
          inputValue,
          onInputValueChange: (next) => setInputValue(next),
        }
      : {
          name: "tag",
          defaultValue: "red",
          defaultInputValue: "Red",
        },
  );
  const field = useField({
    validationMode: "onChange",
    validate: (current) => (current === "Red" ? null : `Invalid: ${current}`),
  });
  return (
    <section>
      <label mix={field.label()}>Combo Field {props.mode}</label>
      <input
        data-combo-field-input={props.mode}
        mix={[combo.input(), field.control()]}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
      </div>
      <input mix={combo.hiddenInput()} />
      {field.invalid ? (
        <p data-combo-field-error={props.mode} mix={field.error()}>
          {field.validationMessage}
        </p>
      ) : null}
    </section>
  );
}

function IndependentFormsResetSection() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const comboA = useCombobox<string>({
    name: "tagA",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form data-indep-form-a="" mix={formA.root()}>
        <input aria-label="Indep Tag A" mix={comboA.input()} />
        <div mix={comboA.popup()}>
          <div mix={comboA.option("red")}>Red</div>
        </div>
        <input mix={comboA.hiddenInput()} />
      </form>
      <form data-indep-form-b="" mix={formB.root()}>
        <input
          aria-label="Indep Note B"
          data-indep-form-b-input=""
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-indep-form-b-submit=""
          name="intent"
          value="save"
        >
          Send Indep B
        </button>
        <span data-indep-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
    </section>
  );
}

function ReassignedControlResetSection() {
  const [owner, setOwner] = useState<"reassigned-a" | "reassigned-b">(
    "reassigned-b",
  );
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const field = useField();
  const select = useSelect<string>({ name: "movedFruit", defaultValue: "a" });
  const combo = useCombobox<string>({
    name: "movedTag",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="reassigned-a" data-reassigned-form-a="" mix={formA.root()} />
      <form id="reassigned-b" data-reassigned-form-b="" mix={formB.root()}>
        <input
          aria-label="Reassigned Note B"
          data-reassigned-form-b-input=""
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-reassigned-form-b-submit=""
          name="intent"
          value="save"
        >
          Send Reassigned B
        </button>
        <span data-reassigned-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <input
        aria-label="Moved Field"
        data-reassigned-field=""
        form={owner}
        mix={field.control()}
      />
      <button
        aria-label="Moved Select"
        data-reassigned-select=""
        form={owner}
        mix={select.trigger()}
      >
        Moved Fruit
      </button>
      <div mix={select.popup()}>
        <div mix={select.option("a")}>Alpha</div>
      </div>
      <input
        aria-label="Moved Combo"
        data-reassigned-combo=""
        form={owner}
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
      </div>
      <button
        type="button"
        data-reassigned-move=""
        mix={on("click", () => setOwner("reassigned-a"))}
      >
        Move To A
      </button>
    </section>
  );
}

function KeyedControlResetSection() {
  const [owner, setOwner] = useState<"keyed-a" | "keyed-b">("keyed-b");
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const select = useSelect<string>({ name: "keyedFruit", defaultValue: "a" });
  const combo = useCombobox<string>({
    name: "keyedTag",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="keyed-a" data-keyed-form-a="" mix={formA.root()} />
      <form id="keyed-b" data-keyed-form-b="" mix={formB.root()}>
        <input
          aria-label="Keyed Note B"
          data-keyed-form-b-input=""
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-keyed-form-b-submit=""
          name="intent"
          value="save"
        >
          Send Keyed B
        </button>
        <span data-keyed-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        key={`select-${owner}`}
        aria-label="Keyed Select"
        data-keyed-select=""
        form={owner}
        mix={select.trigger()}
      >
        Keyed Fruit
      </button>
      <div mix={select.popup()}>
        <div mix={select.option("a")}>Alpha</div>
      </div>
      <input
        key={`combo-${owner}`}
        aria-label="Keyed Combo"
        data-keyed-combo=""
        form={owner}
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
      </div>
      <button
        type="button"
        data-keyed-move=""
        mix={on("click", () => setOwner("keyed-a"))}
      >
        Move Keyed To A
      </button>
    </section>
  );
}

function RetainedHiddenAfterVisibleMoveSection() {
  const [owner, setOwner] = useState<"kept-a" | "kept-b">("kept-b");
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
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
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="kept-a" data-kept-form-a="" mix={formA.root()} />
      <form id="kept-b" data-kept-form-b="" mix={formB.root()}>
        <span data-kept-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label="Kept Select"
        data-kept-select=""
        form={owner}
        mix={select.trigger()}
      >
        Kept Fruit
      </button>
      <div mix={select.popup()}>
        <div mix={select.option("red")}>Red</div>
      </div>
      {select.value.map((item) => (
        <input
          key={`kept-select-${item}`}
          form="kept-b"
          mix={select.hiddenInput(item)}
        />
      ))}
      <input
        aria-label="Kept Combo"
        data-kept-combo=""
        form={owner}
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
      </div>
      {combo.value.map((item) => (
        <input
          key={`kept-combo-${item}`}
          form="kept-b"
          mix={combo.hiddenInput(item)}
        />
      ))}
      <button
        type="button"
        data-kept-remove=""
        mix={on("click", () => {
          select.remove("red");
          combo.remove("red");
        })}
      >
        Clear Kept Defaults
      </button>
      <button
        type="button"
        data-kept-move=""
        mix={on("click", () => setOwner("kept-a"))}
      >
        Move Kept Visible To A
      </button>
    </section>
  );
}

function PartialRetainedAfterHiddenReassignSection({
  mode,
}: {
  mode: "inplace" | "keyed";
}) {
  const [blueOwner, setBlueOwner] = useState<string>(`partial-${mode}-b`);
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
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
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  const idA = `partial-${mode}-a`;
  const idB = `partial-${mode}-b`;
  return (
    <section data-partial-section={mode}>
      <form id={idA} data-partial-form-a={mode} mix={formA.root()} />
      <form id={idB} data-partial-form-b={mode} mix={formB.root()}>
        <span data-partial-form-b-output={mode}>
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label={`Partial Select ${mode}`}
        form={idA}
        mix={select.trigger()}
      >
        Fruit
      </button>
      <div mix={select.popup()}>
        <div mix={select.option("red")}>Red</div>
        <div mix={select.option("blue")}>Blue</div>
      </div>
      {select.value.map((item) => {
        const owner = item === "blue" ? blueOwner : idB;
        return (
          <input
            key={
              mode === "keyed"
                ? `partial-select-${item}-${owner}`
                : `partial-select-${item}`
            }
            data-partial-select-hidden={`${mode}-${item}`}
            form={owner}
            mix={select.hiddenInput(item)}
          />
        );
      })}
      <input
        aria-label={`Partial Combo ${mode}`}
        form={idA}
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
        <div mix={combo.option("blue")}>Blue</div>
      </div>
      {combo.value.map((item) => {
        const owner = item === "blue" ? blueOwner : idB;
        return (
          <input
            key={
              mode === "keyed"
                ? `partial-combo-${item}-${owner}`
                : `partial-combo-${item}`
            }
            data-partial-combo-hidden={`${mode}-${item}`}
            form={owner}
            mix={combo.hiddenInput(item)}
          />
        );
      })}
      <button
        type="button"
        data-partial-remove={mode}
        mix={on("click", () => {
          select.remove("red");
          combo.remove("red");
        })}
      >
        Remove Partial Red
      </button>
      <button
        type="button"
        data-partial-move={mode}
        mix={on("click", () => setBlueOwner(idA))}
      >
        Move Partial Blue To A
      </button>
    </section>
  );
}

function KeyedHiddenMoveResetSection({
  mode,
}: {
  mode: "default" | "non-default";
}) {
  const idA = `kh-${mode}-a`;
  const idB = `kh-${mode}-b`;
  const [owner, setOwner] = useState<string>(idB);
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const select = useSelect<string>({
    multiple: true,
    name: "fruit",
    defaultValue: mode === "default" ? ["red"] : [],
  });
  const combo = useCombobox<string>({
    multiple: true,
    name: "tag",
    defaultValue: mode === "default" ? ["red"] : [],
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section data-kh-section={mode}>
      <form id={idA} data-kh-form-a={mode} mix={formA.root()} />
      <form id={idB} data-kh-form-b={mode} mix={formB.root()}>
        <input
          aria-label={`KH Note B ${mode}`}
          data-kh-form-b-input={mode}
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-kh-form-b-submit={mode}
          name="intent"
          value="save"
        >
          Submit KH B
        </button>
        <span data-kh-form-b-output={mode}>
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label={`KH Select ${mode}`}
        data-kh-select-trigger={mode}
        form={idA}
        mix={select.trigger()}
      >
        Fruit
      </button>
      <div mix={select.popup()}>
        <div data-kh-select-red={mode} mix={select.option("red")}>
          Red
        </div>
      </div>
      {select.value.map((item) => (
        <input
          key={`kh-select-${item}-${owner}`}
          data-kh-select-hidden={`${mode}-${item}`}
          form={owner}
          mix={select.hiddenInput(item)}
        />
      ))}
      <input
        aria-label={`KH Combo ${mode}`}
        data-kh-combo-input={mode}
        form={idA}
        mix={combo.input()}
      />
      <div mix={combo.popup()}>
        <div data-kh-combo-red={mode} mix={combo.option("red")}>
          Red
        </div>
      </div>
      {combo.value.map((item) => (
        <input
          key={`kh-combo-${item}-${owner}`}
          data-kh-combo-hidden={`${mode}-${item}`}
          form={owner}
          mix={combo.hiddenInput(item)}
        />
      ))}
      <button
        type="button"
        data-kh-move={mode}
        mix={on("click", () => setOwner(idA))}
      >
        Move KH Hidden To A
      </button>
    </section>
  );
}

function NonDefaultPartialRemoveResetSection() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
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
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="r13-nondef-a" data-r13-nondef-form-a="" mix={formA.root()} />
      <form id="r13-nondef-b" data-r13-nondef-form-b="" mix={formB.root()}>
        <input
          aria-label="R13 NonDef Note B"
          data-r13-nondef-form-b-input=""
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-r13-nondef-form-b-submit=""
          name="intent"
          value="save"
        >
          Submit R13 NonDef B
        </button>
        <span data-r13-nondef-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label="R13 NonDef Select"
        data-r13-nondef-select-trigger=""
        form="r13-nondef-a"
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
          key={`r13-nondef-select-${item}`}
          data-r13-nondef-select-hidden={item}
          form={item === "red" ? "r13-nondef-b" : "r13-nondef-a"}
          mix={select.hiddenInput(item)}
        />
      ))}
      <input
        aria-label="R13 NonDef Combo"
        data-r13-nondef-combo-input=""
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
          key={`r13-nondef-combo-${item}`}
          data-r13-nondef-combo-hidden={item}
          form={item === "red" ? "r13-nondef-b" : "r13-nondef-a"}
          mix={combo.hiddenInput(item)}
        />
      ))}
      <button
        type="button"
        data-r13-nondef-remove=""
        mix={on("click", () => {
          select.remove("red");
          combo.remove("red");
        })}
      >
        Remove NonDef Red
      </button>
    </section>
  );
}

function IndexKeyedDefaultReuseResetSection() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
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
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="r13-idx-a" data-r13-idx-form-a="" mix={formA.root()} />
      <form id="r13-idx-b" data-r13-idx-form-b="" mix={formB.root()}>
        <span data-r13-idx-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label="R13 Index Select"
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
            data-r13-idx-select-slot={index}
            form={item === "red" ? "r13-idx-b" : "r13-idx-a"}
            mix={select.hiddenInput(item)}
          />
        ))}
      </div>
      <input
        aria-label="R13 Index Combo"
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
            data-r13-idx-combo-slot={index}
            form={item === "red" ? "r13-idx-b" : "r13-idx-a"}
            mix={combo.hiddenInput(item)}
          />
        ))}
      </div>
      <button
        type="button"
        data-r13-idx-remove=""
        mix={on("click", () => {
          select.remove("red");
          combo.remove("red");
        })}
      >
        Remove Index Red
      </button>
    </section>
  );
}

function SingleConditionalComboResetSection() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const combo = useCombobox<string>({
    name: "tag",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="r15-s1-a" data-r15-s1-form-a="" mix={formA.root()}>
        <input
          aria-label="R15 Single Combo"
          data-r15-s1-input=""
          mix={combo.input()}
        />
      </form>
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
        <div mix={combo.option("blue")}>Blue</div>
      </div>
      <form id="r15-s1-b" data-r15-s1-form-b="" mix={formB.root()}>
        <span data-r15-s1-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      {combo.value !== null && (
        <input
          data-r15-s1-hidden=""
          form="r15-s1-b"
          mix={combo.hiddenInput()}
        />
      )}
    </section>
  );
}

function SingleKeyedSelectResetSection() {
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const select = useSelect<string>({
    name: "fruit",
    defaultValue: "red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="r15-s2-a" data-r15-s2-form-a="" mix={formA.root()} />
      <form id="r15-s2-b" data-r15-s2-form-b="" mix={formB.root()}>
        <span data-r15-s2-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <button
        aria-label="R15 Single Select"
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
    </section>
  );
}

function SingleEmptyMovedHiddenResetSection() {
  const [owner, setOwner] = useState<"a" | "b">("b");
  const [submittedB, setSubmittedB] = useState("");
  const [submitCountB, setSubmitCountB] = useState(0);
  const combo = useCombobox<string>({
    name: "tag",
    defaultValue: "red",
    defaultInputValue: "Red",
  });
  const formA = useForm({ onSubmit: () => {} });
  const formB = useForm({
    onSubmit: (data) => {
      setSubmitCountB((n) => n + 1);
      setSubmittedB(serializeFormData(data));
    },
  });
  return (
    <section>
      <form id="r15-s3-a" data-r15-s3-form-a="" mix={formA.root()}>
        <input
          aria-label="R15 Moved Empty Combo"
          data-r15-s3-input=""
          mix={combo.input()}
        />
      </form>
      <div mix={combo.popup()}>
        <div mix={combo.option("red")}>Red</div>
      </div>
      <form id="r15-s3-b" data-r15-s3-form-b="" mix={formB.root()}>
        <input
          aria-label="R15 Note B"
          data-r15-s3-form-b-input=""
          name="note"
          defaultValue="before"
        />
        <button
          type="submit"
          data-r15-s3-form-b-submit=""
          name="intent"
          value="save"
        >
          Send R15 B
        </button>
        <span data-r15-s3-form-b-output="">
          {submitCountB}:{submittedB}
        </span>
      </form>
      <input
        data-r15-s3-hidden=""
        form={owner === "b" ? "r15-s3-b" : "r15-s3-a"}
        mix={combo.hiddenInput()}
      />
      <button
        type="button"
        data-r15-s3-move-a=""
        mix={on("click", () => setOwner("a"))}
      >
        Move R15 Hidden A
      </button>
      <button
        type="button"
        data-r15-s3-move-b=""
        mix={on("click", () => setOwner("b"))}
      >
        Move R15 Hidden B
      </button>
    </section>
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
  bridge.setMainCountValue = (next) => count.setValue(next);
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
      <form data-main-form="" mix={form.root()}>
        <label mix={field.label()}>Count</label>
        <input mix={[field.control(), count.input()]} />
        <span data-main-count-value="">{count.value ?? "empty"}</span>
        {field.invalid && (
          <p data-main-count-error="" mix={field.error()}>
            {field.validationMessage}
          </p>
        )}
        <button mix={count.increment()}>More</button>
        <button mix={count.decrement()}>Less</button>
        <button aria-label="Fruit" mix={fruit.trigger()}>
          Fruit
        </button>
        <div aria-label="Fruit" mix={fruit.popup()}>
          <div data-main-fruit-apple="" mix={fruit.option("apple")}>
            Apple
          </div>
          <div data-main-fruit-pear="" mix={fruit.option("pear")}>
            Pear
          </div>
        </div>
        {fruit.value.map((item) => (
          <input key={item} mix={fruit.hiddenInput(item)} />
        ))}
        <input aria-label="Tags" data-main-tag-input="" mix={tags.input()} />
        <div mix={tags.popup()}>
          {["red", "ripe"]
            .filter((tag) => tag.startsWith(tags.inputValue))
            .map((tag) => (
              <div key={tag} data-main-tag={tag} mix={tags.option(tag)}>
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
      <EmptyExternalSelectionForm />
      <SplitOwnerSelectionForm />
      <OnChangeResetForm />
      <ImmediateSelectionSubmitForm />
      <FormDataResetForm />
      <FormDataEditForm />
      <SplitDefaultResetForm />
      <SingleComboAutosaveForm />
      <ComboFieldOnChangeSection mode="uncontrolled" />
      <ComboFieldOnChangeSection mode="controlled" />
      <IndependentFormsResetSection />
      <ReassignedControlResetSection />
      <KeyedControlResetSection />
      <RetainedHiddenAfterVisibleMoveSection />
      <PartialRetainedAfterHiddenReassignSection mode="inplace" />
      <PartialRetainedAfterHiddenReassignSection mode="keyed" />
      <KeyedHiddenMoveResetSection mode="default" />
      <KeyedHiddenMoveResetSection mode="non-default" />
      <NonDefaultPartialRemoveResetSection />
      <IndexKeyedDefaultReuseResetSection />
      <SingleConditionalComboResetSection />
      <SingleKeyedSelectResetSection />
      <SingleEmptyMovedHiddenResetSection />
    </>
  );
}

flushSync(() =>
  createRoot(document.getElementById("fixture")!).render(<Example />),
);
