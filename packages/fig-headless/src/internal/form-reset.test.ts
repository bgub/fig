// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { createFormReset, waitFormResets } from "./form-reset.ts";
import { createSelectionForm } from "./selection.ts";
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

it("tracks connected extraOwners on active form resets and deduplicates active owners", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  const formC = document.createElement("form");
  const inputA = document.createElement("input");
  formA.append(inputA);
  document.body.append(formA, formB, formC);
  const extras = new Set<HTMLFormElement>([formA, formB]);
  const reset = vi.fn();
  const registry = createFormReset(reset, undefined, () => extras);
  const lifetimeA = new AbortController();
  registry.bind(inputA, lifetimeA.signal);

  formA.reset();
  const pendingA = waitFormResets(formA);
  const pendingB = waitFormResets(formB);
  expect(pendingA).not.toBeNull();
  expect(pendingB).not.toBeNull();
  expect(waitFormResets(formC)).toBeNull();
  await Promise.all([pendingA, pendingB]);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(reset).toHaveBeenLastCalledWith(formA);
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();

  // Disconnected extra owners are ignored.
  formB.remove();
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(reset).toHaveBeenCalledTimes(2);
  expect(waitFormResets(formA)).toBeNull();

  lifetimeA.abort();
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

it("createSelectionForm retains Form B after removing a default hidden input even when another hidden input moves from B to A", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "sel-r1-a";
  formB.id = "sel-r1-b";
  const visible = document.createElement("button");
  const hiddenRed = document.createElement("input");
  const hiddenBlue = document.createElement("input");
  visible.setAttribute("form", "sel-r1-a");
  hiddenRed.setAttribute("form", "sel-r1-b");
  hiddenBlue.setAttribute("form", "sel-r1-b");
  document.body.append(formA, formB, visible, hiddenRed, hiddenBlue);

  const onReset = vi.fn();
  const selectionForm = createSelectionForm(["red", "blue"], onReset, () => [
    "red",
    "blue",
  ]);
  const lifeVisible = new AbortController();
  const lifeRed = new AbortController();
  const lifeBlue = new AbortController();
  selectionForm.bind(visible, lifeVisible.signal);
  selectionForm.bind(hiddenRed, lifeRed.signal, true, "red");
  selectionForm.bind(hiddenBlue, lifeBlue.signal, true, "blue");
  selectionForm.commit(["red", "blue"]);

  // Remove "red" -> hiddenRed unmounts on B and selection changes away from default.
  lifeRed.abort();
  hiddenRed.remove();
  selectionForm.commit(["blue"]);

  // Reassign "blue" from B to A (in-place) with no selection change -> B stays retained.
  hiddenBlue.setAttribute("form", "sel-r1-a");
  selectionForm.bind(hiddenBlue, lifeBlue.signal, true, "blue");
  selectionForm.commit(["blue"]);

  formA.reset();
  const pendingA = waitFormResets(formA);
  const pendingB = waitFormResets(formB);
  expect(pendingA).not.toBeNull();
  expect(pendingB).not.toBeNull();
  await Promise.all([pendingA, pendingB]);
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(waitFormResets(formA)).toBeNull();
  expect(waitFormResets(formB)).toBeNull();

  // Returning to default clears pending retention so a subsequent reset does not hold Form B.
  selectionForm.commit(["red", "blue"]);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset).toHaveBeenCalledTimes(2);

  lifeVisible.abort();
  lifeBlue.abort();
});

it("createSelectionForm does not retain Form B on keyed hidden-input moves without selection change or after returning to default", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "sel-r2-a";
  formB.id = "sel-r2-b";
  const visible = document.createElement("button");
  visible.setAttribute("form", "sel-r2-a");
  document.body.append(formA, formB, visible);

  const onReset = vi.fn();
  const selectionForm = createSelectionForm<string>([], onReset, () => []);
  const lifeVisible = new AbortController();
  selectionForm.bind(visible, lifeVisible.signal);
  selectionForm.commit([]);

  // 1. Select "red" on Form B (non-default), including a dev strict-mode double-bind on mount,
  // then move via key change B -> A.
  const hiddenB = document.createElement("input");
  hiddenB.setAttribute("form", "sel-r2-b");
  document.body.append(hiddenB);
  const lifeHiddenBStrict = new AbortController();
  const lifeHiddenB = new AbortController();
  selectionForm.bind(hiddenB, lifeHiddenBStrict.signal, true, "red");
  lifeHiddenBStrict.abort();
  selectionForm.bind(hiddenB, lifeHiddenB.signal, true, "red");
  selectionForm.commit(["red"]);

  // Keyed move: unmount old hidden input on B, mount new hidden input on A, selection unchanged.
  lifeHiddenB.abort();
  hiddenB.remove();
  const hiddenA = document.createElement("input");
  hiddenA.setAttribute("form", "sel-r2-a");
  document.body.append(hiddenA);
  const lifeHiddenA = new AbortController();
  selectionForm.bind(hiddenA, lifeHiddenA.signal, true, "red");
  selectionForm.commit(["red"]);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset).toHaveBeenCalledTimes(1);

  // 2. Removing the non-default hidden input returns to default ([]) and never retains its form.
  lifeHiddenA.abort();
  hiddenA.remove();
  selectionForm.commit([]);

  // Re-bind hidden input on B, then remove it back to default ([]).
  const hiddenB2 = document.createElement("input");
  hiddenB2.setAttribute("form", "sel-r2-b");
  document.body.append(hiddenB2);
  const lifeHiddenB2 = new AbortController();
  selectionForm.bind(hiddenB2, lifeHiddenB2.signal, true, "red");
  selectionForm.commit(["red"]);
  lifeHiddenB2.abort();
  hiddenB2.remove();
  selectionForm.commit([]);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset).toHaveBeenCalledTimes(2);

  lifeVisible.abort();
});

it("createSelectionForm tracks per-default-item owners across non-default removals, index reuse, and controlled mode", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "sel-r13-a";
  formB.id = "sel-r13-b";
  const visible = document.createElement("button");
  visible.setAttribute("form", "sel-r13-a");
  document.body.append(formA, formB, visible);

  // 1. defaultValue: [] — removing non-default "red" on B while "blue" stays on A never retains B.
  const onReset1 = vi.fn();
  const nonDefault = createSelectionForm<string>([], onReset1, () => []);
  const lifeVis1 = new AbortController();
  nonDefault.bind(visible, lifeVis1.signal);
  nonDefault.commit([]);
  const nonDefRed = document.createElement("input");
  const nonDefBlue = document.createElement("input");
  nonDefRed.setAttribute("form", "sel-r13-b");
  nonDefBlue.setAttribute("form", "sel-r13-a");
  document.body.append(nonDefRed, nonDefBlue);
  const lifeNonDefRed = new AbortController();
  const lifeNonDefBlue = new AbortController();
  nonDefault.bind(nonDefRed, lifeNonDefRed.signal, true, "red");
  nonDefault.bind(nonDefBlue, lifeNonDefBlue.signal, true, "blue");
  nonDefault.commit(["red", "blue"]);
  lifeNonDefRed.abort();
  nonDefRed.remove();
  nonDefault.commit(["blue"]);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset1).toHaveBeenCalledTimes(1);
  lifeVis1.abort();
  lifeNonDefBlue.abort();
  nonDefBlue.remove();

  // 2. defaultValue: ["red", "blue"] with in-place DOM reuse (key={index}): removing "red" on B
  // reuses its <input> for "blue" on A, yet Form B stays retained until "red" is restored.
  let controlled = false;
  const onReset2 = vi.fn();
  const reused = createSelectionForm(["red", "blue"], onReset2, () =>
    controlled ? undefined : ["red", "blue"],
  );
  const lifeVis2 = new AbortController();
  const slot0 = document.createElement("input");
  const slot1 = document.createElement("input");
  slot0.setAttribute("form", "sel-r13-b");
  slot1.setAttribute("form", "sel-r13-a");
  document.body.append(slot0, slot1);
  const lifeSlot0 = new AbortController();
  const lifeSlot1 = new AbortController();
  reused.bind(visible, lifeVis2.signal);
  reused.bind(slot0, lifeSlot0.signal, true, "red");
  reused.bind(slot1, lifeSlot1.signal, true, "blue");
  reused.commit(["red", "blue"]);

  // Remove "red": slot1 unmounts, slot0 is reused in-place for "blue" on A.
  lifeSlot1.abort();
  slot1.remove();
  slot0.setAttribute("form", "sel-r13-a");
  reused.bind(slot0, lifeSlot0.signal, true, "blue");
  reused.commit(["blue"]);

  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).not.toBeNull();
  await Promise.all([waitFormResets(formA), waitFormResets(formB)]);
  expect(onReset2).toHaveBeenCalledTimes(1);

  // 3. Controlled mode (getDefaults() returns undefined) never retains Form B.
  controlled = true;
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset2).toHaveBeenCalledTimes(2);

  lifeVis2.abort();
  lifeSlot0.abort();
  slot0.remove();
});

it("createSelectionForm tracks single-selection default owners across unmount, non-default switch, and empty move/detach", async () => {
  const formA = document.createElement("form");
  const formB = document.createElement("form");
  formA.id = "sel-r15-a";
  formB.id = "sel-r15-b";
  const visible = document.createElement("input");
  visible.setAttribute("form", "sel-r15-a");
  document.body.append(formA, formB, visible);

  const onReset = vi.fn();
  const selectionForm = createSelectionForm(["red"], onReset, () => ["red"]);
  const lifeVis = new AbortController();
  const hiddenB = document.createElement("input");
  hiddenB.setAttribute("form", "sel-r15-b");
  document.body.append(hiddenB);
  const lifeHiddenB = new AbortController();
  selectionForm.bind(visible, lifeVis.signal);
  selectionForm.bind(hiddenB, lifeHiddenB.signal, true, "red");
  selectionForm.commit(["red"]);

  // 1. Conditional unmount on clear retains Form B.
  lifeHiddenB.abort();
  hiddenB.remove();
  selectionForm.commit([]);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).not.toBeNull();
  await Promise.all([waitFormResets(formA), waitFormResets(formB)]);
  expect(onReset).toHaveBeenCalledTimes(1);

  // 2. Selecting non-default "blue" on Form A preserves Form B as the owner of default "red".
  const hiddenA = document.createElement("input");
  hiddenA.setAttribute("form", "sel-r15-a");
  document.body.append(hiddenA);
  const lifeHiddenA = new AbortController();
  selectionForm.bind(hiddenA, lifeHiddenA.signal, true, "blue");
  selectionForm.commit(["blue"]);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).not.toBeNull();
  await Promise.all([waitFormResets(formA), waitFormResets(formB)]);
  expect(onReset).toHaveBeenCalledTimes(2);

  // 3. Always-mounted empty single hidden input moving B -> A releases Form B immediately.
  selectionForm.bind(hiddenA, lifeHiddenA.signal, false, null as never);
  selectionForm.commit([]);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset).toHaveBeenCalledTimes(3);

  // 4. Re-bind on Form B while default, clear, then detach from all forms -> releases Form B.
  hiddenA.setAttribute("form", "sel-r15-b");
  selectionForm.bind(hiddenA, lifeHiddenA.signal, true, "red");
  selectionForm.commit(["red"]);
  hiddenA.removeAttribute("form");
  selectionForm.bind(hiddenA, lifeHiddenA.signal, false, null as never);
  selectionForm.commit([]);
  formA.reset();
  expect(waitFormResets(formA)).not.toBeNull();
  expect(waitFormResets(formB)).toBeNull();
  await waitFormResets(formA);
  expect(onReset).toHaveBeenCalledTimes(4);

  lifeVis.abort();
  lifeHiddenA.abort();
  hiddenA.remove();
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
