// These tests intentionally avoid a static @bgub/fig import: roots should
// be able to render and buffer initial data before the package loads, then
// install the real store lazily from the first actual data resource.
import { createElement } from "@bgub/fig";
import type { DataResource, FigDataStore } from "@bgub/fig/internal";
import { describe, expect, it } from "vitest";
import { createRenderer, type HostConfig } from "./index.ts";

class TestText {
  parentNode: TestElement | null = null;

  constructor(public nodeValue: string) {}

  get textContent(): string {
    return this.nodeValue;
  }
}

class TestElement {
  childNodes: Array<TestElement | TestText> = [];
  parentNode: TestElement | null = null;

  constructor(public type: string) {}

  insertBefore(
    node: TestElement | TestText,
    child: TestElement | TestText | null,
  ): void {
    node.parentNode?.removeChild(node);
    const index = child === null ? -1 : this.childNodes.indexOf(child);
    if (index === -1) this.childNodes.push(node);
    else this.childNodes.splice(index, 0, node);
    node.parentNode = this;
  }

  removeChild(node: TestElement | TestText): void {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) this.childNodes.splice(index, 1);
    node.parentNode = null;
  }

  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
}

const host: HostConfig<TestElement, TestElement, TestText> = {
  createInstance: (type) => new TestElement(type),
  createTextInstance: (text) => new TestText(text),
  appendInitialChild: (parent, child) => parent.insertBefore(child, null),
  finalizeInitialInstance: () => undefined,
  insertBefore: (parent, child, before) => parent.insertBefore(child, before),
  removeChild: (parent, child) => parent.removeChild(child),
  commitUpdate: () => undefined,
  commitTextUpdate: (text, value) => {
    text.nodeValue = value;
  },
};

describe("root data store without @bgub/fig", () => {
  it("renders on the stub store and run() executes the callback", () => {
    const { createRoot, flushSync } = createRenderer(host);
    const container = new TestElement("root");
    const root = createRoot(container);

    flushSync(() => root.render(createElement("span", null, "Hello")));

    expect(container.textContent).toBe("Hello");
    expect(root.data.run(() => 42)).toBe(42);
  });

  it("throws a helpful error for data reads before the package loads", () => {
    const { createRoot } = createRenderer(host);
    const root = createRoot(new TestElement("root"));
    const fakeResource = {} as DataResource<[], string>;

    expect(() =>
      (root.data as FigDataStore).readData(fakeResource, []),
    ).toThrow("Data resource APIs require @bgub/fig.");
  });

  it("buffers initialData and installs the store from the first data resource", async () => {
    const { createRoot, flushSync } = createRenderer(host);

    // A root disposed before fig-data loads should remain inert.
    const abandoned = createRoot(new TestElement("root"));
    abandoned.unmount();

    const container = new TestElement("root");
    const root = createRoot(container, {
      initialData: [{ key: ["greeting"], value: "Hi from the server" }],
    });
    flushSync(() => root.render(createElement("span", null, "static")));

    const { dataResource, readData } = await import("@bgub/fig");
    const greeting = dataResource<[], string>({
      key: () => ["greeting"],
    });

    function Greeting() {
      return createElement("span", null, readData(greeting));
    }

    flushSync(() => root.render(createElement(Greeting, null)));
    expect(container.textContent).toBe("Hi from the server");

    // Post-upgrade, handle methods delegate to the real store.
    root.data.hydrate([{ key: ["late"], value: "late" }]);
    const late = dataResource<[], string>({ key: () => ["late"] });
    function Late() {
      return createElement("span", null, readData(late));
    }
    flushSync(() => root.render(createElement(Late, null)));
    expect(container.textContent).toBe("late");

    root.data.invalidateDataPrefix(["late"]);
    expect(
      (root.data as FigDataStore)
        .inspectDataEntries()
        .find((entry) => entry.canonicalKey === '["late"]')?.stale,
    ).toBe(true);
  });

  it("preserves pre-install invalidation ordering across hydrate, awaitTransferForms, and hydrateMissing", async () => {
    const { createRoot } = createRenderer(host);
    const root = createRoot(new TestElement("root"));
    const data = root.data as FigDataStore;

    // 1) Pre-install hydrate followed by key/prefix invalidation must discard
    //    the buffered transfer forms once the real store installs.
    data.hydrate([
      { key: ["pre-key", "1"], value: "stale-key-form" },
      { key: ["pre-prefix", "a"], value: "stale-prefix-form" },
    ]);
    data.invalidateDataKey(["pre-key", "1"]);
    data.invalidateDataPrefix(["pre-prefix"]);

    // 2) Pre-install awaitTransferForms followed by invalidateDataKey must
    //    discard a subsequent late hydrateMissing and never park the load.
    data.awaitTransferForms([["pre-streamed"]]);
    data.invalidateDataKey(["pre-streamed"]);
    data.hydrateMissing([{ key: ["pre-streamed"], value: "late-stream-form" }]);

    const { dataResource } = await import("@bgub/fig");
    const seen: Record<string, unknown> = {};
    const makeTransferred = (name: string, key: [string, ...string[]]) =>
      dataResource<[], string, string>({
        key: () => key,
        transfer: (value) => value,
        load: ({ transferred }) => {
          seen[name] = transferred;
          return `fresh:${name}:${String(transferred)}`;
        },
      });

    const byKey = makeTransferred("key", ["pre-key", "1"]);
    const byPrefix = makeTransferred("prefix", ["pre-prefix", "a"]);
    const streamed = makeTransferred("streamed", ["pre-streamed"]);

    expect(await data.ensureData(byKey)).toBe("fresh:key:undefined");
    expect(await data.ensureData(byPrefix)).toBe("fresh:prefix:undefined");
    expect(await data.ensureData(streamed)).toBe("fresh:streamed:undefined");
    expect(seen).toEqual({
      key: undefined,
      prefix: undefined,
      streamed: undefined,
    });

    root.unmount();
  });
});
