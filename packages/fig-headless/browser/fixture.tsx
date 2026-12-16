/** @jsxImportSource @bgub/fig-dom */
import { useState } from "@bgub/fig";
import { createPortal, createRoot, flushSync, on } from "@bgub/fig-dom";
import { useCommand } from "@bgub/fig-headless/command";
import { useField } from "@bgub/fig-headless/field";
import { useListbox } from "@bgub/fig-headless/listbox";
import { useMenu, useMenubar } from "@bgub/fig-headless/menu";
import { useMenuSubmenu } from "@bgub/fig-headless/menu/submenu";
import { useContextMenu } from "@bgub/fig-headless/menu/context-menu";
import { useNumberField } from "@bgub/fig-headless/number-field";
import { usePopover } from "@bgub/fig-headless/popover";
import { usePopupPosition } from "@bgub/fig-headless/popup/position";
import { useSelect } from "@bgub/fig-headless/select";

function Numbers() {
  const count = useNumberField({ min: 0, max: 20, defaultValue: 5 });
  const raw = useNumberField({
    min: 0,
    max: 5,
    allowOutOfRange: true,
    snapOnStep: false,
    largeStep: 2,
  });
  const field = useField();
  return (
    <>
      <input aria-label="Count" mix={count.input()} />
      <button mix={count.increment()}>More</button>
      <button mix={count.decrement()}>Less</button>
      <input
        aria-label="Raw"
        aria-invalid="true"
        mix={[field.control(), raw.input()]}
      />
    </>
  );
}

function NumericDefaults() {
  const [changes, setChanges] = useState(0);
  const onValueChange = () => setChanges((count) => count + 1);
  const amount = useNumberField({ value: 9.99, onValueChange });
  const overflow = useNumberField({ value: 99, max: 20, onValueChange });
  const offset = useNumberField({ defaultValue: 7, step: 5 });
  return (
    <>
      <input aria-label="Amount" mix={amount.input()} />
      <input aria-label="Overflow" mix={overflow.input()} />
      <output>{changes}</output>
      <input aria-label="Offset" mix={offset.input()} />
      <button mix={offset.increment()}>Increment</button>
    </>
  );
}

function Choices() {
  const [disabled, setDisabled] = useState("");
  const select = useSelect<string>({
    defaultValue: null,
    name: "single",
    disabled: disabled === "root",
  });
  const multi = useSelect<string>({
    multiple: true,
    name: "many",
    disabled: disabled === "root",
  });
  const list = useListbox({ multiple: true });
  const options = ["A", "B", "C"];
  return (
    <form>
      <button disabled={disabled === "trigger"} mix={select.trigger()}>
        {select.value ?? "Single"}
      </button>
      <div mix={select.popup()}>
        {options.map((value) => (
          <div mix={select.option(value)}>{value}</div>
        ))}
      </div>
      <input mix={select.hiddenInput()} />
      <input aria-label="Next" />
      <button disabled={disabled === "trigger"} mix={multi.trigger()}>
        Many
      </button>
      <div mix={multi.popup()}>
        {options.map((value) => (
          <div mix={multi.option(value)}>{value}</div>
        ))}
      </div>
      {multi.value.map((value) => (
        <input mix={multi.hiddenInput(value)} />
      ))}
      {["trigger", "root", "enable"].map((mode) => (
        <button type="button" mix={on("click", () => setDisabled(mode))}>
          {mode}
        </button>
      ))}
      <div aria-label="List" mix={list.root()}>
        {options.map((value) => (
          <div mix={list.option(value)}>{value}</div>
        ))}
      </div>
    </form>
  );
}

function Actions() {
  const [action, setAction] = useState("");
  const menu = useMenu<string>();
  const history = useContextMenu<string>();
  return (
    <>
      <button mix={menu.trigger()}>Actions</button>
      <div mix={menu.menu()}>
        <button
          mix={menu.item("copy", { onSelect: (value) => setAction(value) })}
        >
          Copy
        </button>
        <button
          mix={menu.checkboxItem("pin", {
            checked: false,
            onSelect: (value) => setAction(value),
          })}
        >
          Pin
        </button>
        <button
          mix={menu.radioItem("sort", {
            checked: false,
            onSelect: (value) => setAction(value),
          })}
        >
          Sort
        </button>
      </div>
      <button mix={history.trigger()}>History</button>
      <div mix={history.menu()}>
        <button mix={history.item("back")}>Back</button>
        <button mix={history.item("forward", { disabled: true })}>
          Forward
        </button>
        <button
          mix={history.item("reload", {
            onSelect: (value) => setAction(value),
          })}
        >
          Reload
        </button>
      </div>
      <output>{action}</output>
    </>
  );
}

function Bar() {
  const bar = useMenubar();
  const file = useMenu();
  const recent = useMenuSubmenu(file, "recent");
  const edit = useMenu();
  return (
    <>
      <div aria-label="Editor" mix={bar.root()}>
        <button mix={bar.trigger(file)}>File</button>
        <div mix={file.menu()}>
          <button mix={file.item("new")}>New</button>
          <button mix={recent.trigger()}>Recent</button>
          <div mix={recent.menu()}>
            <button mix={recent.item("doc")}>Document</button>
          </div>
        </div>
        <button mix={bar.trigger(edit)}>Edit</button>
        <div mix={edit.menu()}>
          <button mix={edit.item("undo")}>Undo</button>
        </div>
      </div>
      <input aria-label="Next" />
    </>
  );
}

function Panel() {
  const popup = usePopover();
  const position = usePopupPosition({ open: popup.open });
  const plain = usePopover();
  return (
    <>
      <input aria-label="Before" />
      <button mix={[popup.trigger(), position.anchor()]}>Filters</button>
      <div class="positioner" mix={[popup.popover(), position.popup()]}>
        <div class="surface">
          <h2 mix={popup.title()}>Title</h2>
          <p mix={popup.description()}>Description</p>
          <input autofocus aria-label="Filter" />
          <div style={{ height: "1200px" }} />
        </div>
      </div>
      <input aria-label="After" />
      <button mix={plain.trigger()}>Plain</button>
      <div aria-label="Plain" mix={plain.popover()}>
        Panel
      </div>
    </>
  );
}

function Nested() {
  const panel = usePopover();
  const menu = useMenu();
  const child = usePopover();
  const peer = usePopover();
  return (
    <>
      <button mix={panel.trigger()}>Panel</button>
      {createPortal(
        <div aria-label="Panel" mix={panel.popover()}>
          <button mix={menu.trigger()}>Actions</button>
          {createPortal(
            <div mix={menu.menu()}>
              <button mix={menu.item("copy")}>Copy</button>
              <button mix={menu.item("paste")}>Paste</button>
            </div>,
            document.body,
          )}
          <button mix={child.trigger()}>Edit</button>
          {createPortal(
            <div aria-label="Editor" mix={child.popover()}>
              <input autofocus aria-label="Name" />
            </div>,
            document.body,
          )}
        </div>,
        document.body,
      )}
      <input aria-label="Outside" />
      <button mix={peer.trigger()}>Help</button>
      <div aria-label="Help" mix={peer.popover()}>
        <input autofocus aria-label="Search" />
      </div>
    </>
  );
}

const items = [
  { label: "Copy", value: 1 },
  { label: "Paste", value: 2, disabled: true },
  { label: "Save", value: 3 },
  { label: "Save as", value: 4 },
];
function Commands() {
  const [action, setAction] = useState("");
  const command = useCommand({
    items,
    onAction: (item) => setAction(item.label),
  });
  return (
    <>
      <input aria-label="Commands" mix={command.input()} />
      <div mix={command.list()}>
        {items.map((item) => (
          <button mix={command.item(item)}>{item.label}</button>
        ))}
      </div>
      <output>{action}</output>
    </>
  );
}
const examples = {
  Nested,
  NumericDefaults,
  Numbers,
  Choices,
  Actions,
  Bar,
  Panel,
  Commands,
};
const host = document.querySelector("main")!;
const Example = examples[host.id as keyof typeof examples];
flushSync(() => createRoot(host).render(<Example />));
