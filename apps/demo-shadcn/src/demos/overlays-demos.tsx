import { type FigNode, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import {
  BellIcon,
  CalendarIcon,
  CopyIcon,
  CreditCardIcon,
  LogOutIcon,
  MailIcon,
  SettingsIcon,
  Trash2Icon,
  UserIcon,
} from "../components/icons.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Avatar,
  AvatarFallback,
  buttonVariants,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  type CommandItemData,
  CommandList,
  CommandShortcut,
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Input,
  Label,
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../components/ui/index.ts";
import type { DemoEntry } from "./forms-demos.tsx";

const COMMAND_ITEMS: readonly CommandItemData[] = [
  {
    group: "Suggestions",
    icon: <CalendarIcon />,
    label: "Calendar",
    value: "calendar",
  },
  {
    group: "Suggestions",
    icon: <MailIcon />,
    label: "Send Email",
    shortcut: "⌘E",
    value: "email",
  },
  {
    group: "Suggestions",
    icon: <BellIcon />,
    label: "Notifications",
    value: "notifications",
  },
  {
    group: "Settings",
    icon: <UserIcon />,
    label: "Profile",
    shortcut: "⌘P",
    value: "profile",
  },
  {
    group: "Settings",
    icon: <CreditCardIcon />,
    label: "Billing",
    shortcut: "⌘B",
    value: "billing",
  },
  {
    group: "Settings",
    icon: <SettingsIcon />,
    label: "Settings",
    shortcut: "⌘,",
    value: "settings",
  },
];

function DropdownMenuDemo(): FigNode {
  const [showStatusBar, setShowStatusBar] = useState(true);
  const [showPanel, setShowPanel] = useState(false);
  const [position, setPosition] = useState("bottom");

  return (
    <div class="flex flex-wrap items-center gap-3">
      <DropdownMenu>
        <DropdownMenuTrigger class={buttonVariants({ variant: "outline" })}>
          Open Menu
        </DropdownMenuTrigger>
        <DropdownMenuContent class="w-56">
          <DropdownMenuLabel>My Account</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              onSelect={() => toast("Opened Profile")}
              value="profile"
            >
              <UserIcon />
              Profile
              <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => toast("Opened Billing")}
              value="billing"
            >
              <CreditCardIcon />
              Billing
              <DropdownMenuShortcut>⌘B</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => toast("Opened Settings")}
              value="settings"
            >
              <SettingsIcon />
              Settings
              <DropdownMenuShortcut>⌘S</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuSub value="invite">
            <DropdownMenuSubTrigger>Invite users</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem
                onSelect={() => toast.info("Email invite copied")}
                value="invite-email"
              >
                <MailIcon />
                Email
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => toast.info("Invite link copied")}
                value="invite-link"
              >
                <CopyIcon />
                Copy link
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={showStatusBar}
            onCheckedChange={(v) => setShowStatusBar(v)}
            value="status-bar"
          >
            Status Bar
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={showPanel}
            onCheckedChange={(v) => setShowPanel(v)}
            value="panel"
          >
            Activity Panel
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Panel Position</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(v) => setPosition(v)}
            value={position}
          >
            <DropdownMenuRadioItem value="top">Top</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="bottom">Bottom</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="right">Right</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => toast.error("Signed out")}
            value="logout"
            variant="destructive"
          >
            <LogOutIcon />
            Log out
            <DropdownMenuShortcut>⇧⌘Q</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span class="text-muted-foreground text-xs">
        Status bar: {showStatusBar ? "on" : "off"} · Activity panel:{" "}
        {showPanel ? "on" : "off"} · Position: {position}
      </span>
    </div>
  );
}

function ContextMenuDemo(): FigNode {
  const [showBookmarks, setShowBookmarks] = useState(true);
  const [person, setPerson] = useState("ben");

  return (
    <ContextMenu>
      <ContextMenuTrigger class="flex h-36 w-full max-w-md items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground select-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] outline-none">
        Right click here (or press Shift+F10)
      </ContextMenuTrigger>
      <ContextMenuContent class="w-60">
        <ContextMenuItem onSelect={() => toast("Navigated back")} value="back">
          Back
          <ContextMenuShortcut>⌘[</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem disabled value="forward">
          Forward
          <ContextMenuShortcut>⌘]</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => toast("Reloaded")} value="reload">
          Reload
          <ContextMenuShortcut>⌘R</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSub value="more">
          <ContextMenuSubTrigger>More Tools</ContextMenuSubTrigger>
          <ContextMenuSubContent class="w-48">
            <ContextMenuItem
              onSelect={() => toast.success("Page saved")}
              value="save"
            >
              Save Page As...
              <ContextMenuShortcut>⇧⌘S</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => toast("Created shortcut")}
              value="shortcut"
            >
              Create Shortcut...
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem
          checked={showBookmarks}
          onCheckedChange={(v) => setShowBookmarks(v)}
          value="bookmarks"
        >
          Show Bookmarks Bar
          <ContextMenuShortcut>⌘⇧B</ContextMenuShortcut>
        </ContextMenuCheckboxItem>
        <ContextMenuSeparator />
        <ContextMenuLabel>People</ContextMenuLabel>
        <ContextMenuRadioGroup
          onValueChange={(v) => setPerson(v)}
          value={person}
        >
          <ContextMenuRadioItem value="ben">Ben Gubler</ContextMenuRadioItem>
          <ContextMenuRadioItem value="alex">Alex Rivera</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => toast.error("Item deleted")}
          value="delete"
          variant="destructive"
        >
          <Trash2Icon />
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function MenubarDemo(): FigNode {
  const [wordWrap, setWordWrap] = useState(true);
  const [theme, setTheme] = useState("system");

  return (
    <Menubar>
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => toast("New tab opened")} value="new-tab">
            New Tab <MenubarShortcut>⌘T</MenubarShortcut>
          </MenubarItem>
          <MenubarItem
            onSelect={() => toast("New window opened")}
            value="new-win"
          >
            New Window <MenubarShortcut>⌘N</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarSub value="share">
            <MenubarSubTrigger>Share</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarItem
                onSelect={() => toast("Shared via Email")}
                value="email"
              >
                Email link
              </MenubarItem>
              <MenubarItem onSelect={() => toast("Copied link")} value="copy">
                Copy link
              </MenubarItem>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem onSelect={() => toast("Printing...")} value="print">
            Print <MenubarShortcut>⌘P</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => toast("Undo")} value="undo">
            Undo <MenubarShortcut>⌘Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onSelect={() => toast("Redo")} value="redo">
            Redo <MenubarShortcut>⇧⌘Z</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>View</MenubarTrigger>
        <MenubarContent>
          <MenubarCheckboxItem
            checked={wordWrap}
            onCheckedChange={(v) => setWordWrap(v)}
            value="word-wrap"
          >
            Word Wrap
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarRadioGroup onValueChange={(v) => setTheme(v)} value={theme}>
            <MenubarRadioItem value="light">Light</MenubarRadioItem>
            <MenubarRadioItem value="dark">Dark</MenubarRadioItem>
            <MenubarRadioItem value="system">System</MenubarRadioItem>
          </MenubarRadioGroup>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  );
}

function CommandInlineDemo(): FigNode {
  return (
    <Command
      class="max-w-md rounded-lg border shadow-sm"
      items={COMMAND_ITEMS}
      onAction={(item) => toast.info(`Command executed: ${item.label}`)}
    >
      {/* Static rows: useCommand hides and skips the ones the query filters out. */}
      <CommandInput placeholder="Type a command or search..." />
      <CommandList>
        {["Suggestions", "Settings"].map((group) => (
          <CommandGroup heading={group} key={group}>
            {COMMAND_ITEMS.filter((item) => item.group === group).map(
              (item) => (
                <CommandItem item={item} key={item.value}>
                  {item.icon}
                  <span>{item.label}</span>
                  {item.shortcut ? (
                    <CommandShortcut>{item.shortcut}</CommandShortcut>
                  ) : null}
                </CommandItem>
              ),
            )}
          </CommandGroup>
        ))}
      </CommandList>
      <CommandEmpty>No matching commands.</CommandEmpty>
    </Command>
  );
}

export const OVERLAYS_DEMOS: readonly DemoEntry[] = [
  {
    category: "Overlays & Menus",
    description:
      "Modal dialog, non-dismissable AlertDialog, and multi-side Sheet drawers backed by native <dialog> via @bgub/fig-headless/dialog.",
    headless: true,
    id: "dialog-alert-sheet",
    render: () => (
      <div class="flex flex-wrap items-center gap-3">
        <Dialog>
          <DialogTrigger class={buttonVariants({ variant: "outline" })}>
            Edit Profile (Dialog)
          </DialogTrigger>
          <DialogContent class="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Edit profile</DialogTitle>
              <DialogDescription>
                Make changes to your profile here. Click save when you're done.
              </DialogDescription>
            </DialogHeader>
            <div class="grid gap-4 py-2">
              <div class="grid grid-cols-4 items-center gap-4">
                <Label class="justify-end" for="dlg-name">
                  Name
                </Label>
                <Input
                  class="col-span-3"
                  defaultValue="Ben Gubler"
                  id="dlg-name"
                />
              </div>
              <div class="grid grid-cols-4 items-center gap-4">
                <Label class="justify-end" for="dlg-user">
                  Username
                </Label>
                <Input class="col-span-3" defaultValue="@bgub" id="dlg-user" />
              </div>
            </div>
            <DialogFooter>
              <DialogClose class={buttonVariants({ variant: "outline" })}>
                Cancel
              </DialogClose>
              <DialogClose
                class={buttonVariants()}
                mix={on("click", () => toast.success("Profile saved"))}
              >
                Save changes
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger
            class={buttonVariants({ variant: "destructive" })}
          >
            Delete Account (AlertDialog)
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. Backdrop clicks and Escape are
                disabled until you choose Cancel or Continue.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onAction={() => toast.error("Account scheduled for deletion")}
                variant="destructive"
              >
                Continue
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {(["right", "left", "top", "bottom"] as const).map((side) => (
          <Sheet key={side}>
            <SheetTrigger
              class={buttonVariants({ size: "sm", variant: "secondary" })}
            >
              Sheet ({side})
            </SheetTrigger>
            <SheetContent side={side}>
              <SheetHeader>
                <SheetTitle>Sheet from {side}</SheetTitle>
                <SheetDescription>
                  Native top-layer slide-over drawer using
                  @bgub/fig-headless/dialog.
                </SheetDescription>
              </SheetHeader>
              <div class="grid gap-3 px-4">
                <Label for={`sheet-input-${side}`}>Quick note</Label>
                <Input
                  id={`sheet-input-${side}`}
                  placeholder="Write something..."
                />
              </div>
              <SheetFooter>
                <SheetClose class={buttonVariants()}>Done</SheetClose>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        ))}
      </div>
    ),
    title: "Dialog, Alert Dialog & Sheet",
  },
  {
    category: "Overlays & Menus",
    description:
      "Anchored Popover, Tooltip, and HoverCard backed by native popover + usePopupPosition.",
    headless: true,
    id: "popover-tooltip-hovercard",
    render: () => (
      <div class="flex flex-wrap items-center gap-4">
        <Popover>
          <PopoverTrigger class={buttonVariants({ variant: "outline" })}>
            Open Popover
          </PopoverTrigger>
          <PopoverContent>
            <PopoverHeader>
              <PopoverTitle>Dimensions</PopoverTitle>
              <PopoverDescription>
                Set the dimensions for the layer.
              </PopoverDescription>
            </PopoverHeader>
            <div class="mt-3 grid gap-2">
              <div class="grid grid-cols-3 items-center gap-4">
                <Label for="pop-width">Width</Label>
                <Input
                  class="col-span-2 h-8"
                  defaultValue="100%"
                  id="pop-width"
                />
              </div>
              <div class="grid grid-cols-3 items-center gap-4">
                <Label for="pop-height">Height</Label>
                <Input
                  class="col-span-2 h-8"
                  defaultValue="25px"
                  id="pop-height"
                />
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <Tooltip>
          <TooltipTrigger class={buttonVariants({ variant: "outline" })}>
            Hover or Focus (Tooltip)
          </TooltipTrigger>
          <TooltipContent>Add to library</TooltipContent>
        </Tooltip>

        <HoverCard>
          <HoverCardTrigger class={buttonVariants({ variant: "link" })}>
            @bgub/fig
          </HoverCardTrigger>
          <HoverCardContent class="w-80">
            <div class="flex justify-between gap-4">
              <Avatar>
                <AvatarFallback>FG</AvatarFallback>
              </Avatar>
              <div class="space-y-1">
                <h4 class="text-sm font-semibold">@bgub/fig</h4>
                <p class="text-sm text-muted-foreground">
                  A TypeScript re-implementation of React with native DOM names,
                  mixins, and AbortSignal lifecycles.
                </p>
                <div class="text-muted-foreground flex items-center gap-1.5 pt-1 text-xs">
                  <CalendarIcon class="size-3.5" />
                  <span>Built with Fig 2.0</span>
                </div>
              </div>
            </div>
          </HoverCardContent>
        </HoverCard>
      </div>
    ),
    title: "Popover, Tooltip & Hover Card",
  },
  {
    category: "Overlays & Menus",
    description:
      "DropdownMenu with checkboxes, radio groups, shortcuts, and nested submenus.",
    headless: true,
    id: "dropdown-menu",
    render: () => <DropdownMenuDemo />,
    title: "Dropdown Menu",
  },
  {
    category: "Overlays & Menus",
    description:
      "Right-click / Shift+F10 ContextMenu backed by @bgub/fig-headless/menu/context-menu.",
    headless: true,
    id: "context-menu",
    render: () => <ContextMenuDemo />,
    title: "Context Menu",
  },
  {
    category: "Overlays & Menus",
    description:
      "Roving-tabindex desktop Menubar composing useToolbar + useMenu + useMenuSubmenu.",
    headless: true,
    id: "menubar",
    render: () => <MenubarDemo />,
    title: "Menubar",
  },
  {
    category: "Overlays & Menus",
    description:
      "Inline searchable Command palette backed by @bgub/fig-headless/command (also press ⌘K anywhere for CommandDialog).",
    headless: true,
    id: "command",
    render: () => <CommandInlineDemo />,
    title: "Command",
  },
];
