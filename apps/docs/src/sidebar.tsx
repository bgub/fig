import { type FigNode, useReactive } from "@bgub/fig";
import { useRouterState } from "@bgub/fig-tanstack-router";
import { on } from "@bgub/fig-dom";

export function showModal(id: "menu" | "search") {
  const dialog = document.getElementById(id);
  if (!(dialog instanceof HTMLDialogElement)) return;
  dialog.showModal();
  dialog.querySelector("input")?.focus();
}
export function Modal({
  id,
  label,
  children,
}: {
  id: "menu" | "search";
  label: string;
  children: FigNode;
}) {
  return (
    <dialog
      class={
        "docs-modal fixed top-[10dvh] mx-auto my-0 max-h-[80dvh] rounded-2xl border border-line bg-paper text-inherit shadow-[0_20px_70px_#20132630] backdrop:bg-[#20132666] " +
        (id === "search"
          ? "w-[min(580px,94vw)] flex-col overflow-hidden p-0 open:flex"
          : "w-[min(520px,94vw)] p-5.5")
      }
      closedby="any"
      id={id}
      aria-label={label}
      mix={on("click", (e) => {
        if (
          e.currentTarget instanceof HTMLDialogElement &&
          e.target instanceof Element &&
          e.target.closest("a, button")
        )
          e.currentTarget.close();
      })}
    >
      {id === "menu" && (
        <button
          class="float-right w-9 rounded-lg text-[26px]/9 hover:bg-tint"
          aria-label="Close"
        >
          ×
        </button>
      )}
      {children}
    </dialog>
  );
}

// Isolate sticky panels and animated cards below the header menus.
export const sidebarPage =
  "sidebar-page isolate mx-auto grid max-w-[1360px] grid-cols-[216px_minmax(0,1fr)] gap-column px-gutter max-desktop:block max-desktop:max-w-[740px]";

// Each route owns its navigation. Both forms share the same links, but
// maintain independent input focus, filter state and scroll positions.
export function Sidebar({
  label,
  revealActive,
  children,
}: {
  label: string;
  revealActive?: boolean;
  children: FigNode;
}) {
  // Scroll only when Link has updated aria-current, including search-only changes.
  const active = useRouterState({
    select: (state) =>
      revealActive ? state.resolvedLocation?.href : undefined,
  });
  useReactive(() => {
    if (active)
      document
        .querySelector(".docs-sidebar [aria-current]")
        ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <>
      <aside class="docs-sidebar sticky top-(--header-height) h-[calc(100dvh-var(--header-height))] overflow-y-auto border-r border-line py-10.5 pr-4.5 max-desktop:hidden">
        {children}
      </aside>
      <Modal id="menu" label={label}>
        {children}
      </Modal>
    </>
  );
}
