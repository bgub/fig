import type { FigNode } from "@bgub/fig";
import * as UI from "../../../demo-shadcn/src/components/ui/index.ts";
import * as Icon from "../../../demo-shadcn/src/components/icons.tsx";
import type { CatalogItem } from "./catalog.ts";

const panel =
  "rounded-[10px] border bg-card px-3.5 py-3 text-[14px] font-medium shadow-[0_2px_4px_#38162b09]";
const row = panel + " flex items-center gap-2.5";

// Keep overlays inline in the gallery. Only the detail pages open real popups.
export const samples = {
  button: () => (
    <>
      <UI.Button>
        <Icon.PlusIcon /> New project
      </UI.Button>
      <UI.Button variant="outline">Cancel</UI.Button>
    </>
  ),
  "button-group": () => (
    <UI.ButtonGroup>
      <UI.Button variant="outline">
        <Icon.MinusIcon />
      </UI.Button>
      <UI.Button variant="outline">100%</UI.Button>
      <UI.Button variant="outline">
        <Icon.PlusIcon />
      </UI.Button>
    </UI.ButtonGroup>
  ),
  checkbox: () => (
    <div class={row}>
      <UI.Checkbox aria-label="Remember me" defaultChecked /> Remember me
    </div>
  ),
  combobox: () => (
    <UI.Combobox
      aria-label="Framework"
      class="w-48"
      items={[{ value: "fig", label: "Fig" }]}
      placeholder="Find a framework…"
    />
  ),
  field: () => (
    <UI.Field class="max-w-48">
      <UI.FieldLabel>Display name</UI.FieldLabel>
      <UI.Input placeholder="Alex Morgan" />
      <UI.FieldDescription>Visible on your profile.</UI.FieldDescription>
    </UI.Field>
  ),
  form: () => (
    <UI.Form class="grid w-48 space-y-0 gap-2" onSubmit={() => undefined}>
      <UI.Label>Email address</UI.Label>
      <UI.Input placeholder="you@example.com" />
      <UI.FormSubmit size="sm">Subscribe</UI.FormSubmit>
    </UI.Form>
  ),
  input: () => <UI.Input class="max-w-48" placeholder="you@example.com" />,
  "input-group": () => (
    <UI.InputGroup class="max-w-48">
      <UI.InputGroupInput placeholder="Search…" />
      <UI.InputGroupAddon>
        <Icon.SearchIcon />
      </UI.InputGroupAddon>
      <UI.InputGroupAddon align="inline-end">
        <UI.Kbd>⌘ K</UI.Kbd>
      </UI.InputGroupAddon>
    </UI.InputGroup>
  ),
  "input-otp": () => (
    <UI.InputOTP maxLength={4} defaultValue="482">
      <UI.InputOTPGroup>
        {[0, 1, 2, 3].map((index) => (
          <UI.InputOTPSlot key={index} index={index} />
        ))}
      </UI.InputOTPGroup>
    </UI.InputOTP>
  ),
  label: () => (
    <UI.Label>
      <Icon.MailIcon /> Email address <span class="text-destructive">*</span>
    </UI.Label>
  ),
  "native-select": () => (
    <UI.NativeSelect>
      <UI.NativeSelectOption>English (US)</UI.NativeSelectOption>
    </UI.NativeSelect>
  ),
  "number-field": () => (
    <UI.NumberField defaultValue={12}>
      <UI.NumberFieldGroup>
        <UI.NumberFieldDecrement />
        <UI.NumberFieldInput aria-label="Quantity" />
        <UI.NumberFieldIncrement />
      </UI.NumberFieldGroup>
    </UI.NumberField>
  ),
  "radio-group": () => (
    <UI.RadioGroup defaultValue="monthly">
      <UI.Label>
        <UI.RadioGroupItem value="monthly" /> Monthly
      </UI.Label>
      <UI.Label>
        <UI.RadioGroupItem value="yearly" /> Yearly
      </UI.Label>
    </UI.RadioGroup>
  ),
  select: () => (
    <UI.Select>
      <UI.SelectTrigger aria-label="Plan" class="w-40">
        <UI.SelectValue placeholder="Choose a plan" />
      </UI.SelectTrigger>
    </UI.Select>
  ),
  slider: () => (
    <UI.Slider class="max-w-48" defaultValue={64} aria-label="Volume" />
  ),
  switch: () => (
    <div class={row}>
      <Icon.BellIcon /> Notifications{" "}
      <UI.Switch aria-label="Notifications" defaultChecked />
    </div>
  ),
  textarea: () => (
    <UI.Textarea class="max-w-48" placeholder="Write a message…" />
  ),

  "alert-dialog": () => (
    <div class={panel}>
      <strong>Delete this file?</strong>
      <div class="mt-2.5 flex items-center gap-2.5">
        <UI.Button size="sm" variant="outline">
          Cancel
        </UI.Button>
        <UI.Button size="sm" variant="destructive">
          Delete
        </UI.Button>
      </div>
    </div>
  ),
  command: () => (
    <div class="w-48 rounded-lg border bg-card shadow-sm">
      <div class="flex items-center gap-2 border-b p-2 text-muted-foreground">
        <Icon.SearchIcon /> Type a command…
      </div>
      <div class="m-1 flex items-center gap-2 rounded bg-muted p-1.5">
        <Icon.PlusIcon /> New file <UI.Kbd class="ml-auto">⌘ N</UI.Kbd>
      </div>
    </div>
  ),
  "context-menu": () => (
    <div class="relative flex h-24 w-48 items-start rounded-lg border border-dashed p-3 text-muted-foreground">
      Right click
      <svg
        class="absolute left-14 top-9"
        width="18"
        height="20"
        viewBox="0 0 18 20"
        fill="black"
        stroke="white"
      >
        <path d="M1 1v16l4-4 3 6 3-2-3-6h6Z" />
      </svg>
      <div class="absolute right-1 bottom-1 grid gap-1 rounded-md border bg-card px-3 py-2 text-xs text-foreground shadow-sm">
        <span>Copy</span>
        <span>Paste</span>
      </div>
    </div>
  ),
  dialog: () => (
    <div class={panel}>
      <strong>Save changes?</strong>
      <div class="mt-2.5 flex items-center gap-2.5">
        <UI.Button size="sm" variant="outline">
          Cancel
        </UI.Button>
        <UI.Button size="sm">Save</UI.Button>
      </div>
    </div>
  ),
  "dropdown-menu": () => (
    <div class="grid w-36 gap-1 rounded-lg border bg-card p-1 shadow-sm">
      <div class="flex items-center gap-2 rounded bg-muted px-2 py-1">
        <Icon.UserIcon /> Profile
      </div>
      <div class="flex items-center gap-2 px-2 py-1">
        <Icon.SettingsIcon /> Settings
      </div>
      <UI.Separator />
      <div class="flex items-center gap-2 px-2 py-1">
        <Icon.LogOutIcon /> Sign out
      </div>
    </div>
  ),
  "hover-card": () => (
    <div class="grid justify-items-center gap-2">
      <span class="font-medium underline underline-offset-4">@fig</span>
      <div class={row}>
        <img src="/fig.png" alt="" width="28" height="28" />
        <span>
          Fig
          <br />
          <span class="text-xs text-muted-foreground">A tiny UI library</span>
        </span>
      </div>
    </div>
  ),
  menubar: () => (
    <UI.Menubar>
      {["File", "Edit", "View"].map((label) => (
        <UI.MenubarMenu key={label}>
          <UI.MenubarTrigger>{label}</UI.MenubarTrigger>
        </UI.MenubarMenu>
      ))}
    </UI.Menubar>
  ),
  popover: () => (
    <div class="grid justify-items-center gap-2">
      <UI.Button size="sm" variant="outline">
        <Icon.SettingsIcon /> Settings
      </UI.Button>
      <div class={row}>
        Show grid <UI.Switch aria-label="Show grid" defaultChecked />
      </div>
    </div>
  ),
  sheet: () => (
    <div class="flex h-24 w-44 justify-end overflow-hidden rounded-lg border bg-black/20">
      <div class="w-2/3 bg-card p-3 shadow-md">
        <div class="mb-3 flex items-center justify-between font-medium">
          Filters <Icon.XIcon />
        </div>
        <UI.Skeleton class="mb-2 h-2 w-full" />
        <UI.Skeleton class="h-2 w-2/3" />
      </div>
    </div>
  ),
  tooltip: () => (
    <div class="grid justify-items-center gap-2">
      <div class="relative rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground">
        Copy link
        <span class="absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rotate-45 bg-primary" />
      </div>
      <UI.Button size="icon" variant="outline">
        <Icon.CopyIcon />
      </UI.Button>
    </div>
  ),

  accordion: () => (
    <UI.Accordion type="single" class="max-w-48">
      <UI.AccordionItem value="one">
        <UI.AccordionTrigger>Getting started</UI.AccordionTrigger>
      </UI.AccordionItem>
      <UI.AccordionItem value="two">
        <UI.AccordionTrigger>Configuration</UI.AccordionTrigger>
      </UI.AccordionItem>
    </UI.Accordion>
  ),
  breadcrumb: () => (
    <UI.Breadcrumb>
      <UI.BreadcrumbList>
        <UI.BreadcrumbItem>Home</UI.BreadcrumbItem>
        <UI.BreadcrumbSeparator />
        <UI.BreadcrumbItem>Docs</UI.BreadcrumbItem>
        <UI.BreadcrumbSeparator />
        <UI.BreadcrumbItem>
          <UI.BreadcrumbPage>Guide</UI.BreadcrumbPage>
        </UI.BreadcrumbItem>
      </UI.BreadcrumbList>
    </UI.Breadcrumb>
  ),
  collapsible: () => (
    <UI.Collapsible defaultOpen class="w-44">
      <UI.CollapsibleTrigger class="flex w-full items-center justify-between font-medium">
        <Icon.FolderIcon /> Project files <Icon.ChevronsUpDownIcon />
      </UI.CollapsibleTrigger>
      <UI.CollapsibleContent class="mt-2 grid gap-1 font-mono text-xs">
        <div class="rounded border p-1.5">index.ts</div>
        <div class="rounded border p-1.5">app.tsx</div>
      </UI.CollapsibleContent>
    </UI.Collapsible>
  ),
  pagination: () => (
    <UI.Pagination>
      <UI.PaginationContent>
        {[1, 2, 3].map((page) => (
          <UI.PaginationItem key={page}>
            <UI.PaginationLink isActive={page === 2}>{page}</UI.PaginationLink>
          </UI.PaginationItem>
        ))}
      </UI.PaginationContent>
    </UI.Pagination>
  ),
  tabs: () => (
    <UI.Tabs defaultValue="account">
      <UI.TabsList>
        <UI.TabsTrigger value="account">Account</UI.TabsTrigger>
        <UI.TabsTrigger value="security">Security</UI.TabsTrigger>
      </UI.TabsList>
    </UI.Tabs>
  ),
  toggle: () => (
    <UI.Toggle variant="outline" defaultPressed>
      <Icon.BoldIcon /> Bold
    </UI.Toggle>
  ),
  "toggle-group": () => (
    <UI.ToggleGroup variant="outline" defaultValue="left">
      <UI.ToggleGroupItem value="left">
        <Icon.AlignLeftIcon />
      </UI.ToggleGroupItem>
      <UI.ToggleGroupItem value="center">
        <Icon.AlignCenterIcon />
      </UI.ToggleGroupItem>
      <UI.ToggleGroupItem value="right">
        <Icon.AlignRightIcon />
      </UI.ToggleGroupItem>
    </UI.ToggleGroup>
  ),

  alert: () => (
    <UI.Alert class="max-w-48">
      <Icon.InfoIcon />
      <UI.AlertTitle>Heads up!</UI.AlertTitle>
      <UI.AlertDescription>Update available.</UI.AlertDescription>
    </UI.Alert>
  ),
  "aspect-ratio": () => (
    <UI.AspectRatio ratio={16 / 9} class="max-w-48 rounded-lg">
      <img
        src="/photos/coast.webp"
        alt=""
        loading="lazy"
        class="size-full object-cover"
      />
      <span class="absolute right-2 bottom-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
        16:9
      </span>
    </UI.AspectRatio>
  ),
  avatar: () => (
    <UI.AvatarGroup>
      {["AJ", "BL", "+3"].map((text) => (
        <UI.Avatar size="lg" key={text}>
          <UI.AvatarFallback>{text}</UI.AvatarFallback>
        </UI.Avatar>
      ))}
    </UI.AvatarGroup>
  ),
  badge: () => (
    <>
      <UI.Badge>New</UI.Badge>
      <UI.Badge variant="secondary">Beta</UI.Badge>
      <UI.Badge variant="outline">
        <Icon.CheckIcon /> Stable
      </UI.Badge>
    </>
  ),
  card: () => (
    <UI.Card class="w-48 gap-1 p-4">
      <UI.CardDescription>Active users</UI.CardDescription>
      <UI.CardTitle class="text-2xl">1,284</UI.CardTitle>
    </UI.Card>
  ),
  empty: () => (
    <UI.Empty class="max-w-48 gap-2 p-4 md:p-4">
      <Icon.InboxIcon class="size-6" />
      <UI.EmptyTitle class="text-sm">No messages</UI.EmptyTitle>
    </UI.Empty>
  ),
  item: () => (
    <UI.Item variant="outline" class="w-48 gap-2 p-3">
      <Icon.FolderIcon />
      <UI.ItemContent>
        <UI.ItemTitle>Documents</UI.ItemTitle>
      </UI.ItemContent>
      <Icon.ChevronRightIcon />
    </UI.Item>
  ),
  kbd: () => (
    <UI.KbdGroup>
      <UI.Kbd>⌘</UI.Kbd>
      <UI.Kbd>Shift</UI.Kbd>
      <UI.Kbd>P</UI.Kbd>
    </UI.KbdGroup>
  ),
  progress: () => (
    <div class="grid w-48 gap-2">
      <div class="flex justify-between text-xs">
        Uploading <span>72%</span>
      </div>
      <UI.Progress value={72} />
    </div>
  ),
  resizable: () => (
    <UI.ResizablePanelGroup
      class="max-w-48 rounded-lg border"
      defaultSplit={40}
    >
      <UI.ResizablePanel class="grid h-20 place-items-center bg-muted">
        <Icon.PanelLeftIcon />
      </UI.ResizablePanel>
      <UI.ResizableHandle withHandle />
      <UI.ResizablePanel class="grid h-20 place-items-center">
        Content
      </UI.ResizablePanel>
    </UI.ResizablePanelGroup>
  ),
  "scroll-area": () => (
    <UI.ScrollArea class="h-24 w-40 rounded-lg border px-3">
      {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day) => (
        <div key={day} class="border-b py-1.5 text-xs">
          {day}
        </div>
      ))}
    </UI.ScrollArea>
  ),
  separator: () => (
    <div class="grid w-40 gap-2">
      <strong>Workspace</strong>
      <UI.Separator />
      <span class="text-muted-foreground">Personal account</span>
    </div>
  ),
  skeleton: () => (
    <div class="flex items-center gap-3">
      <UI.Skeleton class="size-10 rounded-full" />
      <div class="grid gap-2">
        <UI.Skeleton class="h-3 w-32" />
        <UI.Skeleton class="h-3 w-20" />
      </div>
    </div>
  ),
  sonner: () => (
    <div class={row}>
      <Icon.CheckCircle2Icon /> Sent{" "}
      <UI.Button variant="secondary" size="sm">
        Undo
      </UI.Button>
    </div>
  ),
  spinner: () => (
    <UI.Button disabled>
      <UI.Spinner /> Loading…
    </UI.Button>
  ),
  table: () => (
    <div class="w-48">
      <UI.Table>
        <UI.TableHeader>
          <UI.TableRow>
            <UI.TableHead>Plan</UI.TableHead>
            <UI.TableHead class="text-right">Price</UI.TableHead>
          </UI.TableRow>
        </UI.TableHeader>
        <UI.TableBody>
          <UI.TableRow>
            <UI.TableCell>Pro</UI.TableCell>
            <UI.TableCell class="text-right">$12</UI.TableCell>
          </UI.TableRow>
        </UI.TableBody>
      </UI.Table>
    </div>
  ),
  toast: () => (
    <div class={row}>
      <Icon.CheckIcon /> Changes saved{" "}
      <Icon.XIcon class="text-muted-foreground" />
    </div>
  ),
} satisfies Record<CatalogItem["name"], () => FigNode>;
