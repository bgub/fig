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

it("releases former form owners immediately on both reassignment and unmount", async () => {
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

  // Unmounting from formB also releases formB immediately.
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
