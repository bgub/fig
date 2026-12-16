import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  ChevronsUpDownIcon,
  ItalicIcon,
  UnderlineIcon,
} from "../components/icons.tsx";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
} from "../components/ui/index.ts";
import type { DemoEntry } from "./forms-demos.tsx";

const PAGE_COUNT = 10;

/** Page numbers to show, with `null` marking a collapsed run. */
function pageWindow(page: number, count: number): readonly (number | null)[] {
  const pages = new Set([1, count, page - 1, page, page + 1]);
  const visible = [...pages]
    .filter((n) => n >= 1 && n <= count)
    .sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const n of visible) {
    const prev = out[out.length - 1];
    if (typeof prev === "number" && n - prev > 1) {
      // A gap of exactly one page shows that page instead of an ellipsis.
      out.push(n - prev === 2 ? prev + 1 : null);
    }
    out.push(n);
  }
  return out;
}

function PaginationDemo(): FigNode {
  const [page, setPage] = useState(2);
  const go = (next: number) =>
    on("click", (event) => {
      event.preventDefault();
      setPage(Math.min(PAGE_COUNT, Math.max(1, next)));
    });
  const atStart = page === 1;
  const atEnd = page === PAGE_COUNT;

  return (
    <div class="flex flex-col items-center gap-2">
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              aria-disabled={atStart ? "true" : undefined}
              class={atStart ? "pointer-events-none opacity-50" : undefined}
              href="#demo-breadcrumb-pagination"
              mix={go(page - 1)}
              tabindex={atStart ? -1 : undefined}
            />
          </PaginationItem>
          {pageWindow(page, PAGE_COUNT).map((n, index) =>
            n === null ? (
              <PaginationItem key={`gap-${index}`}>
                <PaginationEllipsis />
              </PaginationItem>
            ) : (
              <PaginationItem key={n}>
                <PaginationLink
                  href="#demo-breadcrumb-pagination"
                  isActive={page === n}
                  mix={go(n)}
                >
                  {n}
                </PaginationLink>
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            <PaginationNext
              aria-disabled={atEnd ? "true" : undefined}
              class={atEnd ? "pointer-events-none opacity-50" : undefined}
              href="#demo-breadcrumb-pagination"
              mix={go(page + 1)}
              tabindex={atEnd ? -1 : undefined}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
      <span class="text-muted-foreground text-xs">
        Page {page} of {PAGE_COUNT}
      </span>
    </div>
  );
}

function ToggleDemo(): FigNode {
  const [formats, setFormats] = useState<readonly string[]>(["bold"]);
  const [align, setAlign] = useState("left");

  return (
    <div class="flex flex-wrap items-center gap-4">
      <Toggle aria-label="Toggle italic" defaultPressed variant="outline">
        <ItalicIcon />
        Italic
      </Toggle>

      <ToggleGroup
        aria-label="Text formatting"
        onValueChange={(vals) => {
          if (Array.isArray(vals)) setFormats(vals);
        }}
        type="multiple"
        value={formats}
        variant="outline"
      >
        <ToggleGroupItem aria-label="Bold" value="bold">
          <BoldIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Italic" value="italic">
          <ItalicIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Underline" value="underline">
          <UnderlineIcon />
        </ToggleGroupItem>
      </ToggleGroup>

      <ToggleGroup
        aria-label="Text alignment"
        onValueChange={(val) => {
          if (typeof val === "string" && val) setAlign(val);
        }}
        type="single"
        value={align}
        variant="outline"
      >
        <ToggleGroupItem aria-label="Align left" value="left">
          <AlignLeftIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Align center" value="center">
          <AlignCenterIcon />
        </ToggleGroupItem>
        <ToggleGroupItem aria-label="Align right" value="right">
          <AlignRightIcon />
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

export const NAVIGATION_DEMOS: readonly DemoEntry[] = [
  {
    category: "Navigation & Disclosure",
    description:
      "Horizontal & vertical tabs in both default pill and underline variants, backed by @bgub/fig-headless/tabs.",
    headless: true,
    id: "tabs",
    render: () => (
      <div class="grid gap-6 lg:grid-cols-2">
        <Tabs class="w-full" defaultValue="account">
          <TabsList aria-label="Account tabs">
            <TabsTrigger value="account">Account</TabsTrigger>
            <TabsTrigger value="password">Password</TabsTrigger>
            <TabsTrigger disabled value="billing">
              Billing
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account">
            <Card>
              <CardHeader>
                <CardTitle>Account</CardTitle>
                <CardDescription>
                  Update your profile name and workspace handle.
                </CardDescription>
              </CardHeader>
              <CardContent class="text-sm text-muted-foreground">
                Keyboard arrow keys navigate and activate tabs seamlessly.
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="password">
            <Card>
              <CardHeader>
                <CardTitle>Password</CardTitle>
                <CardDescription>
                  Change your password and configure passkeys.
                </CardDescription>
              </CardHeader>
              <CardContent class="text-sm text-muted-foreground">
                Sessions on other devices can be revoked individually.
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="billing">Billing details</TabsContent>
        </Tabs>

        <Tabs class="w-full" defaultValue="overview">
          <TabsList
            aria-label="Project sections"
            class="w-full justify-start"
            variant="line"
          >
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="analytics">Analytics</TabsTrigger>
            <TabsTrigger value="reports">Reports</TabsTrigger>
          </TabsList>
          <TabsContent class="pt-3 text-muted-foreground" value="overview">
            Line variant tabs with crisp underline indicator.
          </TabsContent>
          <TabsContent class="pt-3 text-muted-foreground" value="analytics">
            Real-time latency and throughput metrics appear here.
          </TabsContent>
          <TabsContent class="pt-3 text-muted-foreground" value="reports">
            Export weekly summaries as CSV or JSON.
          </TabsContent>
        </Tabs>

        <Tabs
          class="w-full lg:col-span-2"
          defaultValue="general"
          orientation="vertical"
        >
          <TabsList aria-label="Settings sections">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="members">Members</TabsTrigger>
            <TabsTrigger value="integrations">Integrations</TabsTrigger>
          </TabsList>
          <TabsContent class="text-muted-foreground text-sm" value="general">
            Vertical tabs use Up/Down arrow keys to move between sections.
          </TabsContent>
          <TabsContent class="text-muted-foreground text-sm" value="members">
            Invite teammates and manage roles.
          </TabsContent>
          <TabsContent
            class="text-muted-foreground text-sm"
            value="integrations"
          >
            Connect GitHub, Slack, and Linear.
          </TabsContent>
        </Tabs>
      </div>
    ),
    title: "Tabs",
  },
  {
    category: "Navigation & Disclosure",
    description:
      "Accessible accordion & collapsible disclosure backed by @bgub/fig-headless/accordion.",
    headless: true,
    id: "accordion-collapsible",
    render: () => (
      <div class="grid gap-8 lg:grid-cols-2">
        <Accordion collapsible defaultValue="item-1" type="single">
          <AccordionItem value="item-1">
            <AccordionTrigger>Is it accessible?</AccordionTrigger>
            <AccordionContent>
              Yes. It adheres to the WAI-ARIA Accordion design pattern via
              @bgub/fig-headless/accordion.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-2">
            <AccordionTrigger>Is it styled?</AccordionTrigger>
            <AccordionContent>
              Yes. It ships with authentic shadcn/ui v4 Neutral design tokens
              and light/dark support.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-3">
            <AccordionTrigger>Does it use Fig mixins?</AccordionTrigger>
            <AccordionContent>
              Yes. Behavior attaches directly to native host elements with zero
              extra wrapper DOM.
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <Collapsible class="w-full max-w-sm space-y-2" defaultOpen>
          <div class="flex items-center justify-between gap-4 px-1">
            <h4 class="text-sm font-semibold">@bgub starred 3 repositories</h4>
            <CollapsibleTrigger
              aria-label="Toggle repositories"
              class={buttonVariants({ size: "icon-sm", variant: "ghost" })}
            >
              <ChevronsUpDownIcon class="size-4" />
            </CollapsibleTrigger>
          </div>
          <div class="rounded-md border px-4 py-2 font-mono text-sm">
            @bgub/fig
          </div>
          <CollapsibleContent class="space-y-2">
            <div class="rounded-md border px-4 py-2 font-mono text-sm">
              @bgub/fig-headless
            </div>
            <div class="rounded-md border px-4 py-2 font-mono text-sm">
              @bgub/fig-tanstack-start
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    ),
    title: "Accordion & Collapsible",
  },
  {
    category: "Navigation & Disclosure",
    description:
      "Single & multiple ToggleGroup backed by @bgub/fig-headless/toolbar roving focus.",
    headless: true,
    id: "toggle-group",
    render: () => <ToggleDemo />,
    title: "Toggle & Toggle Group",
  },
  {
    category: "Navigation & Disclosure",
    description: "Hierarchical breadcrumb trail and interactive pagination.",
    id: "breadcrumb-pagination",
    render: () => (
      <div class="flex flex-col gap-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="#demo-form">Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbEllipsis />
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink href="#demo-tabs">Navigation</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Breadcrumb</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <PaginationDemo />
      </div>
    ),
    title: "Breadcrumb & Pagination",
  },
];
