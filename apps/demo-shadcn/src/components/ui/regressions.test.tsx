// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot, type FigRoot, on } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { cn } from "../../lib/utils.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogTitle,
  Badge,
  Button,
  CardAction,
  Combobox,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyDescription,
  InputGroup,
  InputGroupInput,
  InputGroupTextarea,
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
  MultiCombobox,
  MultiSelect,
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  RangeSlider,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  createToastStore,
} from "./index.ts";

const roots: FigRoot[] = [];

async function render(node: FigNode): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(() => {
    root.render(node);
  });
  return container;
}

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) await act(() => root.unmount());
  }
  document.body.replaceChildren();
});

function classes(el: Element | null): string[] {
  return (el?.getAttribute("class") ?? "").split(/\s+/);
}

async function keydown(
  target: Element,
  key: string,
  init: KeyboardEventInit = {},
): Promise<KeyboardEvent> {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key,
    ...init,
  });
  await act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  await act(() => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("cn() Tailwind conflict resolution", () => {
  it("lets the later utility win within a group", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
    expect(cn("text-sm text-muted-foreground", false, ["text-lg"])).toBe(
      "text-muted-foreground text-lg",
    );
  });

  it("InputGroupInput/Textarea strip Input's focus and invalid rings", async () => {
    const container = await render(
      <InputGroup>
        <InputGroupInput aria-label="Search" />
        <InputGroupTextarea aria-label="Notes" />
      </InputGroup>,
    );
    for (const control of container.querySelectorAll(
      "[data-slot=input-group-control]",
    )) {
      const list = classes(control);
      expect(list).toContain("focus-visible:ring-0");
      expect(list).not.toContain("focus-visible:ring-[3px]");
      expect(list).toContain("ring-0");
      expect(list).toContain("aria-invalid:ring-0");
      expect(list).not.toContain("aria-invalid:ring-[3px]");
    }
  });

  it("Button and Badge destructive focus rings beat the neutral ring", async () => {
    const container = await render(
      <>
        <Button variant="destructive">Delete</Button>
        <Badge variant="destructive">Failed</Badge>
      </>,
    );
    for (const el of [
      container.querySelector("[data-slot=button]"),
      container.querySelector("[data-slot=badge]"),
    ]) {
      const list = classes(el);
      expect(list).toContain("focus-visible:ring-destructive/20");
      expect(list).not.toContain("focus-visible:ring-ring/50");
    }
  });

  it("CardAction keeps both row-span-2 and row-start-1", async () => {
    const container = await render(<CardAction>Edit</CardAction>);
    const list = classes(container.querySelector("[data-slot=card-action]"));
    expect(list).toContain("row-span-2");
    expect(list).toContain("row-start-1");
  });

  it("EmptyDescription keeps its color and its size/leading", async () => {
    const container = await render(<EmptyDescription>None</EmptyDescription>);
    const list = classes(
      container.querySelector("[data-slot=empty-description]"),
    );
    expect(list).toContain("text-muted-foreground");
    expect(list).toContain("text-sm/relaxed");
  });
});

describe("interaction regressions", () => {
  it("runs the latest per-item menu onSelect handler", async () => {
    const calls: string[] = [];
    function Demo(): FigNode {
      const [label, setLabel] = useState("first");
      return (
        <>
          <button
            data-testid="rename"
            mix={on("click", () => setLabel("second"))}
            type="button"
          >
            rename
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => calls.push(label)} value="run">
                Run
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      );
    }
    const container = await render(<Demo />);
    await act(() =>
      container
        .querySelector<HTMLButtonElement>("[data-testid=rename]")!
        .click(),
    );
    const item = container.querySelector<HTMLButtonElement>(
      "[data-slot=dropdown-menu-item]",
    )!;
    await act(() => item.click());
    expect(calls).toEqual(["second"]);
  });

  it("Combobox shows its selected label, lists every item, and reverts junk text", async () => {
    const items = [
      { label: "Fig", value: "fig" },
      { label: "Astro", value: "astro" },
      { label: "Remix", value: "remix" },
    ];
    const container = await render(
      <Combobox aria-label="Framework" defaultValue="fig" items={items} />,
    );
    const input = container.querySelector<HTMLInputElement>(
      "[data-slot=combobox-input]",
    )!;
    // The label resolves from the value without a defaultInputValue.
    expect(input.value).toBe("Fig");
    // Opening with a selection does not filter by the selected label.
    expect(container.querySelectorAll("[data-slot=combobox-item]").length).toBe(
      3,
    );

    await type(input, "zzz");
    expect(
      container.querySelector("[data-slot=combobox-empty]"),
    ).not.toBeNull();

    await act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
      );
    });
    // Escape closes; the committed selection's label comes back.
    expect(input.value).toBe("Fig");
    expect(container.querySelectorAll("[data-slot=combobox-item]").length).toBe(
      3,
    );
  });

  it("MultiCombobox removes the last chip on Backspace and exposes its id", async () => {
    const items = [
      { label: "Apple", value: "apple" },
      { label: "Banana", value: "banana" },
    ];
    const container = await render(
      <>
        <label for="fruits">Fruits</label>
        <MultiCombobox
          defaultValue={["apple", "banana"]}
          id="fruits"
          items={items}
        />
      </>,
    );
    const input = container.querySelector<HTMLInputElement>("#fruits")!;
    expect(input.getAttribute("data-slot")).toBe("combobox-input");
    await act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Backspace" }),
      );
    });
    const chips = [
      ...container.querySelectorAll("[data-slot=combobox-chip]"),
    ].map((chip) => chip.textContent);
    expect(chips).toEqual(["Apple"]);
  });

  it("MultiSelect chips are buttons outside the trigger", async () => {
    const container = await render(
      <MultiSelect defaultValue={["a", "b"]} labels={{ a: "Alpha", b: "Beta" }}>
        <SelectTrigger aria-label="Letters">
          <SelectValue placeholder="Pick" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Alpha</SelectItem>
          <SelectItem value="b">Beta</SelectItem>
        </SelectContent>
      </MultiSelect>,
    );
    const trigger = container.querySelector("[data-slot=select-trigger]")!;
    expect(trigger.querySelector("button, [role=button]")).toBeNull();
    const remove = container.querySelector<HTMLButtonElement>(
      '[aria-label="Remove Alpha"]',
    )!;
    expect(remove.tagName).toBe("BUTTON");
    await act(() => remove.click());
    expect(
      [...container.querySelectorAll("[data-slot=select-chip]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["Beta"]);
  });

  it("uncontrolled Select without a default shows its placeholder", async () => {
    const container = await render(
      <Select>
        <SelectTrigger aria-label="Fruit">
          <SelectValue placeholder="Pick a fruit" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="apple">Apple</SelectItem>
        </SelectContent>
      </Select>,
    );
    const trigger = container.querySelector("[data-slot=select-trigger]")!;
    expect(trigger.hasAttribute("data-placeholder")).toBe(true);
    expect(trigger.textContent).toContain("Pick a fruit");
  });

  it("hides and skips statically authored Command items that the query filters out", async () => {
    const commands = [
      { label: "Open Settings", value: "settings" },
      { label: "Toggle Theme", value: "theme" },
      { label: "Open File", value: "file" },
    ];
    const container = await render(
      <Command items={commands}>
        <CommandInput />
        <CommandList>
          {commands.map((item) => (
            <CommandItem item={item} />
          ))}
        </CommandList>
        <CommandEmpty>Nothing</CommandEmpty>
      </Command>,
    );
    const input = container.querySelector<HTMLInputElement>(
      "[data-slot=command-input]",
    )!;
    const [settings, theme, file] = container.querySelectorAll<HTMLElement>(
      "[data-slot=command-item]",
    );
    const empty = container.querySelector<HTMLElement>(
      "[data-slot=command-empty]",
    )!;
    expect(empty.hidden).toBe(true);

    await type(input, "open");
    expect(theme!.hidden).toBe(true);
    expect(settings!.hidden).toBe(false);
    await keydown(input, "End");
    expect(input.getAttribute("aria-activedescendant")).toBe(file!.id);
    await keydown(input, "ArrowUp");
    expect(input.getAttribute("aria-activedescendant")).toBe(settings!.id);

    await type(input, "zzz");
    expect(
      [
        ...container.querySelectorAll<HTMLElement>("[data-slot=command-item]"),
      ].every((item) => item.hidden),
    ).toBe(true);
    expect(empty.hidden).toBe(false);
  });

  it("AlertDialogAction respects a caller's preventDefault", async () => {
    let actions = 0;
    const container = await render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Delete?</AlertDialogTitle>
          <AlertDialogAction
            mix={on("click", (event) => event.preventDefault())}
            onAction={() => {
              actions++;
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await act(() =>
      container
        .querySelector<HTMLButtonElement>("[data-slot=alert-dialog-action]")!
        .click(),
    );
    expect(actions).toBe(0);
  });

  it("RangeSlider emits one normalized tuple when a thumb crosses", async () => {
    const emitted: (readonly [number, number])[] = [];
    const container = await render(
      <RangeSlider
        aria-label="Price"
        defaultValue={[25, 75]}
        onValueChange={(next) => emitted.push(next)}
      />,
    );
    const [low] = container.querySelectorAll<HTMLInputElement>(
      "[data-slot=slider-input]",
    );
    for (const value of ["80", "90"]) {
      await act(() => {
        low!.value = value;
        low!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    expect(emitted).toEqual([[75, 75]]);
  });

  it("toast keeps duration: null for persistent toasts", () => {
    const store = createToastStore();
    store.push("Sticky", { duration: null });
    store.push("Default");
    expect(store.getSnapshot().map((item) => item.duration)).toEqual([
      null,
      4500,
    ]);
  });
});

describe("headless API wiring", () => {
  it("Menubar exposes menubar roles, switches menus by arrow keys and hover, and selects items without looping", async () => {
    const selected: string[] = [];
    const container = await render(
      <Menubar>
        <MenubarMenu>
          <MenubarTrigger>File</MenubarTrigger>
          <MenubarContent>
            <MenubarItem onSelect={() => selected.push("new")} value="new">
              New Tab
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>Edit</MenubarTrigger>
          <MenubarContent>
            <MenubarItem onSelect={() => selected.push("undo")} value="undo">
              Undo
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>,
    );
    const bar = container.querySelector("[data-slot=menubar]")!;
    expect(bar.getAttribute("role")).toBe("menubar");
    const [file, edit] = container.querySelectorAll<HTMLButtonElement>(
      "[data-slot=menubar-trigger]",
    );
    const [newTab, undo] = container.querySelectorAll<HTMLButtonElement>(
      "[data-slot=menubar-item]",
    );
    expect(file!.getAttribute("role")).toBe("menuitem");
    expect(file!.getAttribute("aria-haspopup")).toBe("menu");
    expect(file!.tabIndex).toBe(0);
    expect(edit!.tabIndex).toBe(-1);

    // Hover leaves a closed bar closed.
    await act(() => {
      edit!.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
    });
    expect(edit!.getAttribute("aria-expanded")).toBe("false");

    file!.focus();
    await keydown(file!, "ArrowDown");
    expect(file!.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(newTab);

    await keydown(newTab!, "ArrowRight");
    expect(file!.getAttribute("aria-expanded")).toBe("false");
    expect(edit!.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(undo);

    // Hover switches while a menu is open.
    await act(() => {
      file!.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
    });
    expect(file!.getAttribute("aria-expanded")).toBe("true");
    expect(edit!.getAttribute("aria-expanded")).toBe("false");

    await act(() => {
      newTab!.click();
    });
    expect(selected).toEqual(["new"]);
    expect(file!.getAttribute("aria-expanded")).toBe("false");

    // Reopen and close with Tab.
    await act(() => {
      edit!.click();
    });
    expect(edit!.getAttribute("aria-expanded")).toBe("true");
    await keydown(document.activeElement!, "Tab");
    expect(edit!.getAttribute("aria-expanded")).toBe("false");
  });

  it("PopoverTitle and PopoverDescription name and describe the dialog", async () => {
    const container = await render(
      <>
        <Popover>
          <PopoverTrigger>Dimensions</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Dimensions</PopoverTitle>
            <PopoverDescription>Set the layer size.</PopoverDescription>
          </PopoverContent>
        </Popover>
        <button data-testid="outside" type="button">
          Outside
        </button>
      </>,
    );
    const trigger = container.querySelector<HTMLButtonElement>(
      "[data-slot=popover-trigger]",
    )!;
    const dialog = container.querySelector("[data-slot=popover-positioner]")!;
    const title = container.querySelector("[data-slot=popover-title]")!;
    const description = container.querySelector(
      "[data-slot=popover-description]",
    )!;
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(title.id).not.toBe("");
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);
    expect(dialog.getAttribute("aria-describedby")).toBe(description.id);

    await act(() => trigger.click());
    expect(trigger.dataset.state).toBe("open");
    await act(() => {
      trigger.focus();
    });
    await act(() => {
      container
        .querySelector<HTMLButtonElement>("[data-testid=outside]")!
        .focus();
    });
    expect(trigger.dataset.state).toBe("closed");
  });

  it("Select marks an empty trigger with data-placeholder and closes on focus-out", async () => {
    const container = await render(
      <>
        <Select labels={{ apple: "Apple", pear: "Pear" }}>
          <SelectTrigger aria-label="Fruit">
            <SelectValue placeholder="Pick a fruit" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="apple">Apple</SelectItem>
            <SelectItem value="pear">Pear</SelectItem>
          </SelectContent>
        </Select>
        <button data-testid="outside" type="button">
          Outside
        </button>
      </>,
    );
    const trigger = container.querySelector<HTMLButtonElement>(
      "[data-slot=select-trigger]",
    )!;
    const [, pear] = container.querySelectorAll<HTMLElement>(
      "[data-slot=select-item]",
    );
    expect(trigger.hasAttribute("data-placeholder")).toBe(true);

    trigger.focus();
    await keydown(trigger, "Enter");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await keydown(trigger, "ArrowDown");
    await keydown(trigger, "Enter");
    expect(trigger.hasAttribute("data-placeholder")).toBe(false);
    expect(trigger.textContent).toContain("Pear");

    await keydown(trigger, "Enter");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-activedescendant")).toBe(pear!.id);
    await act(() => {
      container
        .querySelector<HTMLButtonElement>("[data-testid=outside]")!
        .focus();
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("NumberField clamps and snaps typed values on blur", async () => {
    const values: (number | null)[] = [];
    function Demo(): FigNode {
      const [value, setValue] = useState<number | null>(3);
      return (
        <NumberField
          max={20}
          min={0}
          onValueChange={(next) => {
            values.push(next);
            setValue(next);
          }}
          value={value}
        >
          <NumberFieldGroup>
            <NumberFieldDecrement />
            <NumberFieldInput aria-label="Quantity" connectField={false} />
            <NumberFieldIncrement />
          </NumberFieldGroup>
        </NumberField>
      );
    }
    const container = await render(<Demo />);
    const input = container.querySelector<HTMLInputElement>(
      "[data-slot=number-field-input]",
    )!;

    async function commit(text: string): Promise<void> {
      input.focus();
      await type(input, text);
      await act(() => {
        input.blur();
      });
    }

    await act(() => {
      input.focus();
    });
    await act(() => {
      input.blur();
    });
    expect(values).toEqual([]);
    expect(input.value).toBe("3");

    await commit("999");
    expect(input.value).toBe("20");
    await commit("-5");
    expect(input.value).toBe("0");
    await commit("2.5");
    expect(input.value).toBe("3");
    expect(values.at(-1)).toBe(3);

    input.focus();
    await keydown(input, "End");
    expect(input.value).toBe("20");
    await keydown(input, "PageDown");
    expect(input.value).toBe("10");
    await keydown(input, "Home");
    expect(input.value).toBe("0");
  });
});
