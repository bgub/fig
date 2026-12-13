import {
  assertAccessibleName,
  assertSinglePart,
} from "../internal/diagnostics.ts";
import type { PartReference } from "../internal/part-reference.ts";
import { createPartCollection } from "../internal/registration.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

type DialogPart =
  | {
      readonly kind: "dialog";
      readonly node: HTMLDialogElement;
      readonly title: PartReference;
      readonly description: PartReference;
    }
  | { readonly kind: "title" | "description" };

export type DialogRegistry = ReturnType<typeof createDialogRegistry>;

/**
 * Tracks the hosts of one dialog and drives the native element.
 *
 * `<dialog>` owns the hard parts — the top layer, focus containment, focus
 * restoration, inert background, and Escape — so the widget only decides when
 * it should be open and keeps its labelling in step with the committed DOM.
 */
export function createDialogRegistry(registrationChanged: () => void) {
  const parts = createPartCollection<DialogPart>(registrationChanged);

  let backdropPress: boolean | undefined;

  function bindDialog(
    node: HTMLElement,
    signal: AbortSignal,
    automatic: {
      readonly title: PartReference;
      readonly description: PartReference;
    },
  ): void {
    if (!(node instanceof HTMLDialogElement)) return;
    parts.bind(node, signal, { kind: "dialog", node, ...automatic });
  }

  /** Reconciles labelling and modality against the committed DOM. */
  function sync(open: boolean): void {
    const entry = part("dialog");
    if (entry === undefined || entry.value.kind !== "dialog") return;
    const current = entry.value.node;
    if (!open) backdropPress = undefined;
    entry.value.title.sync(current, part("title")?.node.id);
    entry.value.description.sync(current, part("description")?.node.id);
    // Closed shells may defer their title and content until opened.
    if (open && __DEV__) assertAccessibleName(current, "dialog");
    if (open && !current.open) current.showModal();
    else if (!open && current.open) current.close();
  }

  return {
    bindDescription: (partNode: HTMLElement, signal: AbortSignal) =>
      parts.bind(partNode, signal, { kind: "description" }),
    bindDialog,
    noteBackdropPress: (outside: boolean | undefined) => {
      backdropPress = outside;
    },
    takeBackdropPress: () => {
      const outside = backdropPress;
      backdropPress = undefined;
      return outside;
    },
    bindTitle: (partNode: HTMLElement, signal: AbortSignal) =>
      parts.bind(partNode, signal, { kind: "title" }),
    sync,
  };

  function part(kind: DialogPart["kind"]) {
    const matches = parts.items().filter((entry) => entry.value.kind === kind);
    if (__DEV__) assertSinglePart(matches, `dialog ${kind}`);
    return matches.at(-1);
  }
}
