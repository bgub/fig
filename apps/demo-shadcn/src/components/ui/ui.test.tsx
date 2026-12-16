// @vitest-environment happy-dom
import { type FigNode, useState } from "@bgub/fig";
import { createRoot, type FigRoot, on } from "@bgub/fig-dom";
import { act } from "@bgub/fig-dom/test-utils";
import { useField } from "@bgub/fig-headless/field";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  createToastStore,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Form,
  FormSubmit,
  Input,
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  MultiCombobox,
  MultiSelect,
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toaster,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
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
    if (root !== undefined) {
      await act(() => root.unmount());
    }
  }
  document.body.replaceChildren();
  document.documentElement.classList.remove("dark");
});

describe("shadcn/ui components for Fig", () => {
  it("renders Button variants and handles clicks", async () => {
    let clicks = 0;
    const container = await render(
      <Button
        mix={on("click", () => {
          clicks++;
        })}
        size="sm"
        variant="destructive"
      >
        Delete
      </Button>,
    );

    const btn = container.querySelector("button")!;
    expect(btn.dataset.variant).toBe("destructive");
    expect(btn.dataset.size).toBe("sm");
    await act(() => btn.click());
    expect(clicks).toBe(1);
  });

  it("toggles Accordion and Collapsible sections", async () => {
    const container = await render(
      <>
        <Accordion defaultValue="a">
          <AccordionItem value="a">
            <AccordionTrigger>Section A</AccordionTrigger>
            <AccordionContent>Content A</AccordionContent>
          </AccordionItem>
          <AccordionItem value="b">
            <AccordionTrigger>Section B</AccordionTrigger>
            <AccordionContent>Content B</AccordionContent>
          </AccordionItem>
        </Accordion>
        <Collapsible>
          <CollapsibleTrigger>Toggle more</CollapsibleTrigger>
          <CollapsibleContent>Hidden details</CollapsibleContent>
        </Collapsible>
      </>,
    );

    const triggers = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="accordion-trigger"]',
    );
    expect(triggers[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(triggers[1]!.getAttribute("aria-expanded")).toBe("false");

    await act(() => triggers[1]!.click());
    expect(triggers[0]!.getAttribute("aria-expanded")).toBe("false");
    expect(triggers[1]!.getAttribute("aria-expanded")).toBe("true");

    const collTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="collapsible-trigger"]',
    )!;
    expect(collTrigger.getAttribute("aria-expanded")).toBe("false");
    await act(() => collTrigger.click());
    expect(collTrigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens and dismisses Dialog, AlertDialog, and Sheet", async () => {
    let confirmed = false;
    const container = await render(
      <>
        <Dialog>
          <DialogTrigger>Open Dialog</DialogTrigger>
          <DialogContent>
            <DialogTitle>Dialog Title</DialogTitle>
            <DialogDescription>Dialog body</DialogDescription>
            <DialogClose>Done</DialogClose>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger>Open Alert</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirm Delete</AlertDialogTitle>
              <AlertDialogDescription>Irreversible</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onAction={() => {
                  confirmed = true;
                }}
              >
                Confirm
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Sheet>
          <SheetTrigger>Open Sheet</SheetTrigger>
          <SheetContent side="left">
            <SheetTitle>Left Drawer</SheetTitle>
          </SheetContent>
        </Sheet>
      </>,
    );

    const dialog = container.querySelector<HTMLDialogElement>(
      '[data-slot="dialog-content"]',
    )!;
    const dialogTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="dialog-trigger"]',
    )!;
    await act(() => dialogTrigger.click());
    expect(dialog.open).toBe(true);

    const dialogClose = dialog.querySelector<HTMLButtonElement>(
      '[data-slot="dialog-close"]',
    )!;
    await act(() => dialogClose.click());
    expect(dialog.open).toBe(false);

    const alert = container.querySelector<HTMLDialogElement>(
      '[data-slot="alert-dialog-content"]',
    )!;
    expect(alert.getAttribute("role")).toBe("alertdialog");
    const alertTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="alert-dialog-trigger"]',
    )!;
    await act(() => alertTrigger.click());
    expect(alert.open).toBe(true);
    const confirmBtn = alert.querySelector<HTMLButtonElement>(
      '[data-slot="alert-dialog-action"]',
    )!;
    await act(() => confirmBtn.click());
    expect(confirmed).toBe(true);
    expect(alert.open).toBe(false);

    const sheet = container.querySelector<HTMLDialogElement>(
      '[data-slot="sheet-content"]',
    )!;
    expect(sheet.dataset.side).toBe("left");
    const sheetTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="sheet-trigger"]',
    )!;
    await act(() => sheetTrigger.click());
    expect(sheet.open).toBe(true);
  });

  it("handles DropdownMenu actions and checkbox items", async () => {
    const selected: string[] = [];
    function Demo(): FigNode {
      const [checked, setChecked] = useState(false);
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem
              onSelect={() => selected.push("rename")}
              value="rename"
            >
              Rename
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem
              checked={checked}
              onCheckedChange={(next) => {
                setChecked(next);
                selected.push(`pin:${next}`);
              }}
              value="pin"
            >
              Pin
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }

    const container = await render(<Demo />);
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="dropdown-menu-trigger"]',
    )!;
    await act(() => trigger.click());

    const checkItem = container.querySelector<HTMLButtonElement>(
      '[data-slot="dropdown-menu-checkbox-item"]',
    )!;
    await act(() => checkItem.click());
    expect(checkItem.getAttribute("aria-checked")).toBe("true");

    const renameItem = container.querySelector<HTMLButtonElement>(
      '[data-slot="dropdown-menu-item"]',
    )!;
    await act(() => renameItem.click());
    expect(selected).toEqual(["pin:true", "rename"]);
  });

  it("opens ContextMenu via keyboard Shift+F10 and selects an item", async () => {
    const events: string[] = [];
    const container = await render(
      <ContextMenu>
        <ContextMenuTrigger>Canvas area</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => events.push("copy")} value="copy">
            Copy
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    const trigger = container.querySelector<HTMLElement>(
      '[data-slot="context-menu-trigger"]',
    )!;
    await act(() => {
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "F10",
          shiftKey: true,
        }),
      );
    });

    const copyBtn = container.querySelector<HTMLButtonElement>(
      '[data-slot="context-menu-item"]',
    )!;
    await act(() => copyBtn.click());
    expect(events).toEqual(["copy"]);
  });

  it("ContextMenu keyboard navigation skips disabled items", async () => {
    const container = await render(
      <ContextMenu>
        <ContextMenuTrigger>Canvas area</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem value="back">Back</ContextMenuItem>
          <ContextMenuItem disabled value="forward">
            Forward
          </ContextMenuItem>
          <ContextMenuItem value="reload">Reload</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );
    const trigger = container.querySelector<HTMLElement>(
      '[data-slot="context-menu-trigger"]',
    )!;
    const press = (target: Element, key: string, shiftKey = false) =>
      act(() => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key,
            shiftKey,
          }),
        );
      });
    await press(trigger, "F10", true);
    const [back, , reload] = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="context-menu-item"]',
    );
    expect(document.activeElement).toBe(back);
    await press(back!, "ArrowDown");
    expect(document.activeElement).toBe(reload);
    expect(reload!.hasAttribute("data-highlighted")).toBe(true);
  });

  it("selects single and multiple options in Select and MultiSelect", async () => {
    const container = await render(
      <>
        <Select defaultValue="apple" labels={{ apple: "Apple", pear: "Pear" }}>
          <SelectTrigger aria-label="Fruit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="apple">Apple</SelectItem>
            <SelectItem value="pear">Pear</SelectItem>
          </SelectContent>
        </Select>

        <MultiSelect defaultValue={["a"]} labels={{ a: "Alpha", b: "Beta" }}>
          <SelectTrigger aria-label="Tags">
            <SelectValue placeholder="Pick tags" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Alpha</SelectItem>
            <SelectItem value="b">Beta</SelectItem>
          </SelectContent>
        </MultiSelect>
      </>,
    );

    const triggers = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="select-trigger"]',
    );
    expect(triggers[0]!.textContent).toContain("Apple");
    await act(() => triggers[0]!.click());
    const pearOption = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="select-item"]',
    )[1]!;
    await act(() => pearOption.click());
    expect(triggers[0]!.textContent).toContain("Pear");

    await act(() => triggers[1]!.click());
    const betaOption = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="select-item"]',
    )[3]!;
    await act(() => betaOption.click());
    expect(triggers[1]!.textContent).toContain("Alpha");
    expect(triggers[1]!.textContent).toContain("Beta");
  });

  it("filters and selects in Combobox, MultiCombobox, and Command", async () => {
    const actions: string[] = [];
    const items = [
      { label: "Apple", value: "apple" },
      { label: "Banana", value: "banana" },
    ];
    const commands = [
      { group: "General", label: "Open Settings", value: "settings" },
      { group: "General", label: "Toggle Theme", value: "theme" },
    ];

    const container = await render(
      <>
        <Combobox aria-label="Fruit search" items={items} />
        <MultiCombobox
          aria-label="Multi fruit"
          defaultValue={["apple"]}
          items={items}
        />
        <Command items={commands} onAction={(item) => actions.push(item.value)}>
          {(cmd) => (
            <>
              <CommandInput />
              <CommandList>
                <CommandGroup heading="General">
                  {cmd.items.map((item) => (
                    <CommandItem item={item} key={item.value} />
                  ))}
                </CommandGroup>
              </CommandList>
              <CommandEmpty>Nothing matched</CommandEmpty>
            </>
          )}
        </Command>
      </>,
    );

    // MultiCombobox chip removal
    expect(
      container.querySelectorAll('[data-slot="combobox-chip"]').length,
    ).toBe(1);
    const removeChip = container.querySelector<HTMLButtonElement>(
      '[aria-label="Remove Apple"]',
    )!;
    await act(() => removeChip.click());
    expect(
      container.querySelectorAll('[data-slot="combobox-chip"]').length,
    ).toBe(0);

    // Command filter and invoke
    const cmdInput = container.querySelector<HTMLInputElement>(
      '[data-slot="command-input"]',
    )!;
    await act(() => {
      cmdInput.value = "theme";
      cmdInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const cmdItems = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="command-item"]',
    );
    expect(cmdItems.length).toBe(1);
    await act(() => cmdItems[0]!.click());
    expect(actions).toEqual(["theme"]);
  });

  it("switches Tabs panels and updates active state", async () => {
    const container = await render(
      <Tabs defaultValue="one">
        <TabsList aria-label="Demo tabs">
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">Panel One</TabsContent>
        <TabsContent value="two">Panel Two</TabsContent>
      </Tabs>,
    );

    const tabs = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="tabs-trigger"]',
    );
    const panels = container.querySelectorAll<HTMLElement>(
      '[data-slot="tabs-content"]',
    );
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(panels[0]!.hidden).toBe(false);
    expect(panels[1]!.hidden).toBe(true);

    await act(() => tabs[1]!.click());
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(panels[0]!.hidden).toBe(true);
    expect(panels[1]!.hidden).toBe(false);
  });

  it("handles Checkbox (indeterminate), Switch, RadioGroup, Slider, and NumberField", async () => {
    let sliderVal = 20;
    let numVal: number | null = 2;

    const container = await render(
      <>
        <Checkbox aria-label="Mixed" indeterminate />
        <Switch aria-label="Dark mode" defaultChecked />
        <RadioGroup aria-label="Size" defaultValue="sm">
          <RadioGroupItem aria-label="Small" value="sm" />
          <RadioGroupItem aria-label="Large" value="lg" />
        </RadioGroup>
        <Slider
          aria-label="Level"
          defaultValue={20}
          max={100}
          min={0}
          onValueChange={(v) => {
            sliderVal = v;
          }}
        />
        <NumberField
          defaultValue={2}
          max={5}
          min={0}
          onValueChange={(v) => {
            numVal = v;
          }}
        >
          <NumberFieldGroup>
            <NumberFieldDecrement />
            <NumberFieldInput aria-label="Count" />
            <NumberFieldIncrement />
          </NumberFieldGroup>
        </NumberField>
      </>,
    );

    const cb = container.querySelector<HTMLInputElement>(
      '[data-slot="checkbox"]',
    )!;
    expect(cb.indeterminate).toBe(true);

    const sw = container.querySelector<HTMLInputElement>(
      '[data-slot="switch"]',
    )!;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.checked).toBe(true);

    const radios = container.querySelectorAll<HTMLInputElement>(
      '[data-slot="radio-group-item"]',
    );
    expect(radios[0]!.checked).toBe(true);
    await act(() => {
      radios[1]!.checked = true;
      radios[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(radios[1]!.checked).toBe(true);

    const slider = container.querySelector<HTMLInputElement>(
      '[data-slot="slider-input"]',
    )!;
    await act(() => {
      slider.value = "60";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sliderVal).toBe(60);

    const inc = container.querySelector<HTMLButtonElement>(
      '[data-slot="number-field-increment"]',
    )!;
    await act(() => inc.click());
    expect(numVal).toBe(3);
  });

  it("validates Field and submits Form", async () => {
    const submitted: string[] = [];

    function DemoForm(): FigNode {
      const emailField = useField({
        required: true,
        validate: (v) => (!v.includes("@") ? "Invalid email" : null),
      });
      return (
        <Form
          fields={[emailField]}
          onSubmit={(data) => {
            const email = data.get("email");
            submitted.push(typeof email === "string" ? email : "");
          }}
        >
          <Field field={emailField}>
            <FieldLabel>Email</FieldLabel>
            <Input name="email" />
            <FieldDescription>Work email</FieldDescription>
            <FieldError />
          </Field>
          <FormSubmit>Save</FormSubmit>
        </Form>
      );
    }

    const container = await render(<DemoForm />);
    const form = container.querySelector("form")!;
    const input = container.querySelector("input")!;

    await act(() => {
      input.value = "not-an-email";
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(submitted).toEqual([]);
    expect(
      container.querySelector('[data-slot="field-error"]')?.textContent,
    ).toBe("Invalid email");

    await act(() => {
      input.value = "ben@fig.dev";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(submitted).toEqual(["ben@fig.dev"]);
  });

  it("opens Popover and Tooltip, and manages Toasts via Toaster", async () => {
    const store = createToastStore();

    const container = await render(
      <>
        <Popover>
          <PopoverTrigger>Open Pop</PopoverTrigger>
          <PopoverContent>Popover body</PopoverContent>
        </Popover>
        <Tooltip delay={0}>
          <TooltipTrigger>Help</TooltipTrigger>
          <TooltipContent>Helpful text</TooltipContent>
        </Tooltip>
        <Toaster store={store} />
      </>,
    );

    const popTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="popover-trigger"]',
    )!;
    await act(() => popTrigger.click());
    expect(popTrigger.dataset.state).toBe("open");

    const tipTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="tooltip-trigger"]',
    )!;
    await act(async () => {
      tipTrigger.focus();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(tipTrigger.dataset.state).toBe("open");

    await act(() => {
      store.push("Saved changes", { duration: null, variant: "success" });
    });
    expect(container.querySelectorAll('[data-slot="toast"]').length).toBe(1);

    const dismiss = container.querySelector<HTMLButtonElement>(
      '[data-slot="toast-dismiss"]',
    )!;
    await act(() => dismiss.click());
    expect(container.querySelectorAll('[data-slot="toast"]').length).toBe(0);
  });

  it("handles Toggle, ToggleGroup, and InputOTP", async () => {
    let completed = "";
    const container = await render(
      <>
        <Toggle aria-label="Bold">B</Toggle>
        <ToggleGroup aria-label="Align" defaultValue="left" type="single">
          <ToggleGroupItem value="left">L</ToggleGroupItem>
          <ToggleGroupItem value="right">R</ToggleGroupItem>
        </ToggleGroup>
        <InputOTP
          maxLength={4}
          onComplete={(code) => {
            completed = code;
          }}
        >
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
            <InputOTPSlot index={3} />
          </InputOTPGroup>
        </InputOTP>
      </>,
    );

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="toggle"]',
    )!;
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await act(() => toggle.click());
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    const groupItems = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="toggle-group-item"]',
    );
    expect(groupItems[0]!.getAttribute("aria-pressed")).toBe("true");
    await act(() => groupItems[1]!.click());
    expect(groupItems[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(groupItems[0]!.getAttribute("aria-pressed")).toBe("false");

    const otpInput = container.querySelector<HTMLInputElement>(
      '[data-slot="input-otp"] input',
    )!;
    await act(() => {
      otpInput.value = "1234";
      otpInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(completed).toBe("1234");
  });

  it("renders the full showcase App and toggles dark mode cleanly", async () => {
    const container = await render(<App />);
    expect(container.textContent).toContain(
      "shadcn/ui Component Suite for Fig",
    );

    const themeBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="theme-toggle"]',
    )!;
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await act(() => themeBtn.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
