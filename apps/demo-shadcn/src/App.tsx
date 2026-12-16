import { type FigNode, useReactive, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  CommandIcon,
  MoonIcon,
  PanelLeftIcon,
  SearchIcon,
  SunIcon,
} from "./components/icons.tsx";
import {
  Badge,
  Button,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  type CommandItemData,
  CommandList,
  Input,
  Kbd,
  KbdGroup,
  ScrollArea,
  Separator,
  toast,
  Toaster,
  TooltipProvider,
} from "./components/ui/index.ts";
import { DISPLAY_DEMOS } from "./demos/display-demos.tsx";
import { type DemoEntry, FORMS_DEMOS } from "./demos/forms-demos.tsx";
import { NAVIGATION_DEMOS } from "./demos/navigation-demos.tsx";
import { OVERLAYS_DEMOS } from "./demos/overlays-demos.tsx";
import { cn } from "./lib/utils.ts";

const ALL_DEMOS: readonly DemoEntry[] = [
  ...FORMS_DEMOS,
  ...OVERLAYS_DEMOS,
  ...NAVIGATION_DEMOS,
  ...DISPLAY_DEMOS,
];

/** One module per component in components/ui (barrel and tests excluded). */
const UI_MODULE_COUNT = Object.keys(
  import.meta.glob(["./components/ui/*.tsx", "!./components/ui/*.test.tsx"], {
    eager: true,
  }),
).length;

const CATEGORIES = [
  "Forms & Inputs",
  "Overlays & Menus",
  "Navigation & Disclosure",
  "Data Display & Layout",
] as const;

const PALETTE_ITEMS: readonly CommandItemData[] = [
  ...ALL_DEMOS.map((demo) => ({
    group: demo.category,
    keywords: [demo.id, demo.description],
    label: demo.title,
    value: `nav:${demo.id}`,
  })),
  {
    group: "Actions",
    keywords: ["dark", "light", "theme"],
    label: "Toggle Dark Mode",
    value: "action:theme",
  },
  {
    group: "Actions",
    keywords: ["notification", "sonner"],
    label: "Trigger Sample Toast",
    value: "action:toast",
  },
];

export function App(): FigNode {
  const [dark, setDark] = useState(false);
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // A section to scroll to once the commit that reveals it has landed.
  const [scrollTarget, setScrollTarget] = useState<{ id: string } | null>(null);

  useReactive(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useReactive((signal) => {
    window.addEventListener(
      "keydown",
      (event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "k"
        ) {
          // Never stack the palette over another open modal dialog.
          const modal = document.querySelector("dialog[open]");
          if (modal && modal.getAttribute("data-slot") !== "command-dialog") {
            return;
          }
          event.preventDefault();
          setPaletteOpen((open) => !open);
        }
      },
      { signal },
    );
  }, []);

  useReactive(
    (signal) => {
      if (!sidebarOpen) return;
      window.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            setSidebarOpen(false);
          }
        },
        { signal },
      );
    },
    [sidebarOpen],
  );

  useReactive(() => {
    if (!scrollTarget) return;
    document
      .getElementById(`demo-${scrollTarget.id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scrollTarget]);

  const normalized = query.trim().toLowerCase();
  const visibleDemos = ALL_DEMOS.filter((demo) => {
    if (!normalized) return true;
    return (
      demo.title.toLowerCase().includes(normalized) ||
      demo.description.toLowerCase().includes(normalized) ||
      demo.category.toLowerCase().includes(normalized) ||
      demo.id.toLowerCase().includes(normalized)
    );
  });

  const jumpTo = (id: string): void => {
    setActiveId(id);
    setSidebarOpen(false);
    // A filtered-out section is not rendered; clear the filter first and
    // scroll after the commit that mounts it.
    if (!visibleDemos.some((demo) => demo.id === id)) setQuery("");
    setScrollTarget({ id });
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div class="min-h-screen bg-background text-foreground">
        {/* Sticky Top Header */}
        <header class="sticky top-0 z-40 border-b bg-background/95 backdrop-blur-sm">
          <div class="mx-auto flex h-14 max-w-screen-2xl items-center gap-2 px-4 sm:gap-3 lg:px-6">
            <Button
              aria-expanded={sidebarOpen ? "true" : "false"}
              aria-label="Toggle navigation"
              class="shrink-0 lg:hidden"
              mix={on("click", () => setSidebarOpen((v) => !v))}
              size="icon-sm"
              variant="ghost"
            >
              <PanelLeftIcon />
            </Button>

            <div class="flex min-w-0 items-center gap-2.5">
              <div class="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-bold">
                F
              </div>
              <span class="truncate text-sm font-semibold tracking-tight">
                shadcn/ui for Fig
              </span>
              <Badge class="hidden sm:inline-flex" variant="secondary">
                @bgub/fig-headless
              </Badge>
            </div>

            <div class="ml-auto flex shrink-0 items-center gap-2">
              {/* Icon-only on phones; full search field from `sm` up. */}
              <Button
                aria-label="Open command menu"
                class="text-muted-foreground size-8 justify-center px-0 text-xs sm:w-56 sm:justify-between sm:px-2.5"
                mix={on("click", () => setPaletteOpen(true))}
                size="sm"
                variant="outline"
              >
                <span class="flex items-center gap-2">
                  <CommandIcon class="size-3.5" />
                  <span class="hidden sm:inline">Command menu...</span>
                </span>
                <KbdGroup class="hidden sm:inline-flex">
                  <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd>
                </KbdGroup>
              </Button>

              <Button
                aria-label={
                  dark ? "Switch to light mode" : "Switch to dark mode"
                }
                data-testid="theme-toggle"
                mix={on("click", () => setDark((d) => !d))}
                size="icon-sm"
                variant="outline"
              >
                {dark ? <SunIcon /> : <MoonIcon />}
              </Button>
            </div>
          </div>
        </header>

        <div class="mx-auto flex max-w-screen-2xl">
          {sidebarOpen ? (
            <div
              aria-hidden="true"
              class="fixed inset-x-0 top-14 bottom-0 z-20 bg-black/10 backdrop-blur-xs lg:hidden"
              data-slot="sidebar-backdrop"
              mix={on("click", () => setSidebarOpen(false))}
            />
          ) : null}
          {/* Sidebar Navigation */}
          <aside
            class={cn(
              "border-r bg-background w-64 shrink-0 lg:sticky lg:top-14 lg:z-auto lg:block lg:h-[calc(100vh-3.5rem)] lg:shadow-none",
              sidebarOpen
                ? "fixed top-14 bottom-0 left-0 z-30 block shadow-lg"
                : "hidden",
            )}
          >
            <div class="p-3">
              <div class="relative">
                <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
                <Input
                  aria-label="Filter components"
                  class="h-8 pl-8 text-xs"
                  mix={on("input", (event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    setQuery(target.value);
                  })}
                  placeholder="Filter components..."
                  value={query}
                />
              </div>
            </div>
            <Separator />
            <ScrollArea class="h-[calc(100%-3.75rem)] p-3">
              <nav aria-label="Components" class="flex flex-col gap-5">
                {CATEGORIES.map((category) => {
                  const entries = visibleDemos.filter(
                    (d) => d.category === category,
                  );
                  if (entries.length === 0) return null;
                  return (
                    <div class="flex flex-col gap-1" key={category}>
                      <div class="text-muted-foreground px-2 pb-1 text-xs font-semibold">
                        {category}
                      </div>
                      {entries.map((entry) => (
                        <button
                          class={cn(
                            "flex items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors cursor-pointer hover:bg-accent hover:text-accent-foreground",
                            activeId === entry.id
                              ? "bg-accent text-accent-foreground font-medium"
                              : "text-muted-foreground",
                          )}
                          key={entry.id}
                          mix={on("click", () => jumpTo(entry.id))}
                          type="button"
                        >
                          <span class="truncate">{entry.title}</span>
                          {entry.headless ? (
                            <span
                              class="bg-primary/60 size-1.5 shrink-0 rounded-full"
                              title="Powered by @bgub/fig-headless"
                            />
                          ) : null}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </nav>
            </ScrollArea>
          </aside>

          {/* Main Showcase Content */}
          <main class="min-w-0 flex-1 px-4 py-8 lg:px-10">
            <div class="mx-auto max-w-4xl space-y-10">
              <section class="space-y-3">
                <div class="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{UI_MODULE_COUNT} UI Modules</Badge>
                  <Badge variant="outline">Tailwind v4 OKLCH</Badge>
                  <Badge variant="outline">Native Top-Layer & Mixins</Badge>
                </div>
                <h1 class="text-3xl font-bold tracking-tight">
                  shadcn/ui Component Suite for Fig
                </h1>
                <p class="text-muted-foreground max-w-2xl text-base leading-relaxed">
                  Faithful Fig implementations of the shadcn/ui v4 component
                  library. Interactive widgets are backed directly by{" "}
                  <code class="bg-muted rounded px-1.5 py-0.5 font-mono text-xs text-foreground">
                    @bgub/fig-headless
                  </code>{" "}
                  with native DOM semantics, top-layer dialogs/popovers, and
                  accessible keyboard navigation.
                </p>
              </section>

              <Separator />

              {visibleDemos.length === 0 ? (
                <div class="rounded-lg border border-dashed p-12 text-center">
                  <p class="text-muted-foreground text-sm">
                    No components match "{query}".
                  </p>
                  <Button
                    class="mt-3"
                    mix={on("click", () => setQuery(""))}
                    size="sm"
                    variant="outline"
                  >
                    Clear filter
                  </Button>
                </div>
              ) : (
                <div class="space-y-12">
                  {visibleDemos.map((demo) => (
                    <section
                      class="scroll-mt-20 space-y-4"
                      id={`demo-${demo.id}`}
                      key={demo.id}
                    >
                      <div class="flex flex-wrap items-baseline justify-between gap-2">
                        <div class="space-y-1">
                          <div class="flex items-center gap-2">
                            <h2 class="text-xl font-semibold tracking-tight">
                              {demo.title}
                            </h2>
                            {demo.headless ? (
                              <Badge variant="secondary">fig-headless</Badge>
                            ) : null}
                          </div>
                          <p class="text-muted-foreground text-sm">
                            {demo.description}
                          </p>
                        </div>
                        <span class="text-muted-foreground text-xs">
                          {demo.category}
                        </span>
                      </div>
                      <div class="rounded-xl border bg-card/50 p-6">
                        {demo.render()}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </main>
        </div>

        {/* Global ⌘K Command Dialog */}
        <CommandDialog
          onOpenChange={(next) => setPaletteOpen(next)}
          open={paletteOpen}
        >
          <Command
            items={PALETTE_ITEMS}
            onAction={(item) => {
              setPaletteOpen(false);
              if (item.value === "action:theme") {
                setDark((d) => !d);
              } else if (item.value === "action:toast") {
                toast.success("Triggered from Command Dialog");
              } else if (item.value.startsWith("nav:")) {
                jumpTo(item.value.slice(4));
              }
            }}
          >
            {(cmd) => (
              <>
                <CommandInput placeholder="Jump to component or run action..." />
                <CommandList>
                  {[...CATEGORIES, "Actions"].map((group) => (
                    <CommandGroup heading={group} key={group}>
                      {cmd.items
                        .filter((i) => i.group === group)
                        .map((item) => (
                          <CommandItem item={item} key={item.value}>
                            {item.label}
                          </CommandItem>
                        ))}
                    </CommandGroup>
                  ))}
                </CommandList>
                <CommandEmpty>No matching components or actions.</CommandEmpty>
              </>
            )}
          </Command>
        </CommandDialog>

        <Toaster />
      </div>
    </TooltipProvider>
  );
}
