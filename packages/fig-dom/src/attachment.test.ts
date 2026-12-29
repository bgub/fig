// @vitest-environment happy-dom
import { createElement } from "@bgub/fig";
import { afterEach, expect, it, vi } from "vitest";
import { createRoot, flushSync, on } from "./index.ts";

afterEach(() => document.body.replaceChildren());

it("leaves the events of another root alone when a custom element adopts it", () => {
  const other = document.body.appendChild(document.createElement("div"));
  const outer = document.body.appendChild(document.createElement("div"));
  const click = vi.fn();
  flushSync(() =>
    createRoot(other).render(
      createElement("button", { mix: on("click", click) }),
    ),
  );
  customElements.define(
    "x-adopts-root",
    class extends HTMLElement {
      connectedCallback(): void {
        this.replaceChildren(other);
      }
    },
  );

  flushSync(() =>
    createRoot(outer).render(
      createElement(
        "x-adopts-root",
        null,
        createElement("p", { mix: on("click", () => undefined) }),
      ),
    ),
  );
  expect(outer.contains(other)).toBe(true);
  document.body.append(other);
  other.querySelector("button")!.click();

  expect(click).toHaveBeenCalledOnce();
});
