// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { createFormReset, waitFormResets } from "./form-reset.ts";
afterEach(() => document.body.replaceChildren());

it("delivers a reset across synchronous binding replacement", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const first = new AbortController();
  const second = new AbortController();
  registry.bind(input, first.signal);
  form.reset();
  first.abort();
  registry.bind(input, second.signal);
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  second.abort();
});

it("does not deliver a queued reset after the last input unmounts", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const binding = new AbortController();
  registry.bind(input, binding.signal);
  form.reset();
  binding.abort();
  input.remove();
  await Promise.resolve();
  expect(reset).not.toHaveBeenCalled();
});

it("follows a new form owner without replacing the host lifetime", async () => {
  const first = document.createElement("form"),
    second = document.createElement("form");
  first.id = "first";
  second.id = "second";
  const input = document.createElement("input");
  document.body.append(first, second, input);
  input.setAttribute("form", "first");
  const reset = vi.fn(),
    registry = createFormReset(reset),
    lifetime = new AbortController();
  registry.bind(input, lifetime.signal);
  input.setAttribute("form", "second");
  registry.bind(input, lifetime.signal);
  first.reset();
  await Promise.resolve();
  expect(reset).not.toHaveBeenCalled();
  second.reset();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  lifetime.abort();
});

it("does not multiply reset callbacks when committed input configuration changes", async () => {
  const form = document.createElement("form"),
    input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn(),
    registry = createFormReset(reset),
    lifetime = new AbortController();
  for (let update = 0; update < 10; update++)
    registry.bind(input, lifetime.signal);
  form.reset();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  lifetime.abort();
});

it("observes cancellation by later native reset listeners", async () => {
  const form = document.createElement("form"),
    input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn(),
    registry = createFormReset(reset),
    lifetime = new AbortController();
  registry.bind(input, lifetime.signal);
  form.addEventListener("reset", (event) => event.preventDefault());
  form.reset();
  await Promise.resolve();
  expect(reset).not.toHaveBeenCalled();
  lifetime.abort();
});

it("falls back to closest form for non-form-associated elements", async () => {
  const form = document.createElement("form");
  const trigger = document.createElement("div");
  form.append(trigger);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(trigger, lifetime.signal);
  form.reset();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  lifetime.abort();
});

it("still delivers reset when a native listener calls stopPropagation", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(input, lifetime.signal);
  form.addEventListener("reset", (event) => event.stopPropagation());
  form.reset();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  lifetime.abort();
});

it("ignores reset events dispatched on descendants", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(input, lifetime.signal);
  input.dispatchEvent(new Event("reset", { bubbles: true, cancelable: true }));
  await Promise.resolve();
  expect(reset).not.toHaveBeenCalled();
  lifetime.abort();
});

it("tracks pending resets via waitFormResets and resolves cleanly on settle or unmount", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  expect(waitFormResets(form)).toBeNull();
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(input, lifetime.signal);
  form.reset();
  const pending = waitFormResets(form);
  expect(pending).not.toBeNull();
  await pending;
  expect(reset).toHaveBeenCalledOnce();
  expect(waitFormResets(form)).toBeNull();

  // Unmounting while a reset is pending resolves without calling onReset.
  form.reset();
  const pendingUnmount = waitFormResets(form);
  expect(pendingUnmount).not.toBeNull();
  lifetime.abort();
  await pendingUnmount;
  expect(reset).toHaveBeenCalledOnce();
  expect(waitFormResets(form)).toBeNull();
});

it("flushes settled resets synchronously while honoring preventDefault and mid-dispatch phase", async () => {
  const form = document.createElement("form");
  const input = document.createElement("input");
  form.append(input);
  document.body.append(form);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(input, lifetime.signal);

  // Mid-dispatch flush is a no-op; post-dispatch flush settles synchronously once.
  form.addEventListener(
    "reset",
    () => {
      expect(registry.flush()).toBe(false);
      expect(reset).not.toHaveBeenCalled();
    },
    { once: true },
  );
  form.reset();
  expect(reset).not.toHaveBeenCalled();
  expect(registry.flush()).toBe(true);
  expect(registry.flush()).toBe(false);
  expect(reset).toHaveBeenCalledOnce();
  expect(waitFormResets(form)).toBeNull();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();

  // Prevented reset is discarded by flush without calling onReset.
  form.addEventListener("reset", (event) => event.preventDefault(), {
    once: true,
  });
  form.reset();
  expect(registry.flush()).toBe(false);
  expect(reset).toHaveBeenCalledOnce();
  expect(waitFormResets(form)).toBeNull();
  await Promise.resolve();
  expect(reset).toHaveBeenCalledOnce();
  lifetime.abort();
});

it("retains disconnected hidden-input owners only per retained node, while reassignment and non-retained unmounts release immediately", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "retain-a";
  formB.id = "retain-b";
  const inputA = document.createElement("input");
  const inputB = document.createElement("input");
  formA.append(inputA);
  formB.append(inputB);
  document.body.append(formA, formB);
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetimeA = new AbortController();
  const lifetimeB = new AbortController();
  registry.bind(inputA, lifetimeA.signal);
  registry.bind(inputB, lifetimeB.signal, true);

  formA.reset();
  const pendingA = waitFormResets(formA);
  const pendingB = waitFormResets(formB);
  expect(pendingA).not.toBeNull();
  expect(pendingB).not.toBeNull();
  await Promise.all([pendingA, pendingB]);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(reset).toHaveBeenLastCalledWith(formA);
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();

  // When retain=true on the bound node, unmounting Form B's hidden input keeps connected Form B awaiting Form A's reset.
  lifetimeB.abort();
  inputB.remove();
  formA.reset();
  const pendingA2 = waitFormResets(formA);
  const pendingB2 = waitFormResets(formB);
  expect(pendingA2).not.toBeNull();
  expect(pendingB2).not.toBeNull();
  await Promise.all([pendingA2, pendingB2]);
  expect(reset).toHaveBeenCalledTimes(2);
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();

  // Once Form B disconnects, it is pruned and no longer tracked on Form A's reset.
  formB.remove();
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(3);
  expect(waitFormResets(formA)).toBeNull();

  // Re-attach Form B and re-bind to confirm Form B's own reset works,
  // then reassigning the retained node from Form B to Form A releases Form B immediately.
  document.body.append(formB);
  const reassigned = document.createElement("input");
  document.body.append(reassigned);
  reassigned.setAttribute("form", "retain-b");
  const lifetimeB2 = new AbortController();
  registry.bind(reassigned, lifetimeB2.signal, true);
  formB.reset();
  const pendingFromB = waitFormResets(formB);
  expect(pendingFromB).not.toBeNull();
  await pendingFromB;
  expect(reset).toHaveBeenCalledTimes(4);
  expect(reset).toHaveBeenLastCalledWith(formB);
  expect(waitFormResets(formB)).toBeNull();

  reassigned.setAttribute("form", "retain-a");
  registry.bind(reassigned, lifetimeB2.signal, true);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(5);
  expect(waitFormResets(formA)).toBeNull();
  lifetimeA.abort();
  lifetimeB2.abort();
});

it("preserves retained hidden-input ownership across visible-control reassignment while unmounting a visible control never retains its form", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "split-retain-a";
  formB.id = "split-retain-b";
  document.body.append(formA, formB);
  const reset = vi.fn();
  const registry = createFormReset(reset);

  // 1. Keyed visible control (retain=false) unmounting on Form B and mounting on Form A does NOT retain Form B.
  const visibleB = document.createElement("button");
  visibleB.setAttribute("form", "split-retain-b");
  document.body.append(visibleB);
  const lifeVisibleB = new AbortController();
  registry.bind(visibleB, lifeVisibleB.signal);

  lifeVisibleB.abort();
  visibleB.remove();
  const visibleA = document.createElement("button");
  visibleA.setAttribute("form", "split-retain-a");
  document.body.append(visibleA);
  const lifeVisibleA = new AbortController();
  registry.bind(visibleA, lifeVisibleA.signal);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(1);
  lifeVisibleA.abort();
  visibleA.remove();

  // 2. Visible control + retained hidden input both on Form B:
  // hidden input unmounts while visible control is still on B, then ONLY visible control moves B -> A.
  // Form B MUST remain retained for Form A's reset!
  const visible = document.createElement("input");
  const hidden = document.createElement("input");
  hidden.type = "hidden";
  visible.setAttribute("form", "split-retain-b");
  hidden.setAttribute("form", "split-retain-b");
  document.body.append(visible, hidden);
  const lifeVisible = new AbortController();
  const lifeHidden = new AbortController();
  registry.bind(visible, lifeVisible.signal);
  registry.bind(hidden, lifeHidden.signal, true);

  // Unmount hidden input first while visible control is still bound to Form B.
  lifeHidden.abort();
  hidden.remove();

  // Reassign ONLY visible control from Form B to Form A.
  visible.setAttribute("form", "split-retain-a");
  registry.bind(visible, lifeVisible.signal);

  // Form A reset must still delay Form B so remounted hidden input is observed by Form B.
  formA.reset();
  const pendingA = waitFormResets(formA);
  const pendingB = waitFormResets(formB);
  expect(pendingA).not.toBeNull();
  expect(pendingB).not.toBeNull();
  await Promise.all([pendingA, pendingB]);
  expect(reset).toHaveBeenCalledTimes(2);
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  lifeVisible.abort();
});

it("releases former form owners immediately by default on both reassignment and unmount", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "default-a";
  formB.id = "default-b";
  const input = document.createElement("input");
  document.body.append(formA, formB, input);
  input.setAttribute("form", "default-b");
  const reset = vi.fn();
  const registry = createFormReset(reset);
  const lifetime = new AbortController();
  registry.bind(input, lifetime.signal);

  // Reassigning from formB to formA releases formB immediately.
  input.setAttribute("form", "default-a");
  registry.bind(input, lifetime.signal);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(reset).toHaveBeenLastCalledWith(formA);

  // Unmounting from formB when retain=false also releases formB immediately.
  const inputB = document.createElement("input");
  formB.append(inputB);
  const lifeB = new AbortController();
  registry.bind(inputB, lifeB.signal);
  lifeB.abort();
  inputB.remove();
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(2);
  lifetime.abort();
});

it("scopes pending resets to related forms so unrelated form resets do not delay independent forms", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  const inputA = document.createElement("input");
  const inputB = document.createElement("input");
  formA.append(inputA);
  formB.append(inputB);
  document.body.append(formA, formB);
  const resetA = vi.fn();
  const resetB = vi.fn();
  const registryA = createFormReset(resetA);
  const registryB = createFormReset(resetB);
  const lifeA = new AbortController();
  const lifeB = new AbortController();
  registryA.bind(inputA, lifeA.signal);
  registryB.bind(inputB, lifeB.signal);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(resetA).toHaveBeenCalledOnce();
  expect(resetB).not.toHaveBeenCalled();
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();

  lifeA.abort();
  lifeB.abort();
});
