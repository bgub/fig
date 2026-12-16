import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn } from "../lib/utils.ts";

export type IconProps = HostIntrinsicElements["svg"];

function icon(
  children: FigNode,
  { class: className, ...props }: IconProps,
): FigNode {
  return (
    <svg
      aria-hidden="true"
      // `fig-icon` sizes to 1rem from the base layer, so parent rules such as
      // Button's `[&_svg:not([class*='size-'])]:size-3` and caller `size-*`
      // classes both still win.
      class={cn("fig-icon shrink-0", className)}
      fill="none"
      height="24"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="2"
      viewBox="0 0 24 24"
      width="24"
      {...props}
    >
      {children}
    </svg>
  );
}

export function CheckIcon(props: IconProps): FigNode {
  return icon(<path d="M20 6 9 17l-5-5" />, props);
}

export function ChevronDownIcon(props: IconProps): FigNode {
  return icon(<path d="m6 9 6 6 6-6" />, props);
}

export function ChevronRightIcon(props: IconProps): FigNode {
  return icon(<path d="m9 18 6-6-6-6" />, props);
}

export function ChevronLeftIcon(props: IconProps): FigNode {
  return icon(<path d="m15 18-6-6 6-6" />, props);
}

export function ChevronUpIcon(props: IconProps): FigNode {
  return icon(<path d="m18 15-6-6-6 6" />, props);
}

export function ChevronsUpDownIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="m7 15 5 5 5-5" />
      <path d="m7 9 5-5 5 5" />
    </>,
    props,
  );
}

export function SearchIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>,
    props,
  );
}

export function XIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>,
    props,
  );
}

export function CircleIcon(props: IconProps): FigNode {
  return icon(<circle cx="12" cy="12" r="10" />, props);
}

export function DotFilledIcon(props: IconProps): FigNode {
  return icon(
    <circle cx="12" cy="12" fill="currentColor" r="5" stroke="none" />,
    props,
  );
}

export function MinusIcon(props: IconProps): FigNode {
  return icon(<path d="M5 12h14" />, props);
}

export function PlusIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </>,
    props,
  );
}

export function MoreHorizontalIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
      <circle cx="5" cy="12" r="1" />
    </>,
    props,
  );
}

export function SunIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </>,
    props,
  );
}

export function MoonIcon(props: IconProps): FigNode {
  return icon(<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />, props);
}

export function AlertCircleIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" x2="12" y1="8" y2="12" />
      <line x1="12" x2="12.01" y1="16" y2="16" />
    </>,
    props,
  );
}

export function AlertTriangleIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>,
    props,
  );
}

export function InfoIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </>,
    props,
  );
}

export function CheckCircle2Icon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </>,
    props,
  );
}

export function CalendarIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect height="18" rx="2" width="18" x="3" y="4" />
      <path d="M3 10h18" />
    </>,
    props,
  );
}

export function TerminalIcon(props: IconProps): FigNode {
  return icon(
    <>
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" x2="20" y1="19" y2="19" />
    </>,
    props,
  );
}

export function PanelLeftIcon(props: IconProps): FigNode {
  return icon(
    <>
      <rect height="18" rx="2" width="18" x="3" y="3" />
      <path d="M9 3v18" />
    </>,
    props,
  );
}

export function SlashIcon(props: IconProps): FigNode {
  return icon(<path d="M22 2 2 22" />, props);
}

export function Loader2Icon(props: IconProps): FigNode {
  return icon(<path d="M21 12a9 9 0 1 1-6.219-8.56" />, props);
}

export function GripVerticalIcon(props: IconProps): FigNode {
  return icon(
    <>
      <circle cx="9" cy="12" r="1" />
      <circle cx="9" cy="5" r="1" />
      <circle cx="9" cy="19" r="1" />
      <circle cx="15" cy="12" r="1" />
      <circle cx="15" cy="5" r="1" />
      <circle cx="15" cy="19" r="1" />
    </>,
    props,
  );
}

export function BoldIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />
    </>,
    props,
  );
}

export function ItalicIcon(props: IconProps): FigNode {
  return icon(
    <>
      <line x1="19" x2="10" y1="4" y2="4" />
      <line x1="14" x2="5" y1="20" y2="20" />
      <line x1="15" x2="9" y1="4" y2="20" />
    </>,
    props,
  );
}

export function UnderlineIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M6 4v6a6 6 0 0 0 12 0V4" />
      <line x1="4" x2="20" y1="20" y2="20" />
    </>,
    props,
  );
}

export function AlignLeftIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M15 12H3" />
      <path d="M17 18H3" />
      <path d="M21 6H3" />
    </>,
    props,
  );
}

export function AlignCenterIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M17 12H7" />
      <path d="M19 18H5" />
      <path d="M21 6H3" />
    </>,
    props,
  );
}

export function AlignRightIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M21 12H9" />
      <path d="M21 18H7" />
      <path d="M21 6H3" />
    </>,
    props,
  );
}

export function UserIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>,
    props,
  );
}

export function SettingsIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>,
    props,
  );
}

export function CreditCardIcon(props: IconProps): FigNode {
  return icon(
    <>
      <rect height="14" rx="2" width="20" x="2" y="5" />
      <line x1="2" x2="22" y1="10" y2="10" />
    </>,
    props,
  );
}

export function MailIcon(props: IconProps): FigNode {
  return icon(
    <>
      <rect height="16" rx="2" width="20" x="2" y="4" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </>,
    props,
  );
}

export function BellIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>,
    props,
  );
}

export function FolderIcon(props: IconProps): FigNode {
  return icon(
    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />,
    props,
  );
}

export function InboxIcon(props: IconProps): FigNode {
  return icon(
    <>
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>,
    props,
  );
}

export function SparklesIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
    </>,
    props,
  );
}

export function CopyIcon(props: IconProps): FigNode {
  return icon(
    <>
      <rect height="14" rx="2" ry="2" width="14" x="8" y="8" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </>,
    props,
  );
}

export function Trash2Icon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </>,
    props,
  );
}

export function LogOutIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" x2="9" y1="12" y2="12" />
    </>,
    props,
  );
}

export function ExternalLinkIcon(props: IconProps): FigNode {
  return icon(
    <>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </>,
    props,
  );
}

export function CommandIcon(props: IconProps): FigNode {
  return icon(
    <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />,
    props,
  );
}
