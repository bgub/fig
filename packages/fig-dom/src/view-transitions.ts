/**
 * Opt-in DOM View Transition integration for Fig.
 *
 * @module
 */
import { createViewTransitionCommitCoordinator } from "@bgub/fig-reconciler/view-transitions";
import type { Container } from "./events.ts";
import { getDomRenderer } from "./renderer.ts";
import { viewTransitionHostConfig } from "./view-transition.ts";

export {
  getViewTransitionPseudoElements,
  type ViewTransitionPseudoElement,
  type ViewTransitionPseudoElements,
} from "./view-transition-pseudos.ts";

let coordinator: ReturnType<
  typeof createViewTransitionCommitCoordinator<Container, Element>
> | null = null;

/** Enables view transitions. */
export function enableViewTransitions(): void {
  getDomRenderer().installCommitCoordinator(
    (coordinator ??= createViewTransitionCommitCoordinator(
      viewTransitionHostConfig,
    )),
  );
}
