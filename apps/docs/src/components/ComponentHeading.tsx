import type { FigNode } from "@bgub/fig";

export function ComponentHeading({
  title,
  action,
  children,
}: {
  title: string;
  action?: FigNode;
  children: FigNode;
}) {
  return (
    <>
      <div class="flex flex-wrap items-center justify-between gap-[9px]">
        <h1>{title}</h1>
        {action}
      </div>
      <p class="mt-3 mb-7 max-w-[680px] text-[17px]/[1.55] text-subtle max-tablet:mb-5 max-tablet:text-[16px]">
        {children}
      </p>
    </>
  );
}
