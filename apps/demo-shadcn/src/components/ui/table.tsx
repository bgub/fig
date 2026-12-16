import type { FigNode } from "@bgub/fig";
import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { cn } from "../../lib/utils.ts";

export function Table({
  class: className,
  ...props
}: HostIntrinsicElements["table"]): FigNode {
  return (
    <div class="relative w-full overflow-x-auto" data-slot="table-container">
      <table
        class={cn("w-full caption-bottom text-sm", className)}
        data-slot="table"
        {...props}
      />
    </div>
  );
}

export function TableHeader({
  class: className,
  ...props
}: HostIntrinsicElements["thead"]): FigNode {
  return (
    <thead
      class={cn("[&_tr]:border-b", className)}
      data-slot="table-header"
      {...props}
    />
  );
}

export function TableBody({
  class: className,
  ...props
}: HostIntrinsicElements["tbody"]): FigNode {
  return (
    <tbody
      class={cn("[&_tr:last-child]:border-0", className)}
      data-slot="table-body"
      {...props}
    />
  );
}

export function TableFooter({
  class: className,
  ...props
}: HostIntrinsicElements["tfoot"]): FigNode {
  return (
    <tfoot
      class={cn(
        "bg-muted/50 border-t font-medium [&>tr]:last:border-b-0",
        className,
      )}
      data-slot="table-footer"
      {...props}
    />
  );
}

export function TableRow({
  class: className,
  ...props
}: HostIntrinsicElements["tr"]): FigNode {
  return (
    <tr
      class={cn(
        "hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors",
        className,
      )}
      data-slot="table-row"
      {...props}
    />
  );
}

export function TableHead({
  class: className,
  ...props
}: HostIntrinsicElements["th"]): FigNode {
  return (
    <th
      class={cn(
        "text-foreground h-10 px-2 text-left align-middle font-medium whitespace-nowrap [&:has([data-slot=checkbox],input[type=checkbox])]:pr-0",
        className,
      )}
      data-slot="table-head"
      {...props}
    />
  );
}

export function TableCell({
  class: className,
  ...props
}: HostIntrinsicElements["td"]): FigNode {
  return (
    <td
      class={cn(
        "p-2 align-middle whitespace-nowrap [&:has([data-slot=checkbox],input[type=checkbox])]:pr-0",
        className,
      )}
      data-slot="table-cell"
      {...props}
    />
  );
}

export function TableCaption({
  class: className,
  ...props
}: HostIntrinsicElements["caption"]): FigNode {
  return (
    <caption
      class={cn("text-muted-foreground mt-4 text-sm", className)}
      data-slot="table-caption"
      {...props}
    />
  );
}
