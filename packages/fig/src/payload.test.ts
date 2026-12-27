import { describe, expect, it } from "vitest";
import {
  createElement,
  type ElementType,
  type FigElement,
  type FigNode,
  Fragment,
  isValidElement,
  Suspense,
} from "./index.ts";
import {
  Assets,
  type RenderDispatcher,
  readThenable,
  setCurrentDispatcher,
} from "./internal.ts";
import {
  assertPayloadCodecMatches,
  createPayloadGraphEncodeContext,
  decodePayloadValue,
  encodeJsonPayloadRow,
  encodePayloadDataEntries,
  encodePayloadValue,
  encodePayloadValueWithGraph,
  jsonPayloadCodec,
  payloadCodecIdFromContentType,
  type PayloadRow,
} from "./payload-format.ts";
import {
  createPayloadClientReferenceResolver,
  decodePayloadStream,
  type PayloadDecodeCompletion,
  type PayloadDecodeOptions,
} from "./payload.ts";
import * as payloadApi from "./payload.ts";

// The async-observer test watches Node's unhandled-rejection reporting; the
// package compiles without @types/node, so declare the two hooks it uses.
declare const process: {
  on(event: "unhandledRejection", listener: (reason: unknown) => void): void;
  off(event: "unhandledRejection", listener: (reason: unknown) => void): void;
};

// ---------------------------------------------------------------------------
// Row and stream helpers: these tests hand-author wire rows; the render →
// decode round trip lives in fig-server's payload-decode tests.

type TestModel = unknown;

function element(
  type: TestModel,
  props: Record<string, TestModel> = {},
  key: string | null = null,
): TestModel {
  return ["$", type, key, props];
}

function model(id: number, value: TestModel): PayloadRow {
  return { id, tag: "model", value } as PayloadRow;
}

// A row marked as rendered content rather than data.
function nodeRow(id: number, value: TestModel): PayloadRow {
  return { id, tag: "model", node: true, value } as PayloadRow;
}

function streamFromRows(
  rows: readonly PayloadRow[],
): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const row of rows) {
        controller.enqueue(encodeJsonPayloadRow(row));
      }
      controller.close();
    },
  });
}

function controlledRowStream(): {
  close(): void;
  fail(error: unknown): void;
  push(row: PayloadRow): void;
  stream: ReadableStream<Uint8Array>;
} {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(innerController) {
      controller = innerController;
    },
  });
  return {
    close: () => controller.close(),
    fail: (error: unknown) => controller.error(error),
    push: (row: PayloadRow) => controller.enqueue(encodeJsonPayloadRow(row)),
    stream,
  };
}

async function tick(times = 3): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function trackSettled(promise: Promise<unknown>): () => boolean {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return () => settled;
}

// Render decoded function components the way a real renderer would: under a
// dispatcher whose readPromise throws pending thenables to suspend.
function withTestDispatcher<T>(run: () => T): T {
  const dispatcher = {
    readPromise: readThenable,
  } as Partial<RenderDispatcher> as RenderDispatcher;
  const previous = setCurrentDispatcher(dispatcher);
  try {
    return run();
  } finally {
    setCurrentDispatcher(previous);
  }
}

function evaluateNode(node: FigNode): FigNode {
  if (Array.isArray(node)) return node.map((child) => evaluateNode(child));
  if (!isValidElement(node)) return node;
  if (node.type === Fragment) return evaluateNode(node.props.children);
  if (typeof node.type === "function") {
    return evaluateNode(
      (node.type as ElementType & ((props: FigElement["props"]) => FigNode))(
        node.props,
      ),
    );
  }
  return {
    ...node,
    props: { ...node.props, children: evaluateNode(node.props.children) },
  };
}

function renderNode(node: FigNode): FigNode {
  return withTestDispatcher(() => evaluateNode(node));
}

function decodeRows(
  rows: readonly PayloadRow[],
  options?: PayloadDecodeOptions,
) {
  return decodePayloadStream(streamFromRows(rows), options);
}

// Captures onStreamDone so tests can await the end of ingestion.
function streamDone(): {
  done: Promise<PayloadDecodeCompletion>;
  onStreamDone: (result: PayloadDecodeCompletion) => void;
} {
  let resolve!: (result: PayloadDecodeCompletion) => void;
  const done = new Promise<PayloadDecodeCompletion>((innerResolve) => {
    resolve = innerResolve;
  });
  return { done, onStreamDone: resolve };
}

// What a row that declares assets decodes to, without the element around it.
function assetsContent(decoded: unknown): FigElement {
  if (!isValidElement(decoded) || decoded.type !== Assets) {
    throw new Error("Expected an assets element.");
  }
  return decoded.props.children as FigElement;
}

// Rendering gate-held content suspends by throwing the gate's thenable.
function expectSuspends(node: FigNode): void {
  let thrown: unknown;
  try {
    renderNode(node);
  } catch (error) {
    thrown = error;
  }
  expect(typeof (thrown as PromiseLike<unknown>)?.then).toBe("function");
}

describe("decodePayloadStream", () => {
  it("keeps the public runtime surface to the decoder and its resolver factory", () => {
    expect(Object.keys(payloadApi)).toEqual([
      "createPayloadClientReferenceResolver",
      "decodePayloadStream",
    ]);
  });

  it("resolves the root tree and reports completion", async () => {
    const { done, onStreamDone } = streamDone();
    const decode = decodeRows(
      [
        model(
          0,
          element("article", {
            children: [element("h1", { children: "Title" }), "body text"],
          }),
        ),
      ],
      { onStreamDone },
    );

    const root = (await decode) as FigElement;
    expect(isValidElement(root)).toBe(true);
    expect(root.type).toBe("article");
    const children = root.props.children as [FigElement, string];
    expect(children[0].type).toBe("h1");
    expect(children[0].props.children).toBe("Title");
    expect(children[1]).toBe("body text");

    expect(await done).toEqual({ status: "complete" });
  });

  it("defaults a short element tuple to a null key and empty props", async () => {
    await expect(decodeRows([model(0, ["$", "div"])])).resolves.toMatchObject({
      type: "div",
      key: null,
      props: {},
    });
  });

  it("rejects value tags and malformed tuples in element type position", async () => {
    for (const type of [["$b", "42"], ["$fragment", 1], ["$c"], null]) {
      await expect(decodeRows([model(0, element(type))])).rejects.toThrow(
        "Invalid Payload element type",
      );
    }
  });

  it("rejects client element types pointing to a model row", async () => {
    await expect(
      decodeRows([model(1, ["$b", "42"]), model(0, element(["$c", 1]))]),
    ).rejects.toThrow("Expected a client row");
  });

  it("requires plain object props, including through graph references", async () => {
    for (const props of ["oops", [1], ["$a", 1, []], ["$d", "2026-01-01"]]) {
      await expect(
        decodeRows([model(0, ["$", "div", null, props])]),
      ).rejects.toThrow("Invalid Payload element props");
    }
    await expect(
      decodeRows([
        model(1, ["$t", 1, []]),
        model(0, ["$", "div", null, ["$r", 1]]),
      ]),
    ).rejects.toThrow("Invalid Payload element props");
  });

  it("stops at a failed model before sibling rows can read its graph or publish effects", async () => {
    const rows = [
      model(1, [
        ["$o", 1, { leaked: true }],
        ["$r", 999],
      ]),
      model(0, ["$r", 1]),
      { tag: "data", value: [{ key: ["user"], value: "Ada" }] },
      { tag: "assets", value: [{ kind: "stylesheet", href: "/late.css" }] },
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            rows.map((row) => JSON.stringify(row)).join("\n") + "\n",
          ),
        );
        controller.close();
      },
    });
    const effects: string[] = [];
    const { done, onStreamDone } = streamDone();
    await expect(
      decodePayloadStream(stream, {
        hydrate() {
          effects.push("data");
        },
        prepareAssets() {
          effects.push("assets");
        },
        onStreamDone,
      }),
    ).rejects.toThrow("Payload referenced unknown object id 999.");
    expect(await done).toMatchObject({ status: "failed" });
    expect(effects).toEqual([]);
  });

  it("decodes fragments, suspense, and view transitions", async () => {
    const decode = decodeRows([
      model(
        0,
        element(["$suspense"], {
          children: element(["$fragment"], { children: "inner" }),
          fallback: "loading",
        }),
      ),
    ]);

    const root = (await decode) as FigElement;
    expect(root.type).toBe(Suspense);
    expect((root.props.children as FigElement).type).toBe(Fragment);
  });

  it("preserves shared references across rows", async () => {
    const { done, onStreamDone } = streamDone();
    const decode = decodeRows(
      [
        model(
          0,
          element("div", {
            shared: ["$o", 7, { name: "config" }],
            hole: ["$l", 1],
          }),
        ),
        model(1, element("span", { again: ["$r", 7] })),
      ],
      { onStreamDone },
    );

    const root = (await decode) as FigElement;
    await done;
    const hole = root.props.hole as FigElement;
    const filled = renderNode(hole) as FigElement;
    expect(filled.props.again).toBe(root.props.shared);
  });

  it("decodes cyclic graphs", async () => {
    const decode = decodeRows([
      model(
        0,
        element("div", {
          node: ["$o", 3, { self: ["$r", 3] }],
        }),
      ),
    ]);

    const root = (await decode) as FigElement;
    const node = root.props.node as { self: unknown };
    expect(node.self).toBe(node);
  });

  it("resolves promise holes when their rows arrive", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, { onStreamDone });

    source.push(model(0, element("div", { data: ["$p", 1] })));
    const root = (await decode) as FigElement;
    const promise = root.props.data as Promise<unknown>;
    const settled = trackSettled(promise);
    await tick();
    expect(settled()).toBe(false);

    source.push(model(1, "streamed value"));
    source.close();
    await expect(promise).resolves.toBe("streamed value");
    expect(await done).toEqual({ status: "complete" });
  });

  it("suspends lazy holes and reveals them when rows arrive", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, { onStreamDone });

    source.push(model(0, element("div", { children: ["$l", 1] })));
    const root = (await decode) as FigElement;
    const hole = root.props.children as FigElement;

    let thrown: unknown;
    try {
      renderNode(hole);
    } catch (error) {
      thrown = error;
    }
    expect(typeof (thrown as PromiseLike<unknown>)?.then).toBe("function");

    source.push(model(1, element("p", { children: "late" })));
    source.close();
    await done;

    const filled = renderNode(hole) as FigElement;
    expect(filled.type).toBe("p");
    expect(filled.props.children).toBe("late");
  });

  it("rejects value when the stream fails before the root row", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, { onStreamDone });
    const failure = new Error("network down");

    source.fail(failure);

    await expect(decode).rejects.toBe(failure);
    expect(await done).toEqual({
      status: "failed",
      error: failure,
    });
  });

  it("rejects value with a digest-carrying error for a root error row", async () => {
    const { done, onStreamDone } = streamDone();
    const decode = decodeRows(
      [{ id: 0, tag: "error", value: { digest: "d-42", message: "boom" } }],
      { onStreamDone },
    );

    await expect(decode).rejects.toMatchObject({
      digest: "d-42",
      message: "boom",
    });
    // The stream itself stayed well-formed: ingestion completed.
    expect(await done).toEqual({ status: "complete" });
  });

  it("rejects a hole through its error row while the root stays fulfilled", async () => {
    const { done, onStreamDone } = streamDone();
    const holeErrors: unknown[] = [];
    const decode = decodeRows(
      [
        model(0, element("div", { children: ["$l", 1] })),
        { id: 1, tag: "error", value: { digest: "hole-digest" } },
      ],
      { onHoleError: (error) => holeErrors.push(error), onStreamDone },
    );

    const root = (await decode) as FigElement;
    expect(root.type).toBe("div");
    expect(await done).toEqual({ status: "complete" });

    let thrown: unknown;
    try {
      void renderNode(root.props.children as FigElement);
    } catch (error) {
      thrown = error;
    }
    expect((thrown as { digest?: string }).digest).toBe("hole-digest");
    expect(holeErrors).toEqual([thrown]);
  });

  it("rejects unresolved holes when the stream truncates after the root", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, { onStreamDone });

    source.push(model(0, element("div", { data: ["$p", 1] })));
    const root = (await decode) as FigElement;
    source.close();

    expect((await done).status).toBe("failed");
    await expect(root.props.data as Promise<unknown>).rejects.toThrow(
      "Payload stream ended before all referenced rows arrived.",
    );
  });

  it("rejects unresolved holes on post-root transport failure, keeping value fulfilled", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, { onStreamDone });
    const failure = new Error("connection reset");

    source.push(model(0, element("div", { data: ["$p", 1] })));
    const root = (await decode) as FigElement;
    source.fail(failure);

    expect(await done).toEqual({
      status: "failed",
      error: failure,
    });
    await expect(root.props.data as Promise<unknown>).rejects.toBe(failure);
    await expect(decode).resolves.toBe(root);
  });

  it("aborts idempotently, rejecting unresolved holes with an internal abort reason", async () => {
    const { done, onStreamDone } = streamDone();
    const holeErrors: unknown[] = [];
    const controller = new AbortController();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      onHoleError: (error) => holeErrors.push(error),
      signal: controller.signal,
    });

    source.push(model(0, element("div", { data: ["$p", 1] })));
    const root = (await decode) as FigElement;

    controller.abort("navigated away");
    controller.abort("second call is a no-op");

    expect(await done).toEqual({ status: "aborted" });
    const reason = await (root.props.data as Promise<unknown>).catch(
      (error: unknown) => error,
    );
    expect(reason).toMatchObject({ name: "PayloadDecodeAbortedError" });
    expect((reason as Error & { cause?: unknown }).cause).toBe(
      "navigated away",
    );
    expect(holeErrors).toEqual([]);
  });

  it("aborts through options.signal, including an already-aborted signal", async () => {
    const liveDone = streamDone();
    const live = new AbortController();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone: liveDone.onStreamDone,
      signal: live.signal,
    });
    live.abort("stop");
    expect(await liveDone.done).toEqual({ status: "aborted" });
    const reason = await decode.catch((error: unknown) => error);
    expect(reason).toMatchObject({ name: "PayloadDecodeAbortedError" });

    const preDone = streamDone();
    const preAborted = AbortSignal.abort("already done");
    const second = decodePayloadStream(controlledRowStream().stream, {
      onStreamDone: preDone.onStreamDone,
      signal: preAborted,
    });
    expect(await preDone.done).toEqual({ status: "aborted" });
    await expect(second).rejects.toMatchObject({
      name: "PayloadDecodeAbortedError",
    });
  });

  it("hydrates decoded data rows through the capability", async () => {
    const { done, onStreamDone } = streamDone();
    const hydrated: unknown[] = [];
    void decodeRows(
      [
        {
          tag: "data",
          value: encodePayloadDataEntries([
            { key: ["user", "1"], value: { name: "Ada" } },
          ]),
        } as PayloadRow,
        model(0, null),
      ],
      {
        hydrate: (entries) => {
          hydrated.push(...entries);
          return true;
        },
        onStreamDone,
      },
    );

    await done;
    expect(hydrated).toEqual([{ key: ["user", "1"], value: { name: "Ada" } }]);
  });

  it("passes assets to prepareAssets on arrival and gates the dependent row", async () => {
    let releaseGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const prepared: unknown[] = [];
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      prepareAssets: (assets) => {
        prepared.push(...assets);
        return gate;
      },
    });

    source.push({
      for: 0,
      tag: "assets",
      value: [{ href: "/app.css", kind: "stylesheet" }],
    } as PayloadRow);
    await tick();
    // Assets are prepared as soon as their row arrives, before the model.
    expect(prepared).toEqual([{ href: "/app.css", kind: "stylesheet" }]);

    source.push(nodeRow(0, element("div", { children: "styled" })));
    source.close();
    const valueSettled = trackSettled(decode);
    await tick();
    expect(valueSettled()).toBe(false);

    releaseGate();
    const root = assetsContent(await decode);
    expect(root.type).toBe("div");
    expect(await done).toEqual({ status: "complete" });
  });

  it("prepares delivery assets but retains metadata for owner commit", async () => {
    const prepared: unknown[] = [];
    const root = (await decodeRows(
      [
        {
          for: 0,
          tag: "assets",
          value: [
            { href: "/route.css", kind: "stylesheet" },
            { kind: "title", value: "Invoices" },
            {
              content: "Invoice list",
              kind: "meta",
              name: "description",
            },
          ],
        } as PayloadRow,
        nodeRow(0, element("main", { children: "invoices" })),
      ],
      {
        prepareAssets: (resources) => {
          prepared.push(...resources);
        },
      },
    )) as FigElement;

    expect(prepared).toEqual([{ href: "/route.css", kind: "stylesheet" }]);
    expect(root.props.assets).toEqual([
      { kind: "title", value: "Invoices" },
      {
        content: "Invoice list",
        kind: "meta",
        name: "description",
      },
    ]);
    expect((root.props.children as FigElement).type).toBe("main");
  });

  it("retains assets on the decoded row that declared them", async () => {
    const root = (await decodeRows(
      [
        {
          for: 0,
          tag: "assets",
          value: [{ href: "/route.css", kind: "stylesheet" }],
        } as PayloadRow,
        nodeRow(0, element("main", { children: "styled" })),
      ],
      { retainAssets: true },
    )) as FigElement;

    expect(root.props.assets).toEqual([
      { href: "/route.css", kind: "stylesheet" },
    ]);
    const content = root.props.children as FigElement;
    expect(content.type).toBe("main");
    expect(content.props.children).toBe("styled");
  });

  it("retains late assets on their outlined hole instead of the root", async () => {
    const root = (await decodeRows(
      [
        model(0, element("main", { children: ["$l", 1] })),
        {
          for: 1,
          tag: "assets",
          value: [{ href: "/hole.css", kind: "stylesheet" }],
        } as PayloadRow,
        nodeRow(1, element("section", { children: "late" })),
      ],
      { retainAssets: true },
    )) as FigElement;

    expect(root.type).toBe("main");
    await tick();
    const holeElement = root.props.children as FigElement;
    const hole = withTestDispatcher(() =>
      (holeElement.type as (props: FigElement["props"]) => FigNode)(
        holeElement.props,
      ),
    ) as FigElement;
    expect(hole.props.assets).toEqual([
      { href: "/hole.css", kind: "stylesheet" },
    ]);
    expect((hole.props.children as FigElement).type).toBe("section");
  });

  it("gates promised data on its assets without changing it", async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => (releaseGate = resolve));
    const root = (await decodeRows(
      [
        model(0, element("main", { data: ["$p", 1] })),
        {
          for: 1,
          tag: "assets",
          value: [{ href: "/icon.css", kind: "stylesheet" }],
        } as PayloadRow,
        model(1, {
          icon: [
            "$",
            ["$assets"],
            "icon",
            {
              assets: [
                { href: "/icon.css", kind: "stylesheet" },
                { kind: "title", value: "Icon" },
              ],
              children: element("i", {}),
            },
          ],
          label: "Ada",
        }),
      ],
      { prepareAssets: () => gate },
    )) as FigElement;
    const settled = trackSettled(root.props.data as Promise<unknown>);
    await tick();
    expect(settled()).toBe(false);

    releaseGate();
    const data = (await root.props.data) as { icon: FigElement; label: string };
    expect(data.label).toBe("Ada");
    expect(data.icon.key).toBe("icon");
    expect(data.icon.props.assets).toEqual([{ kind: "title", value: "Icon" }]);
    expect(assetsContent(data.icon).type).toBe("i");
  });

  it("gives elements without retained assets the same empty list", async () => {
    // Otherwise each refresh would commit the assets again.
    const css = [{ href: "/a.css", kind: "stylesheet" }];
    const held = ["$", ["$assets"], null, { assets: css }];
    const decode = () => decodeRows([nodeRow(0, held as TestModel)]);
    const first = (await decode()) as FigElement;
    const second = (await decode()) as FigElement;
    expect(first.props.assets).toEqual([]);
    expect(second.props.assets).toBe(first.props.assets);
    const inner = (root: FigElement) => root.props.children as FigElement;
    expect(inner(first).props.assets).toEqual([]);
    expect(inner(second).props.assets).toBe(inner(first).props.assets);
  });

  it.each([1, 2, 3])("rejects a cycle of %i waiting rows", async (length) => {
    const holes: unknown[] = [];
    const root = (await decodeRows(
      [
        model(0, element("main", { data: ["$p", 1] })),
        ...Array.from({ length }, (_, index) =>
          nodeRow(index + 1, ["$p", ((index + 1) % length) + 1]),
        ),
      ],
      { onHoleError: (error) => holes.push(error) },
    )) as FigElement;
    await expect(root.props.data).rejects.toThrow("wait for each other");
    expect(holes).toHaveLength(1);
  });

  it("rejects a root row that waits for itself", async () => {
    await expect(decodeRows([nodeRow(0, ["$p", 0])])).rejects.toThrow(
      "wait for each other",
    );
  });

  it("reveals gated content when the asset gate rejects", async () => {
    const decode = decodeRows(
      [
        {
          for: 0,
          tag: "assets",
          value: [{ href: "/broken.css", kind: "stylesheet" }],
        } as PayloadRow,
        nodeRow(0, element("div", {})),
      ],
      { prepareAssets: () => Promise.reject(new Error("stylesheet failed")) },
    );

    const root = assetsContent(await decode);
    expect(root.type).toBe("div");
  });

  it("reveals arrived-but-gated content when the decode aborts", async () => {
    const { done, onStreamDone } = streamDone();
    const controller = new AbortController();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      prepareAssets: () => new Promise<void>(() => undefined),
      signal: controller.signal,
    });

    source.push({
      for: 0,
      tag: "assets",
      value: [{ href: "/slow.css", kind: "stylesheet" }],
    } as PayloadRow);
    source.push(nodeRow(0, element("div", {})));
    await tick();

    controller.abort();
    expect(await done).toEqual({ status: "aborted" });
    const root = assetsContent(await decode);
    expect(root.type).toBe("div");
  });

  it("reveals arrived-but-gated content when aborted after stream EOF", async () => {
    const { done, onStreamDone } = streamDone();
    const controller = new AbortController();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      prepareAssets: () => new Promise<void>(() => undefined),
      signal: controller.signal,
    });

    source.push({
      for: 0,
      tag: "assets",
      value: [{ href: "/slow.css", kind: "stylesheet" }],
    } as PayloadRow);
    source.push(nodeRow(0, element("div", {})));
    source.close();

    expect(await done).toEqual({ status: "complete" });
    controller.abort();
    const root = assetsContent(await decode);
    expect(root.type).toBe("div");
  });

  it("starts client reference loads at row arrival and renders islands", async () => {
    const loads: string[] = [];
    const Widget = (props: { label: string }) =>
      createElement("button", null, `widget:${props.label}`);
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      resolveClientReference: (reference) => {
        loads.push(reference.id);
        return Promise.resolve(Widget);
      },
    });

    source.push({
      id: 1,
      tag: "client",
      value: { id: "src/Widget.tsx#Widget", exportName: "Widget" },
    });
    await tick();
    // Async resolution overlaps the rest of the stream.
    expect(loads).toEqual(["src/Widget.tsx#Widget"]);

    source.push(model(0, element(["$c", 1], { label: "hi" })));
    source.close();

    const root = (await decode) as FigElement;
    await done;
    const rendered = renderNode(root) as FigElement;
    expect(rendered.type).toBe("button");
    expect(rendered.props.children).toBe("widget:hi");
    expect(loads).toHaveLength(1);
  });

  it("short-circuits client references through resolveClientReference", async () => {
    const decode = decodeRows(
      [
        {
          id: 1,
          tag: "client",
          value: { id: "src/Widget.tsx#Widget", exportName: "Widget" },
        },
        model(0, element(["$c", 1], { label: "solid" })),
      ],
      {
        resolveClientReference: () => (props: { label: string }) =>
          createElement("em", null, props.label),
      },
    );

    const root = (await decode) as FigElement;
    const rendered = renderNode(root) as FigElement;
    expect(rendered.type).toBe("em");
    expect(rendered.props.children).toBe("solid");
  });

  it("retains client-reference assets around the resolved island", async () => {
    const root = (await decodeRows(
      [
        {
          id: 1,
          tag: "client",
          value: {
            assets: [{ href: "/widget.css", kind: "stylesheet" }],
            id: "src/Widget.tsx#Widget",
          },
        },
        model(0, element(["$c", 1], { label: "solid" })),
      ],
      {
        resolveClientReference: () => (props: { label: string }) =>
          createElement("em", null, props.label),
        retainAssets: true,
      },
    )) as FigElement;

    const retained = withTestDispatcher(() =>
      (root.type as (props: FigElement["props"]) => FigNode)(root.props),
    ) as FigElement;
    expect(retained.props.assets).toEqual([
      { href: "/widget.css", kind: "stylesheet" },
    ]);
    expect((retained.props.children as FigElement).type).toBeTypeOf("function");
  });

  it("keeps ungated resolved references identity-stable across decodes", async () => {
    const Widget = (props: { label: string }) =>
      createElement("em", null, props.label);
    const rows: PayloadRow[] = [
      {
        id: 1,
        tag: "client",
        value: { id: "src/Widget.tsx#Widget", exportName: "Widget" },
      },
      model(0, element(["$c", 1], { label: "solid" })),
    ];

    // Re-decoding the same reference (a payload refresh) must produce the
    // same element type, so reconciliation updates the client component
    // instead of remounting it and dropping its state.
    const first = (await decodeRows(rows, {
      resolveClientReference: () => Widget,
    })) as FigElement;
    const second = (await decodeRows(rows, {
      resolveClientReference: () => Widget,
    })) as FigElement;
    expect(first.type).toBe(Widget);
    expect(second.type).toBe(Widget);
  });

  it("keeps gated references identity-stable across decodes sharing a stateful resolver", async () => {
    // The initial-document shape: the row carries the reference's stylesheet
    // and prepareAssets returns a gate. With a plain function the wrapper
    // belongs to the component, so only a promise for one, which gets a fresh
    // wrapper per decode, needs the stateful resolver to keep its identity.
    const Widget = (props: { label: string }) =>
      createElement("em", null, props.label);
    const rows: PayloadRow[] = [
      {
        id: 1,
        tag: "client",
        value: {
          id: "src/Widget.tsx#Widget",
          exportName: "Widget",
          assets: [{ href: "/widget.css", kind: "stylesheet" }],
        },
      },
      model(0, element(["$c", 1], { label: "solid" })),
    ];
    const options: PayloadDecodeOptions = {
      prepareAssets: () => Promise.resolve(),
      resolveClientReference: () => Widget,
    };

    const bare = (await decodeRows(rows, options)) as FigElement;
    const bareAgain = (await decodeRows(rows, options)) as FigElement;
    expect(bareAgain.type).toBe(bare.type);
    const ungated = (await decodeRows(rows, {
      resolveClientReference: () => Widget,
    })) as FigElement;
    expect(ungated.type).toBe(bare.type);

    const lazy = {
      ...options,
      resolveClientReference: () => Promise.resolve(Widget),
    };
    const lazyOnce = (await decodeRows(rows, lazy)) as FigElement;
    const lazyAgain = (await decodeRows(rows, lazy)) as FigElement;
    expect(lazyAgain.type).not.toBe(lazyOnce.type);

    const resolver = createPayloadClientReferenceResolver(() => Widget);
    const cached = { ...options, resolveClientReference: resolver };
    const first = (await decodeRows(rows, cached)) as FigElement;
    const second = (await decodeRows(rows, cached)) as FigElement;
    expect(second.type).toBe(first.type);
    const rendered = renderNode(
      createElement(first.type as ElementType, { label: "solid" }),
    ) as FigElement;
    expect(rendered.type).toBe("em");

    // Dropping the entry hands identity back to the caller (HMR, manifest
    // swaps): the next decode mints a fresh wrapper.
    resolver.delete("src/Widget.tsx#Widget");
    const third = (await decodeRows(rows, cached)) as FigElement;
    expect(third.type).not.toBe(first.type);
  });

  it("keeps cached identity stable across gated and ungated decodes", async () => {
    // An initial document decodes ungated while navigations gate, so
    // the same reference id must resolve to one component either way.
    const Widget = () => createElement("em", null, "island");
    const resolver = createPayloadClientReferenceResolver(() => Widget);
    const rowsWith = (assets: boolean): PayloadRow[] => [
      {
        id: 1,
        tag: "client",
        value: {
          id: "src/Widget.tsx#Widget",
          ...(assets
            ? { assets: [{ href: "/widget.css", kind: "stylesheet" }] }
            : {}),
        },
      },
      model(0, element(["$c", 1], {})),
    ];

    const ungated = (await decodeRows(rowsWith(false), {
      resolveClientReference: resolver,
    })) as FigElement;
    const gated = (await decodeRows(rowsWith(true), {
      prepareAssets: () => Promise.resolve(),
      resolveClientReference: resolver,
    })) as FigElement;
    expect(gated.type).toBe(ungated.type);
  });

  it("resolves a cached async reference once and keeps its identity", async () => {
    const Widget = (props: { label: string }) =>
      createElement("em", null, props.label);
    const loads: string[] = [];
    const resolver = createPayloadClientReferenceResolver((reference) => {
      loads.push(reference.id);
      return Promise.resolve(Widget);
    });
    const rows: PayloadRow[] = [
      { id: 1, tag: "client", value: { id: "src/Widget.tsx#Widget" } },
      model(0, element(["$c", 1], { label: "async" })),
    ];
    const options: PayloadDecodeOptions = {
      resolveClientReference: resolver,
    };

    const first = (await decodeRows(rows, options)) as FigElement;
    await tick();
    const second = (await decodeRows(rows, options)) as FigElement;
    expect(second.type).toBe(first.type);
    // The cache hit skips re-resolution entirely.
    expect(loads).toEqual(["src/Widget.tsx#Widget"]);
    const rendered = renderNode(first) as FigElement;
    expect(rendered.type).toBe("em");
    expect(rendered.props.children).toBe("async");
  });

  it("gates each decode's elements on that decode's own assets", async () => {
    // Identity lives on the cached component type; the asset dependency
    // rides each decoded element instance. A newer decode's pending gate
    // holds exactly its own island instances — it can neither re-suspend an
    // island already on screen (the previous decode's elements) nor leak a
    // settled gate to new content that declared fresh assets.
    let releaseGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const Widget = () => createElement("i", null, "island");
    const resolver = createPayloadClientReferenceResolver(() => Widget);
    const rows: PayloadRow[] = [
      {
        id: 1,
        tag: "client",
        value: {
          id: "src/Widget.tsx#Widget",
          assets: [{ href: "/widget.css", kind: "stylesheet" }],
        },
      },
      model(0, element(["$c", 1], {})),
    ];
    // The creating decode's gate holds the island's first reveal.
    const first = (await decodeRows(rows, {
      prepareAssets: () => gate,
      resolveClientReference: resolver,
    })) as FigElement;
    expectSuspends(first);

    releaseGate();
    await tick();
    expect((renderNode(first) as FigElement).type).toBe("i");

    // A later decode with a still-pending gate: same component identity, but
    // its own island instance waits for its own assets...
    const second = (await decodeRows(rows, {
      prepareAssets: () => new Promise<void>(() => undefined),
      resolveClientReference: resolver,
    })) as FigElement;
    expect(second.type).toBe(first.type);
    expectSuspends(second);

    // ...while the mounted island (the first decode's element) re-renders
    // untouched, and an element minted outside any decode carries no gate.
    expect((renderNode(first) as FigElement).type).toBe("i");
    expect(
      (renderNode(createElement(first.type as ElementType, {})) as FigElement)
        .type,
    ).toBe("i");
  });

  it("gates a ref-outlined client element like an inline one", async () => {
    // Shared elements travel as id-carrying element models and materialize
    // through the object-ref path; the gate attaches there too.
    let releaseGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const decode = decodeRows(
      [
        {
          id: 1,
          tag: "client",
          value: {
            id: "src/Widget.tsx#Widget",
            assets: [{ href: "/widget.css", kind: "stylesheet" }],
          },
        },
        model(0, ["$", ["$c", 1], null, {}, 7]),
      ],
      {
        prepareAssets: () => gate,
        resolveClientReference: () => () => createElement("i", null, "island"),
      },
    );

    const root = (await decode) as FigElement;
    expectSuspends(root);

    releaseGate();
    await tick();
    expect((renderNode(root) as FigElement).type).toBe("i");
  });

  it("decodes rows split at any byte, including blank lines and an unterminated last row", async () => {
    const text = [
      JSON.stringify(model(1, "é😀")),
      "",
      JSON.stringify(model(0, ["$p", 1])),
    ].join("\n");
    const bytes = new TextEncoder().encode(text);

    for (let size = 1; size <= bytes.length; size += 1) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let start = 0; start < bytes.length; start += size)
            controller.enqueue(bytes.slice(start, start + size));
          controller.close();
        },
      });
      await expect(decodePayloadStream(stream)).resolves.toBe("é😀");
    }
  });

  it("throws when the stream is already locked", () => {
    const stream = streamFromRows([model(0, "root")]);
    stream.getReader();
    expect(() => decodePayloadStream(stream)).toThrow(TypeError);
  });

  it("rejects a client row whose resolver aborts the decode", async () => {
    const controller = new AbortController();
    const completions: string[] = [];
    const value = decodePayloadStream(
      streamFromRows([{ id: 0, tag: "client", value: { id: "Island" } }]),
      {
        onStreamDone: ({ status }) => completions.push(status),
        resolveClientReference() {
          controller.abort();
          return () => null;
        },
        signal: controller.signal,
      },
    );
    await expect(value).rejects.toThrow("Payload decode aborted.");
    expect(completions).toEqual(["aborted"]);
  });

  it("reports completion once when a hole observer aborts during teardown", async () => {
    const controller = new AbortController();
    const holes: unknown[] = [];
    const completions: string[] = [];
    await decodePayloadStream(
      streamFromRows([
        model(0, [
          ["$l", 1],
          ["$l", 2],
        ]),
      ]),
      {
        onHoleError: (error) => {
          holes.push(error);
          controller.abort();
        },
        onStreamDone: ({ status }) => completions.push(status),
        signal: controller.signal,
      },
    );
    await expect.poll(() => completions).toEqual(["aborted"]);
    expect(holes).toHaveLength(1);
  });

  it("swallows a rejecting async onStreamDone observer", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    try {
      const value = await decodeRows([model(0, "ok")], {
        onStreamDone: () => Promise.reject(new Error("observer exploded")),
      });
      expect(value).toBe("ok");
      // unhandledRejection fires after the microtask queue drains.
      await tick();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    expect(unhandled).toEqual([]);
  });

  it("surfaces client reference load failures when the island renders", async () => {
    const { done, onStreamDone } = streamDone();
    const failure = new Error("module fetch failed");
    const decode = decodeRows(
      [
        {
          id: 1,
          tag: "client",
          value: { id: "src/Widget.tsx#Widget", exportName: "Widget" },
        },
        model(0, element(["$c", 1], {})),
      ],
      {
        onStreamDone,
        resolveClientReference: () => Promise.reject(failure),
      },
    );

    const root = (await decode) as FigElement;
    // The stream itself is healthy; the failure belongs to the island and
    // propagates through whatever ErrorBoundary covers it.
    expect(await done).toEqual({ status: "complete" });
    await tick();
    expect(() => renderNode(root)).toThrow(failure);
  });

  it("renders a throwing component for unconfigured client references", async () => {
    const decode = decodeRows([
      { id: 1, tag: "client", value: { id: "src/Widget.tsx#Widget" } },
      model(0, element(["$c", 1], {})),
    ]);

    const root = (await decode) as FigElement;
    expect(() => renderNode(root)).toThrow(
      'Cannot render client reference "src/Widget.tsx#Widget" because decodePayloadStream was not configured',
    );
  });

  it("gates island reveal on client reference assets without gating the tree", async () => {
    let releaseGate = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const decode = decodeRows(
      [
        {
          id: 1,
          tag: "client",
          value: {
            id: "src/Widget.tsx#Widget",
            exportName: "Widget",
            assets: [{ href: "/widget.css", kind: "stylesheet" }],
          },
        },
        model(
          0,
          element("div", {
            children: element(["$c", 1], { label: "x" }),
          }),
        ),
      ],
      {
        prepareAssets: () => gate,
        resolveClientReference: () => () => createElement("i", null, "island"),
      },
    );

    // The tree reveals immediately; only the island waits for its stylesheet.
    const root = (await decode) as FigElement;
    expect(root.type).toBe("div");

    expectSuspends(root.props.children as FigElement);

    releaseGate();
    await tick();
    const rendered = renderNode(
      root.props.children as FigElement,
    ) as FigElement;
    expect(rendered.type).toBe("i");
  });

  it("treats a model referencing an unarrived client row as a protocol failure", async () => {
    const { done, onStreamDone } = streamDone();
    const decode = decodeRows([model(0, element(["$c", 9], {}))], {
      onStreamDone,
    });

    await expect(decode).rejects.toThrow(
      "Payload model referenced client row 9 before it arrived.",
    );
    expect((await done).status).toBe("failed");
  });

  it("ignores rows still queued when the decode aborts", async () => {
    const { done, onStreamDone } = streamDone();
    const source = controlledRowStream();
    source.push(model(0, element("div", {})));
    source.close();

    // Abort synchronously, before ingestion gets to read the queued rows.
    const decode = decodePayloadStream(source.stream, {
      onStreamDone,
      signal: AbortSignal.abort(),
    });

    expect(await done).toEqual({ status: "aborted" });
    await expect(decode).rejects.toMatchObject({
      name: "PayloadDecodeAbortedError",
    });
  });

  it("strips wire-level props.key on unshared object props and falls back to it when model.key is null", async () => {
    const withWireKey = (await decodeRows([
      model(0, element("div", { id: "a", key: "from-props" }, null)),
    ])) as FigElement;
    expect(withWireKey.key).toBe("from-props");
    expect(withWireKey.props).toEqual({ id: "a" });
    expect("key" in withWireKey.props).toBe(false);

    const explicitKey = (await decodeRows([
      model(0, element("div", { id: "b", key: "from-props" }, "explicit")),
    ])) as FigElement;
    expect(explicitKey.key).toBe("explicit");
    expect(explicitKey.props).toEqual({ id: "b" });
    expect("key" in explicitKey.props).toBe(false);

    // Shared prop records must remain isolated across elements.
    const shared = (await decodeRows([
      model(0, [
        ["$", "div", "first", ["$o", 1, { id: "shared", key: "wire" }]],
        ["$", "span", "second", ["$r", 1]],
      ]),
    ])) as [FigElement, FigElement];
    expect(shared[0].props).toEqual({ id: "shared" });
    expect(shared[1].props).toEqual({ id: "shared" });
    expect(shared[0].props).not.toBe(shared[1].props);

    // Hand-authored wire element models with null props decode as {}.
    const nullProps = (await decodeRows([
      model(0, ["$", "div", null, null]),
    ])) as FigElement;
    expect(nullProps.type).toBe("div");
    expect(nullProps.key).toBeNull();
    expect(nullProps.props).toEqual({});
  });
});

describe("Payload value tuples", () => {
  it("keeps tag-like lists, sparse slots, and cycles distinct through JSON", () => {
    const list: unknown[] = ["$u", undefined, null];
    list.length = 5;
    list[4] = list;
    const value = {
      $fig: "element",
      list,
      alias: list,
      tags: [["$"], ["$$"], ["$h"], ["$r", 1]],
    };
    const decoded = decodePayloadValue(
      JSON.parse(JSON.stringify(encodePayloadValue(value))),
    ) as typeof value;
    expect(decoded.$fig).toBe("element");
    expect(decoded.tags).toEqual(value.tags);
    expect(decoded.alias).toBe(decoded.list);
    expect(decoded.list[0]).toBe("$u");
    expect(Object.hasOwn(decoded.list, 1)).toBe(true);
    expect(decoded.list[1]).toBeUndefined();
    expect(decoded.list[2]).toBeNull();
    expect(3 in decoded.list).toBe(false);
    expect(decoded.list[4]).toBe(decoded.list);
  });

  it("decodes nested specials in an own __proto__ without changing the prototype", () => {
    const raw = JSON.parse('{"__proto__":{"a":["$b","42"]},"$fig":"element"}');
    const decoded = decodePayloadValue(raw);
    expect(decoded).toBe(raw);
    expect(Object.getPrototypeOf(raw)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(raw, "__proto__")?.value).toEqual({
      a: 42n,
    });
    expect(raw.$fig).toBe("element");
  });

  it("rejects a non-plain object without registering it in the graph", () => {
    class Invalid {}
    const value = new Invalid();
    const graph = createPayloadGraphEncodeContext();
    const encode = () => encodePayloadValueWithGraph(value, graph);
    expect(encode).toThrow("Cannot serialize Invalid");
    expect(encode).toThrow("Cannot serialize Invalid");
    expect(graph.defined).toHaveLength(0);
  });

  it("rejects duplicate object ids across container types", () => {
    expect(() =>
      decodePayloadValue([
        ["$o", 1, { a: 1 }],
        ["$a", 1, [1, 2, 3]],
      ]),
    ).toThrow("Duplicate Payload object id 1.");
  });

  it("rejects missing and inherited graph references", () => {
    for (const id of [1, "length", "__proto__"]) {
      expect(() => decodePayloadValue(["$r", id])).toThrow("unknown object id");
    }
  });

  it("rejects a second definition in a later row", async () => {
    await expect(
      decodeRows([
        model(1, ["$o", 1, {}]),
        model(0, ["$", "div", null, {}, 1]),
      ]),
    ).rejects.toThrow("Duplicate Payload object id 1.");
  });

  it("isolates graph-backed props even without a key to strip", async () => {
    const [first, second] = (await decodeRows([
      model(0, [
        ["$", "div", null, ["$o", 1, { nested: ["$o", 2, {}] }], 3],
        ["$", "span", null, ["$r", 1]],
      ]),
    ])) as FigElement[];
    expect(first.props).not.toBe(second.props);
    expect(first.props.nested).toBe(second.props.nested);
  });
});

describe("payload codec negotiation", () => {
  it("extracts codec ids from content types", () => {
    expect(payloadCodecIdFromContentType(jsonPayloadCodec.contentType)).toBe(
      "json3",
    );
    expect(payloadCodecIdFromContentType("text/x-fig-payload")).toBe(null);
    expect(
      payloadCodecIdFromContentType('text/x-fig-payload; codec="binary"'),
    ).toBe("binary");
  });

  it("rejects the previous JSON codec before decoding", () => {
    expect(() =>
      assertPayloadCodecMatches(
        jsonPayloadCodec,
        "text/x-fig-payload; codec=json; charset=utf-8",
      ),
    ).toThrow(
      'Payload codec mismatch: producer used "json" but this client expects "json3".',
    );
  });

  it("asserts codec matches, passing missing headers through", () => {
    expect(() =>
      assertPayloadCodecMatches(jsonPayloadCodec, jsonPayloadCodec.contentType),
    ).not.toThrow();
    expect(() =>
      assertPayloadCodecMatches(jsonPayloadCodec, null),
    ).not.toThrow();
    expect(() =>
      assertPayloadCodecMatches(jsonPayloadCodec, "text/x-fig-payload"),
    ).not.toThrow();
    expect(() =>
      assertPayloadCodecMatches(
        jsonPayloadCodec,
        "text/x-fig-payload; codec=binary",
      ),
    ).toThrow('Payload codec mismatch: producer used "binary"');
  });
});
