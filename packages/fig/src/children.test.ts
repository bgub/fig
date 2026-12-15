import { createElement, isValidElement } from "./element.ts";
import { type ChildSlot, collectChildren } from "./children.ts";
import { describe, expect, it } from "vitest";

describe("child normalization", () => {
  it("reuses arrays that are already normalized", () => {
    const child = createElement("span", null, "child");
    const promise = Promise.resolve("later");
    const children = ["before", child, promise, "after"];

    expect(collectChildren(children)).toBe(children);
  });

  it("does not probe absent brands on proxy thenables", () => {
    const thenable = new Proxy(Promise.resolve("later"), {
      get(target, key) {
        if (key === "then") return target.then.bind(target);
        throw new Error(`Unexpected read of ${String(key)}`);
      },
    });

    expect(isValidElement(thenable)).toBe(false);
    expect(collectChildren(thenable)[0]).toBe(thenable);
    expect(collectChildren([thenable])[0]).toBe(thenable);
  });

  it("observes thenables once when a later child needs normalization", () => {
    const promise = Promise.resolve("later");
    let reads = 0;
    const thenable = {
      // oxlint-disable-next-line unicorn/no-thenable -- verifies access is not repeated during normalization
      get then() {
        reads += 1;
        return promise.then.bind(promise);
      },
    };

    const children = collectChildren([thenable, 0]);

    expect(reads).toBe(1);
    expect(children[0]).toBe(thenable);
    expect(children[1]).toBe("0");
  });

  it("drops empty strings without creating child slots", () => {
    const child = createElement("span", null, "child");

    expect(collectChildren(["", "before", "", 0, "", child, ""])).toEqual([
      "before0",
      child,
    ]);
  });

  it("preserves promise children as slots between text children", () => {
    const promise = Promise.resolve("middle");

    expect(collectChildren(["before", promise, "after"])).toEqual([
      "before",
      promise,
      "after",
    ]);
  });

  it("gives Fig element brands precedence over incidental then methods", () => {
    const element = createElement("span", null, "child");
    // oxlint-disable-next-line unicorn/no-thenable -- verifies brand precedence over structural thenables
    Reflect.defineProperty(element, "then", {
      value: () => undefined,
    });

    expect(collectChildren(element)).toEqual([element]);
  });

  it("reports each child's slot before empty children were removed", () => {
    const a = createElement("a");
    const b = createElement("b");
    const c = createElement("c");
    const slots: ChildSlot[] = [];

    expect(
      collectChildren([null, a, false, "x", 1, [b, undefined, c], ""], slots),
    ).toEqual([a, "x1", b, c]);
    expect(slots).toEqual([1, 3, "5.0", "5.2"]);
  });

  it("leaves slots empty when children were already normalized", () => {
    const slots: ChildSlot[] = [];
    const children = [createElement("a"), "text"];

    expect(collectChildren(children, slots)).toBe(children);
    expect(slots).toEqual([]);
  });
});
