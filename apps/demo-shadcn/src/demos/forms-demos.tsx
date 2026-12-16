import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { useField } from "@bgub/fig-headless/field";
import {
  ChevronDownIcon,
  MailIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
} from "../components/icons.tsx";
import {
  Badge,
  Button,
  buttonVariants,
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Combobox,
  type ComboboxOptionItem,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Form,
  FormError,
  FormSubmit,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
  Label,
  MultiCombobox,
  MultiSelect,
  NativeSelect,
  NativeSelectOption,
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
  RadioGroup,
  RadioGroupItem,
  RangeSlider,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
  Textarea,
  toast,
} from "../components/ui/index.ts";

export interface DemoEntry {
  readonly id: string;
  readonly title: string;
  readonly category:
    | "Forms & Inputs"
    | "Overlays & Menus"
    | "Navigation & Disclosure"
    | "Data Display & Layout";
  readonly description: string;
  readonly headless?: boolean;
  readonly render: () => FigNode;
}

const FRAMEWORKS: readonly ComboboxOptionItem[] = [
  { keywords: ["ts", "signals"], label: "Fig", value: "fig" },
  { keywords: ["meta"], label: "Next.js", value: "nextjs" },
  { keywords: ["router"], label: "TanStack Start", value: "tanstack" },
  { keywords: ["content"], label: "Astro", value: "astro" },
  { keywords: ["web"], label: "Remix", value: "remix" },
  { keywords: ["compiler"], label: "SvelteKit", value: "sveltekit" },
];

const TAGS: readonly ComboboxOptionItem[] = [
  { label: "Accessible", value: "a11y" },
  { label: "TypeScript", value: "ts" },
  { label: "Tailwind v4", value: "tw4" },
  { label: "Headless", value: "headless" },
  { label: "Zero-Runtime", value: "zero-runtime" },
  { label: "SSR Ready", value: "ssr" },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  designer: "Product Designer",
  engineer: "Software Engineer",
  pm: "Product Manager",
};

const REGION_LABELS: Record<string, string> = {
  "eu-central": "EU Central (Frankfurt)",
  "us-east": "US East (Virginia)",
  "us-west": "US West (Oregon)",
  "ap-tokyo": "Asia Pacific (Tokyo)",
};

/** Every controlled form value starts here, and Reset returns here. */
const INITIAL_WORKSPACE = {
  accepted: true,
  budget: 65,
  notifications: true,
  plan: "pro" as string | null,
  regions: ["us-west"] as readonly string[],
  role: "engineer" as string | null,
  seats: 5 as number | null,
  stack: ["a11y", "ts"] as readonly string[],
};

function FullFormDemo(): FigNode {
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [seats, setSeats] = useState(INITIAL_WORKSPACE.seats);
  const [budget, setBudget] = useState(INITIAL_WORKSPACE.budget);
  const [plan, setPlan] = useState(INITIAL_WORKSPACE.plan);
  const [role, setRole] = useState(INITIAL_WORKSPACE.role);
  const [regions, setRegions] = useState(INITIAL_WORKSPACE.regions);
  const [stack, setStack] = useState(INITIAL_WORKSPACE.stack);
  const [notifications, setNotifications] = useState(
    INITIAL_WORKSPACE.notifications,
  );
  const [accepted, setAccepted] = useState(INITIAL_WORKSPACE.accepted);

  const resetAll = (): void => {
    setSubmitted(null);
    setSeats(INITIAL_WORKSPACE.seats);
    setBudget(INITIAL_WORKSPACE.budget);
    setPlan(INITIAL_WORKSPACE.plan);
    setRole(INITIAL_WORKSPACE.role);
    setRegions(INITIAL_WORKSPACE.regions);
    setStack(INITIAL_WORKSPACE.stack);
    setNotifications(INITIAL_WORKSPACE.notifications);
    setAccepted(INITIAL_WORKSPACE.accepted);
  };

  const nameField = useField({
    required: true,
    validate: (val) =>
      val.trim().length < 2 ? "Name must be at least 2 characters." : null,
    validationMode: "onBlur",
  });

  const emailField = useField({
    required: true,
    validate: async (val, _ctrl, signal) => {
      await new Promise<void>((resolve, reject) => {
        const id = setTimeout(resolve, 120);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(id);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      }).catch(() => {});
      if (signal.aborted) return null;
      if (!val.includes("@")) return "Enter a valid email address.";
      if (val.endsWith("@blocked.test")) {
        return "That email domain is not allowed.";
      }
      return null;
    },
    validationMode: "onBlur",
  });

  const seatsField = useField({
    required: true,
    validate: (val) => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 1 || n > 50) {
        return "Seats must be between 1 and 50.";
      }
      return null;
    },
    validationMode: "onBlur",
  });

  return (
    <Card class="max-w-xl">
      <CardHeader>
        <CardTitle>Create Workspace</CardTitle>
        <CardDescription>
          Full interactive Form powered by @bgub/fig-headless Form, Field,
          NumberField, Select, Combobox, RadioGroup, Slider, Switch & Checkbox.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form
          fields={[nameField, emailField, seatsField]}
          onSubmit={(data) => {
            const readText = (key: string): string => {
              const v = data.get(key);
              return typeof v === "string" ? v : "";
            };
            const summary = {
              budget: `${budget}%`,
              email: readText("email"),
              name: readText("name"),
              notifications,
              plan,
              regions: data.getAll("regions"),
              role: readText("role"),
              seats: readText("seats"),
              stack: data.getAll("stack"),
            };
            const text = JSON.stringify(summary, null, 2);
            setSubmitted(text);
            toast.success("Workspace created", {
              description: `${summary.name} (${summary.seats} seats) is ready.`,
            });
          }}
          validate={() => {
            if (!accepted)
              return "Please accept the terms of service to continue.";
            if (regions.length === 0)
              return "Select at least one deployment region.";
            return null;
          }}
        >
          <FieldGroup>
            <div class="grid gap-4 sm:grid-cols-2">
              <Field field={nameField}>
                <FieldLabel>Workspace name</FieldLabel>
                <Input
                  defaultValue="Acme Studio"
                  name="name"
                  placeholder="Acme Studio"
                />
                <FieldError />
              </Field>

              <Field field={emailField}>
                <FieldLabel>Owner email</FieldLabel>
                <Input
                  defaultValue="ben@fig.dev"
                  name="email"
                  placeholder="you@company.com"
                  type="email"
                />
                <FieldDescription>
                  Try @blocked.test to test async validation.
                </FieldDescription>
                <FieldError />
              </Field>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <Field field={seatsField}>
                <FieldLabel>Team seats</FieldLabel>
                <NumberField
                  max={50}
                  min={1}
                  name="seats"
                  onValueChange={(v) => setSeats(v)}
                  value={seats}
                >
                  <NumberFieldGroup>
                    <NumberFieldDecrement />
                    <NumberFieldInput />
                    <NumberFieldIncrement />
                  </NumberFieldGroup>
                </NumberField>
                <FieldError />
              </Field>

              <Field>
                <FieldLabel for="workspace-role">Primary role</FieldLabel>
                <Select
                  labels={ROLE_LABELS}
                  name="role"
                  onValueChange={(v) => setRole(v)}
                  value={role}
                >
                  <SelectTrigger class="w-full" id="workspace-role">
                    <SelectValue placeholder="Choose role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Engineering & Design</SelectLabel>
                      <SelectItem value="engineer">
                        Software Engineer
                      </SelectItem>
                      <SelectItem value="designer">Product Designer</SelectItem>
                      <SelectItem value="pm">Product Manager</SelectItem>
                      <SelectItem value="admin">Administrator</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel for="workspace-regions">
                Deployment regions
              </FieldLabel>
              <MultiSelect
                labels={REGION_LABELS}
                name="regions"
                onValueChange={(vals) => setRegions(vals)}
                value={regions}
              >
                <SelectTrigger class="w-full" id="workspace-regions">
                  <SelectValue placeholder="Select regions..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="us-west">US West (Oregon)</SelectItem>
                  <SelectItem value="us-east">US East (Virginia)</SelectItem>
                  <SelectItem value="eu-central">
                    EU Central (Frankfurt)
                  </SelectItem>
                  <SelectItem value="ap-tokyo">Asia Pacific (Tokyo)</SelectItem>
                </SelectContent>
              </MultiSelect>
            </Field>

            <Field>
              <FieldLabel for="workspace-tags">Capabilities</FieldLabel>
              <MultiCombobox
                class="max-w-none"
                id="workspace-tags"
                items={TAGS}
                name="stack"
                onValueChange={(vals) => setStack(vals)}
                placeholder="Search capabilities..."
                value={stack}
              />
            </Field>

            <FieldSet>
              <FieldLegend variant="label">Billing tier</FieldLegend>
              <RadioGroup
                aria-label="Billing tier"
                class="grid grid-cols-3 gap-2"
                name="plan"
                onValueChange={(v) => setPlan(v)}
                value={plan}
              >
                {[
                  { id: "hobby", label: "Hobby", price: "$0" },
                  { id: "pro", label: "Pro", price: "$20" },
                  { id: "enterprise", label: "Team", price: "$80" },
                ].map((tier) => (
                  <label
                    class="border-input has-[input:checked]:border-primary has-[input:checked]:bg-accent/40 flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm transition-colors"
                    key={tier.id}
                  >
                    <RadioGroupItem value={tier.id} />
                    <span class="flex flex-col">
                      <span class="font-medium leading-none">{tier.label}</span>
                      <span class="text-muted-foreground mt-1 text-xs">
                        {tier.price}/mo
                      </span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </FieldSet>

            <Field>
              <div class="flex items-center justify-between">
                <FieldLabel>Compute budget allocation</FieldLabel>
                <span class="text-muted-foreground text-xs tabular-nums">
                  {budget}%
                </span>
              </div>
              <Slider
                max={100}
                min={0}
                name="budget"
                onValueChange={(v) => setBudget(v)}
                step={5}
                value={budget}
              />
            </Field>

            <FieldSeparator>Preferences</FieldSeparator>

            <Field orientation="horizontal">
              <Switch
                checked={notifications}
                id="workspace-notify"
                name="notifications"
                onCheckedChange={(checked) => setNotifications(checked)}
              />
              <FieldContent>
                <FieldLabel for="workspace-notify">
                  Deployment notifications
                </FieldLabel>
                <FieldDescription>
                  Receive alerts when preview builds complete.
                </FieldDescription>
              </FieldContent>
            </Field>

            <Field orientation="horizontal">
              <Checkbox
                checked={accepted}
                id="workspace-terms"
                name="terms"
                onCheckedChange={(checked) => setAccepted(checked)}
              />
              <FieldLabel for="workspace-terms">
                I agree to the terms of service
              </FieldLabel>
            </Field>

            <FormError />

            <div class="flex items-center gap-2 pt-1">
              <FormSubmit>Create workspace</FormSubmit>
              <Button
                mix={on("click", resetAll)}
                type="reset"
                variant="outline"
              >
                Reset
              </Button>
            </div>
          </FieldGroup>
        </Form>

        {submitted ? (
          <pre class="bg-muted mt-4 overflow-x-auto rounded-md border p-3 font-mono text-xs">
            {submitted}
          </pre>
        ) : null}
      </CardContent>
    </Card>
  );
}

const DOMAINS = ["fig.dev", "docs.fig.dev", "staging.fig.dev"] as const;

function ButtonGroupDemo(): FigNode {
  const [domain, setDomain] = useState<string>(DOMAINS[0]);
  const [zoom, setZoom] = useState(100);

  return (
    <div class="flex flex-wrap items-start gap-4">
      <ButtonGroup aria-label="Message actions">
        <Button mix={on("click", () => toast("Archived"))} variant="outline">
          Archive
        </Button>
        <Button mix={on("click", () => toast("Reported"))} variant="outline">
          Report
        </Button>
        <Button
          mix={on("click", () => toast("Snoozed for 1 hour"))}
          variant="outline"
        >
          Snooze
        </Button>
      </ButtonGroup>
      <ButtonGroup aria-label="Site URL">
        <ButtonGroupText>https://</ButtonGroupText>
        <ButtonGroupSeparator />
        <DropdownMenu align="end">
          <DropdownMenuTrigger class={buttonVariants({ variant: "outline" })}>
            {domain} <ChevronDownIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent class="w-44">
            <DropdownMenuLabel>Domain</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              onValueChange={(next) => setDomain(next)}
              value={domain}
            >
              {DOMAINS.map((option) => (
                <DropdownMenuRadioItem
                  closeOnSelect
                  key={option}
                  value={option}
                >
                  {option}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
      <ButtonGroup aria-label="Zoom" orientation="vertical">
        <Button
          aria-label="Zoom in"
          mix={on("click", () => setZoom((z) => Math.min(200, z + 10)))}
          size="icon-sm"
          variant="outline"
        >
          <PlusIcon />
        </Button>
        <Button
          aria-label="Zoom out"
          mix={on("click", () => setZoom((z) => Math.max(50, z - 10)))}
          size="icon-sm"
          variant="outline"
        >
          <MinusIcon />
        </Button>
      </ButtonGroup>
      <span class="text-muted-foreground self-center text-xs tabular-nums">
        https://{domain} · zoom {zoom}%
      </span>
    </div>
  );
}

function CheckboxDemo(): FigNode {
  const [checkedA, setCheckedA] = useState(true);
  const [checkedB, setCheckedB] = useState(false);
  const allChecked = checkedA && checkedB;
  const indeterminate = checkedA !== checkedB;

  return (
    <div class="flex flex-col gap-3">
      <label class="flex items-center gap-2 text-sm font-medium cursor-pointer">
        <Checkbox
          checked={allChecked}
          indeterminate={indeterminate}
          onCheckedChange={(next) => {
            setCheckedA(next);
            setCheckedB(next);
          }}
        />
        Select all permissions
      </label>
      <div class="ml-6 flex flex-col gap-2">
        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox
            checked={checkedA}
            onCheckedChange={(next) => setCheckedA(next)}
          />
          Read repositories
        </label>
        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox
            checked={checkedB}
            onCheckedChange={(next) => setCheckedB(next)}
          />
          Deploy previews
        </label>
        <label class="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox defaultChecked disabled />
          Audit logs (managed)
        </label>
      </div>
    </div>
  );
}

function SliderDemo(): FigNode {
  const [volume, setVolume] = useState(42);
  const [range, setRange] = useState<readonly [number, number]>([20, 75]);

  return (
    <div class="flex max-w-md flex-col gap-6">
      <div class="space-y-2">
        <div class="flex justify-between text-sm">
          <span class="font-medium">Single value</span>
          <span class="text-muted-foreground tabular-nums">{volume}%</span>
        </div>
        <Slider
          aria-label="Volume"
          max={100}
          min={0}
          onValueChange={(v) => setVolume(v)}
          value={volume}
        />
      </div>
      <div class="space-y-2">
        <div class="flex justify-between text-sm">
          <span class="font-medium">Price range</span>
          <span class="text-muted-foreground tabular-nums">
            ${range[0]} – ${range[1]}
          </span>
        </div>
        <RangeSlider
          aria-label="Price range"
          max={100}
          min={0}
          onValueChange={(v) => setRange(v)}
          step={5}
          value={range}
        />
      </div>
    </div>
  );
}

function InputOTPDemo(): FigNode {
  const [otp, setOtp] = useState("428");
  return (
    <div class="flex flex-col gap-2">
      <Label for="demo-otp">Verification code</Label>
      <InputOTP
        id="demo-otp"
        maxLength={6}
        onChange={(val) => setOtp(val)}
        onComplete={(code) =>
          toast.success("Code verified", { description: `Entered ${code}` })
        }
        value={otp}
      >
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
          <InputOTPSlot index={2} />
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          <InputOTPSlot index={3} />
          <InputOTPSlot index={4} />
          <InputOTPSlot index={5} />
        </InputOTPGroup>
      </InputOTP>
      <p class="text-muted-foreground text-xs">
        Current value: <code class="font-mono">{otp || "empty"}</code> (paste 6
        digits or type directly)
      </p>
    </div>
  );
}

function NumberFieldDemo(): FigNode {
  const [qty, setQty] = useState<number | null>(3);
  return (
    <div class="flex flex-wrap items-center gap-4">
      <NumberField
        max={20}
        min={0}
        onValueChange={(v) => setQty(v)}
        step={1}
        value={qty}
      >
        <NumberFieldGroup>
          <NumberFieldDecrement />
          <NumberFieldInput aria-label="Quantity" />
          <NumberFieldIncrement />
        </NumberFieldGroup>
      </NumberField>
      <span class="text-muted-foreground text-sm tabular-nums">
        Value: {qty ?? "null"}
      </span>
    </div>
  );
}

function SelectAndComboboxDemo(): FigNode {
  const [tz, setTz] = useState<string | null>("pst");
  const [multi, setMulti] = useState<readonly string[]>([
    "us-west",
    "eu-central",
  ]);
  const [fw, setFw] = useState<string | null>("fig");
  const [tags, setTags] = useState<readonly string[]>(["a11y", "headless"]);

  const tzLabels: Record<string, string> = {
    cet: "Central European Time (CET)",
    est: "Eastern Standard Time (EST)",
    gmt: "Greenwich Mean Time (GMT)",
    jst: "Japan Standard Time (JST)",
    pst: "Pacific Standard Time (PST)",
  };

  return (
    <div class="grid gap-6 md:grid-cols-2">
      <div class="space-y-2">
        <Label for="demo-timezone">Single Select</Label>
        <Select labels={tzLabels} onValueChange={(v) => setTz(v)} value={tz}>
          <SelectTrigger class="w-full" id="demo-timezone">
            <SelectValue placeholder="Select timezone" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>North America</SelectLabel>
              <SelectItem value="est">Eastern Standard Time (EST)</SelectItem>
              <SelectItem value="pst">Pacific Standard Time (PST)</SelectItem>
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Europe & Asia</SelectLabel>
              <SelectItem value="gmt">Greenwich Mean Time (GMT)</SelectItem>
              <SelectItem value="cet">Central European Time (CET)</SelectItem>
              <SelectItem value="jst">Japan Standard Time (JST)</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div class="space-y-2">
        <Label for="demo-regions">Multi Select (with removable chips)</Label>
        <MultiSelect
          labels={REGION_LABELS}
          onValueChange={(vals) => setMulti(vals)}
          value={multi}
        >
          <SelectTrigger class="w-full" id="demo-regions">
            <SelectValue placeholder="Select regions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="us-west">US West (Oregon)</SelectItem>
            <SelectItem value="us-east">US East (Virginia)</SelectItem>
            <SelectItem value="eu-central">EU Central (Frankfurt)</SelectItem>
            <SelectItem value="ap-tokyo">Asia Pacific (Tokyo)</SelectItem>
          </SelectContent>
        </MultiSelect>
      </div>

      <div class="space-y-2">
        <Label for="demo-framework">Single Combobox</Label>
        <Combobox
          class="max-w-none"
          id="demo-framework"
          items={FRAMEWORKS}
          onValueChange={(v) => setFw(v)}
          placeholder="Select framework..."
          value={fw}
        />
      </div>

      <div class="space-y-2">
        <Label for="demo-tags">Multi Combobox (searchable chips)</Label>
        <MultiCombobox
          class="max-w-none"
          id="demo-tags"
          items={TAGS}
          onValueChange={(v) => setTags(v)}
          placeholder="Filter tags..."
          value={tags}
        />
      </div>
    </div>
  );
}

export const FORMS_DEMOS: readonly DemoEntry[] = [
  {
    category: "Forms & Inputs",
    description:
      "End-to-end validated form combining Form, Field, NumberField, Select, MultiSelect, MultiCombobox, RadioGroup, Slider, Switch, and Checkbox.",
    headless: true,
    id: "form",
    render: () => <FullFormDemo />,
    title: "Form & Field",
  },
  {
    category: "Forms & Inputs",
    description: "Six variants and eight sizes matching shadcn/ui v4.",
    id: "button",
    render: () => (
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <Button>Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button size="xs" variant="outline">
            XS
          </Button>
          <Button size="sm" variant="outline">
            Small
          </Button>
          <Button size="default" variant="outline">
            Default
          </Button>
          <Button size="lg" variant="outline">
            Large
          </Button>
          <Button aria-label="Add item" size="icon-sm" variant="outline">
            <PlusIcon />
          </Button>
          <Button aria-label="Sparkles" size="icon" variant="outline">
            <SparklesIcon />
          </Button>
          <Button aria-label="Large add" size="icon-lg" variant="outline">
            <PlusIcon />
          </Button>
        </div>
      </div>
    ),
    title: "Button",
  },
  {
    category: "Forms & Inputs",
    description: "Joined horizontal and vertical button groups.",
    id: "button-group",
    render: () => <ButtonGroupDemo />,
    title: "Button Group",
  },
  {
    category: "Forms & Inputs",
    description:
      "Inputs, Input Groups with addons, Textarea, and Native Select.",
    id: "input",
    render: () => (
      <div class="grid max-w-2xl gap-4 sm:grid-cols-2">
        <div class="space-y-1.5">
          <Label for="demo-email">Email</Label>
          <Input id="demo-email" placeholder="you@example.com" type="email" />
        </div>
        <div class="space-y-1.5">
          <Label for="demo-search">Input Group</Label>
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput id="demo-search" placeholder="Search docs..." />
            <InputGroupAddon align="inline-end">
              <InputGroupText>12 results</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </div>
        <div class="space-y-1.5">
          <Label for="demo-url">Action Addon</Label>
          <InputGroup>
            <InputGroupAddon>
              <MailIcon />
            </InputGroupAddon>
            <InputGroupInput id="demo-url" placeholder="Invite teammate" />
            <InputGroupAddon align="inline-end" class="pr-1.5">
              <InputGroupButton
                mix={on("click", () => toast.info("Invite sent"))}
              >
                Send
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </div>
        <div class="space-y-1.5">
          <Label for="demo-native-select">Native Select</Label>
          <NativeSelect class="w-56" id="demo-native-select">
            <NativeSelectOption value="stable">
              Stable channel
            </NativeSelectOption>
            <NativeSelectOption value="beta">Beta channel</NativeSelectOption>
            <NativeSelectOption value="canary">
              Canary channel
            </NativeSelectOption>
          </NativeSelect>
        </div>
        <div class="space-y-1.5 sm:col-span-2">
          <Label for="demo-bio">Textarea</Label>
          <Textarea
            id="demo-bio"
            placeholder="Write a brief description of your project..."
          />
        </div>
      </div>
    ),
    title: "Input, Input Group, Textarea & Native Select",
  },
  {
    category: "Forms & Inputs",
    description:
      "Single & multi-select dropdowns and searchable comboboxes backed by @bgub/fig-headless.",
    headless: true,
    id: "select-combobox",
    render: () => <SelectAndComboboxDemo />,
    title: "Select & Combobox",
  },
  {
    category: "Forms & Inputs",
    description: "Numeric stepper backed by @bgub/fig-headless/number-field.",
    headless: true,
    id: "number-field",
    render: () => <NumberFieldDemo />,
    title: "Number Field",
  },
  {
    category: "Forms & Inputs",
    description:
      "Checkbox (with indeterminate), Switch, and RadioGroup backed by native inputs.",
    headless: true,
    id: "checkbox-switch-radio",
    render: () => (
      <div class="grid gap-6 md:grid-cols-3">
        <div class="space-y-3">
          <div class="flex items-center gap-2">
            <h4 class="text-sm font-medium">Checkbox</h4>
            <Badge variant="secondary">Indeterminate</Badge>
          </div>
          <CheckboxDemo />
        </div>
        <div class="space-y-3">
          <h4 class="text-sm font-medium">Switch</h4>
          <div class="flex flex-col gap-3">
            <label class="flex items-center gap-2.5 text-sm cursor-pointer">
              <Switch defaultChecked />
              Airplane mode
            </label>
            <label class="flex items-center gap-2.5 text-sm cursor-pointer">
              <Switch size="sm" />
              Compact density
            </label>
            <label class="flex items-center gap-2.5 text-sm text-muted-foreground">
              <Switch disabled />
              Disabled switch
            </label>
          </div>
        </div>
        <div class="space-y-3">
          <h4 class="text-sm font-medium">Radio Group</h4>
          <RadioGroup
            aria-label="Notification density"
            defaultValue="comfortable"
          >
            <label class="flex items-center gap-2 text-sm cursor-pointer">
              <RadioGroupItem value="default" />
              Default
            </label>
            <label class="flex items-center gap-2 text-sm cursor-pointer">
              <RadioGroupItem value="comfortable" />
              Comfortable
            </label>
            <label class="flex items-center gap-2 text-sm cursor-pointer">
              <RadioGroupItem value="compact" />
              Compact
            </label>
          </RadioGroup>
        </div>
      </div>
    ),
    title: "Checkbox, Switch & Radio Group",
  },
  {
    category: "Forms & Inputs",
    description:
      "Single and dual-thumb sliders backed by @bgub/fig-headless/slider.",
    headless: true,
    id: "slider",
    render: () => <SliderDemo />,
    title: "Slider",
  },
  {
    category: "Forms & Inputs",
    description: "One-time passcode input with paste support and live caret.",
    id: "input-otp",
    render: () => <InputOTPDemo />,
    title: "Input OTP",
  },
];
