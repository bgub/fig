import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  AlertCircleIcon,
  FolderIcon,
  InboxIcon,
  TerminalIcon,
} from "../components/icons.tsx";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AspectRatio,
  Avatar,
  AvatarFallback,
  AvatarGroup,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Kbd,
  KbdGroup,
  Progress,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  ScrollArea,
  Separator,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "../components/ui/index.ts";
import type { DemoEntry } from "./forms-demos.tsx";

const INVOICES = [
  {
    amount: "$250.00",
    invoice: "INV001",
    method: "Credit Card",
    status: "Paid",
  },
  { amount: "$150.00", invoice: "INV002", method: "PayPal", status: "Pending" },
  {
    amount: "$350.00",
    invoice: "INV003",
    method: "Bank Transfer",
    status: "Unpaid",
  },
  {
    amount: "$450.00",
    invoice: "INV004",
    method: "Credit Card",
    status: "Paid",
  },
];

const SCROLL_TAGS = Array.from({ length: 18 }, (_, i) => `v2.0.${18 - i}`);

function ProgressDemo(): FigNode {
  const [value, setValue] = useState(66);
  return (
    <div class="max-w-md space-y-3">
      <div class="flex items-center justify-between text-sm">
        <span class="font-medium" id="demo-build-progress">
          Build progress
        </span>
        <span class="text-muted-foreground tabular-nums">{value}%</span>
      </div>
      <Progress aria-labelledby="demo-build-progress" value={value} />
      <div class="flex gap-2">
        <Button
          mix={on("click", () => setValue((v) => Math.max(0, v - 15)))}
          size="sm"
          variant="outline"
        >
          -15%
        </Button>
        <Button
          mix={on("click", () => setValue((v) => Math.min(100, v + 15)))}
          size="sm"
          variant="outline"
        >
          +15%
        </Button>
      </div>
    </div>
  );
}

export const DISPLAY_DEMOS: readonly DemoEntry[] = [
  {
    category: "Data Display & Layout",
    description:
      "Sonner-styled toast notifications backed by @bgub/fig-headless/toast live region.",
    headless: true,
    id: "toast",
    render: () => (
      <div class="flex flex-wrap gap-2">
        <Button
          mix={on("click", () =>
            toast("Event has been created", {
              description: "Tuesday, December 15 at 2:00 PM",
            }),
          )}
          variant="outline"
        >
          Default Toast
        </Button>
        <Button
          mix={on("click", () =>
            toast.success("Deployment live", {
              description: "Production build finished in 1.8s.",
            }),
          )}
          variant="outline"
        >
          Success
        </Button>
        <Button
          mix={on("click", () =>
            toast.info("New update available", {
              description: "Fig 2.2.3 is ready to install.",
            }),
          )}
          variant="outline"
        >
          Info
        </Button>
        <Button
          mix={on("click", () =>
            toast.warning("Rate limit approaching", {
              description: "85% of your hourly quota has been used.",
            }),
          )}
          variant="outline"
        >
          Warning
        </Button>
        <Button
          mix={on("click", () =>
            toast.error("Failed to publish", {
              description: "Check your registry token and try again.",
            }),
          )}
          variant="outline"
        >
          Error
        </Button>
        <Button
          mix={on("click", () =>
            toast("Message archived", {
              action: {
                label: "Undo",
                onClick: () => toast.success("Message restored"),
              },
              description: "Moved to All Mail.",
            }),
          )}
          variant="secondary"
        >
          With Action
        </Button>
      </div>
    ),
    title: "Toast / Sonner",
  },
  {
    category: "Data Display & Layout",
    description: "Card layout with header action slot, content, and footer.",
    id: "card",
    render: () => (
      <Card class="max-w-md">
        <CardHeader>
          <CardTitle>Fig Design System</CardTitle>
          <CardDescription>
            Zero-dependency Tailwind v4 Neutral tokens with native primitives.
          </CardDescription>
          <CardAction>
            <Badge variant="secondary">v4</Badge>
          </CardAction>
        </CardHeader>
        <CardContent class="text-sm text-muted-foreground">
          Cards compose cleanly with forms, tables, and action footers using
          authentic shadcn/ui spacing and radius tokens.
        </CardContent>
        <CardFooter class="justify-between border-t">
          <span class="text-muted-foreground text-xs">Updated just now</span>
          <Button
            mix={on("click", () =>
              toast.info("Inspecting Fig Design System", {
                description: "Tokens, components, and usage stats.",
              }),
            )}
            size="sm"
          >
            Inspect
          </Button>
        </CardFooter>
      </Card>
    ),
    title: "Card",
  },
  {
    category: "Data Display & Layout",
    description:
      "Structured data table with header, body, footer, and caption.",
    id: "table",
    render: () => (
      <Table>
        <TableCaption>A list of your recent invoices.</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead class="w-[100px]">Invoice</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Method</TableHead>
            <TableHead class="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {INVOICES.map((row) => (
            <TableRow key={row.invoice}>
              <TableCell class="font-medium">{row.invoice}</TableCell>
              <TableCell>
                <Badge
                  variant={
                    row.status === "Paid"
                      ? "secondary"
                      : row.status === "Unpaid"
                        ? "destructive"
                        : "outline"
                  }
                >
                  {row.status}
                </Badge>
              </TableCell>
              <TableCell>{row.method}</TableCell>
              <TableCell class="text-right tabular-nums">
                {row.amount}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colspan={3}>Total</TableCell>
            <TableCell class="text-right tabular-nums">$1,200.00</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    ),
    title: "Table",
  },
  {
    category: "Data Display & Layout",
    description: "Default and destructive alert banners.",
    id: "alert",
    render: () => (
      <div class="grid max-w-xl gap-4">
        <Alert>
          <TerminalIcon />
          <AlertTitle>Heads up!</AlertTitle>
          <AlertDescription>
            You can copy any file in components/ui directly into your Fig app.
          </AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>
            Your session has expired. Please sign in again.
          </AlertDescription>
        </Alert>
      </div>
    ),
    title: "Alert",
  },
  {
    category: "Data Display & Layout",
    description: "Badges, Avatars, Kbd shortcuts, and Separator.",
    id: "badge-avatar-kbd",
    render: () => (
      <div class="flex flex-col gap-5">
        <div class="flex flex-wrap items-center gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="ghost">Ghost</Badge>
        </div>
        <Separator />
        <div class="flex flex-wrap items-center gap-6">
          <div class="flex items-center gap-3">
            <Avatar size="sm">
              <AvatarFallback>BG</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>FG</AvatarFallback>
            </Avatar>
            <Avatar size="lg">
              <AvatarFallback>UI</AvatarFallback>
            </Avatar>
          </div>
          <AvatarGroup>
            <Avatar>
              <AvatarFallback>BG</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>AR</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>MK</AvatarFallback>
            </Avatar>
          </AvatarGroup>
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <span>Command Palette:</span>
            <KbdGroup>
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </KbdGroup>
          </div>
        </div>
      </div>
    ),
    title: "Badge, Avatar, Kbd & Separator",
  },
  {
    category: "Data Display & Layout",
    description: "Progress bar, Skeleton placeholders, and loading Spinner.",
    id: "progress-skeleton-spinner",
    render: () => (
      <div class="grid gap-6 md:grid-cols-2">
        <ProgressDemo />
        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-4">
            <Skeleton class="size-10 rounded-full" />
            <div class="space-y-2">
              <Skeleton class="h-4 w-[200px]" />
              <Skeleton class="h-4 w-[150px]" />
            </div>
          </div>
          <div class="flex items-center gap-3 text-sm text-muted-foreground">
            <Spinner />
            <span>Syncing headless state...</span>
          </div>
        </div>
      </div>
    ),
    title: "Progress, Skeleton & Spinner",
  },
  {
    category: "Data Display & Layout",
    description: "Item rows and Empty state composition.",
    id: "item-empty",
    render: () => (
      <div class="grid gap-6 lg:grid-cols-2">
        <ItemGroup class="rounded-lg border">
          <Item>
            <ItemMedia variant="icon">
              <FolderIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Design Tokens</ItemTitle>
              <ItemDescription>
                OKLCH neutral palette synced to Tailwind v4 theme variables.
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                mix={on("click", () => toast("Opened Design Tokens"))}
                size="sm"
                variant="outline"
              >
                Open
              </Button>
            </ItemActions>
          </Item>
          <ItemSeparator />
          <Item>
            <ItemMedia variant="icon">
              <InboxIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Accessibility Suite</ItemTitle>
              <ItemDescription>
                Native focus management, ARIA wiring, and top-layer popups.
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Badge variant="secondary">Passing</Badge>
            </ItemActions>
          </Item>
        </ItemGroup>

        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No deployments yet</EmptyTitle>
            <EmptyDescription>
              Push a branch or trigger a preview build to see activity here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              mix={on("click", () => toast.info("Started preview build"))}
              size="sm"
            >
              Create deployment
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    ),
    title: "Item & Empty",
  },
  {
    category: "Data Display & Layout",
    description:
      "Interactive pointer-captured Resizable panels, AspectRatio container, and ScrollArea.",
    id: "resizable-scroll-aspect",
    render: () => (
      <div class="grid gap-6 lg:grid-cols-3">
        <div class="lg:col-span-2">
          <ResizablePanelGroup
            class="h-44 rounded-lg border"
            defaultSplit={40}
            direction="horizontal"
          >
            <ResizablePanel
              class="flex items-center justify-center p-4"
              slot="start"
            >
              <span class="font-semibold text-sm">Sidebar</span>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel
              class="flex items-center justify-center p-4"
              slot="end"
            >
              <span class="font-semibold text-sm">
                Drag handle or use Arrow keys
              </span>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
        <div class="grid gap-4">
          <ScrollArea class="h-44 rounded-lg border p-3">
            <h4 class="mb-2 text-xs font-medium text-muted-foreground">
              Releases (ScrollArea)
            </h4>
            {SCROLL_TAGS.map((tag) => (
              <div key={tag}>
                <div class="py-1 text-sm">{tag}</div>
                <Separator />
              </div>
            ))}
          </ScrollArea>
        </div>
        <div class="max-w-xs">
          <AspectRatio
            class="bg-muted flex items-center justify-center rounded-lg border text-sm text-muted-foreground"
            ratio={16 / 9}
          >
            16 : 9 AspectRatio
          </AspectRatio>
        </div>
      </div>
    ),
    title: "Resizable, Scroll Area & Aspect Ratio",
  },
];
