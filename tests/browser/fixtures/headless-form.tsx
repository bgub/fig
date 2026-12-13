/** @jsxImportSource @bgub/fig-dom */
import { useState } from "@bgub/fig";
import { createRoot, flushSync, on } from "@bgub/fig-dom";
import { useField } from "@bgub/fig-headless/field";
import { useForm } from "@bgub/fig-headless/form";
import { useNumberField } from "@bgub/fig-headless/number-field";
import { useSelect } from "@bgub/fig-headless/select";
import { useCombobox } from "@bgub/fig-headless/combobox";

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
    </>
  );
}

flushSync(() =>
  createRoot(document.getElementById("fixture")!).render(<Example />),
);
