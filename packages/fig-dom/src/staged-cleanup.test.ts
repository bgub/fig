// @vitest-environment happy-dom
import {
  createElement as h,
  readPromise,
  Suspense,
  useBeforePaint,
  type FigNode,
} from "@bgub/fig";
import { createRoot, flushSync, hydrateRoot, readBrowser } from "./index.ts";
import { expect, it, vi } from "vitest";
import { renderToStream, renderToDocumentStream } from "@bgub/fig-server";
import { deferred, waitForHostTurns } from "./test-utils.ts";

it.each([
  [false, false, false],
  [false, true, false],
  [true, false, false],
  [true, true, false],
  [false, false, true],
  [false, true, true],
  [true, false, true],
  [true, true, true],
] as const)(
  "removes staged content before hydration (document: %s, nested: %s, browser-only: %s)",
  async (fullDocument, nested, browserOnly) => {
    const failure = deferred<void>();
    const never = new Promise<void>(() => undefined);
    let server = true;
    function Notes(): FigNode {
      if (server) readPromise(failure.promise);
      if (browserOnly) readBrowser("needs the browser");
      return h("p", null, "notes");
    }
    function Inner(): FigNode {
      if (server) readPromise(never);
      return h("p", null, "inner");
    }
    const content = h(
      "main",
      null,
      h(
        Suspense,
        { fallback: h("p", null, "loading") },
        nested ? h(Suspense, { fallback: "inner loading" }, h(Inner)) : null,
        h(Notes),
      ),
    );
    const tree = fullDocument
      ? h("html", null, h("head"), h("body", null, content))
      : content;
    const result = (fullDocument ? renderToDocumentStream : renderToStream)(
      tree,
      { onError: () => ({ message: "expected server error" }) },
    );
    const reader = result.stream.getReader();
    const decoder = new TextDecoder();
    let html = "";
    try {
      const expectedContainers = nested ? 2 : 1;
      while (
        (html.match(/<div hidden id=/g) ?? []).length < expectedContainers
      ) {
        const chunk = await reader.read();
        if (chunk.done)
          throw new Error("Expected staged content before failure");
        html += decoder.decode(chunk.value);
      }
      if (browserOnly) failure.resolve();
      else failure.reject(new Error("late failure"));
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        html += decoder.decode(chunk.value);
      }
      const doc = fullDocument
        ? new DOMParser().parseFromString(html, "text/html")
        : document;
      const host = fullDocument ? doc.body : doc.createElement("div");
      if (!fullDocument) {
        doc.body.append(host);
        host.innerHTML = html;
      }
      const scope = {};
      for (const script of host.querySelectorAll("script")) {
        // oxlint-disable-next-line typescript-eslint/no-implied-eval
        new Function("document", "globalThis", script.textContent ?? "")(
          doc,
          scope,
        );
      }
      expect(host.querySelectorAll("div[hidden][id]")).toHaveLength(0);
      server = false;
      const errors: Array<{ message: string; source: string }> = [];
      const root = flushSync(() =>
        hydrateRoot(fullDocument ? doc : host, tree, {
          onRecoverableError(error, info) {
            if (!(error instanceof Error)) throw error;
            errors.push({ message: error.message, source: info.source });
          },
        }),
      );
      try {
        await waitForHostTurns();
        expect(host.querySelector("main")?.textContent).toBe(
          nested ? "innernotes" : "notes",
        );
        expect(errors).toEqual(
          browserOnly
            ? []
            : [{ message: "expected server error", source: "server" }],
        );
      } finally {
        flushSync(() => root.unmount());
        if (!fullDocument) host.remove();
      }
    } finally {
      result.abort();
      reader.releaseLock();
    }
  },
);

it.each(["unmount", "replace", "replace-ancestor"] as const)(
  "retires deleted pending Suspense boundaries and cleans up late streamed segments (%s)",
  async (action) => {
    const gate = deferred<void>();
    let ready = false;
    const effect = vi.fn();

    function Child(): FigNode {
      if (!ready) readPromise(gate.promise);
      useBeforePaint(() => {
        effect();
      }, []);
      return h("button", null, "READY");
    }

    const tree = h(
      "section",
      null,
      h(
        "main",
        null,
        h(Suspense, { fallback: h("i", null, "LOADING") }, h(Child)),
        h("em", null, "STAYS"),
      ),
    );

    const result = renderToStream(tree);
    const reader = result.stream.getReader();
    const decoder = new TextDecoder();
    let shell = "";
    try {
      await result.shellReady;
      const first = await reader.read();
      if (first.done) throw new Error("Expected shell chunk");
      shell = decoder.decode(first.value);

      const host = document.createElement("div");
      document.body.append(host);
      host.innerHTML = shell;

      const main = host.querySelector("main")!;
      const startMarker = Array.from(main.childNodes).find(
        (node): node is Comment & { __figRetry?: () => void } =>
          node.nodeType === 8 &&
          (node as Comment).data.startsWith("fig:suspense:pending:"),
      )!;
      const stayingSibling = main.querySelector("em");

      const root = flushSync(() => hydrateRoot(host, tree));
      expect(typeof startMarker.__figRetry).toBe("function");

      try {
        if (action === "unmount") {
          flushSync(() => root.unmount());
          expect(host.querySelector("main")).toBeNull();
          // Stale retry callbacks on detached ancestor subtrees must no-op.
          startMarker.__figRetry?.();
        } else if (action === "replace") {
          flushSync(() =>
            root.render(
              h(
                "section",
                null,
                h(
                  "main",
                  null,
                  h("strong", null, "REPLACEMENT"),
                  h("em", null, "STAYS"),
                ),
              ),
            ),
          );
          expect(startMarker.__figRetry).toBeUndefined();
          expect(main.querySelector("em")).toBe(stayingSibling);
          expect(main.querySelector("i, template")).toBeNull();
        } else {
          flushSync(() =>
            root.render(h("section", null, h("p", null, "REPLACED"))),
          );
          expect(host.querySelector("main")).toBeNull();
          startMarker.__figRetry?.();
        }

        ready = true;
        gate.resolve();
        let tail = "";
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          tail += decoder.decode(chunk.value);
        }
        const transport = document.createElement("div");
        transport.innerHTML = tail;
        document.body.append(transport);
        try {
          const scope = {};
          for (const script of transport.querySelectorAll("script")) {
            // oxlint-disable-next-line typescript-eslint/no-implied-eval
            new Function("document", "globalThis", script.textContent ?? "")(
              document,
              scope,
            );
          }
          await waitForHostTurns();

          expect(transport.querySelector("[id^='s-']")).toBeNull();
          expect(effect).not.toHaveBeenCalled();
          expect(host.textContent).not.toContain("READY");
        } finally {
          transport.remove();
        }
      } finally {
        if (action !== "unmount") flushSync(() => root.unmount());
        host.remove();
      }
    } finally {
      result.abort();
      reader.releaseLock();
    }
  },
);

it("streams, reveals, and hydrates Suspense inside svg without losing SVG namespace", async () => {
  const gate = deferred<void>();
  let ready = false;
  function Badge(): FigNode {
    if (!ready) readPromise(gate.promise);
    return h("g", null, h("circle", { cx: 5, cy: 5, r: 4 }));
  }
  const tree = h(
    "main",
    null,
    h("svg", null, h(Suspense, { fallback: h("g", null) }, h(Badge))),
  );

  const result = renderToStream(tree);
  const reader = result.stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  try {
    await result.shellReady;
    const first = await reader.read();
    if (first.done) throw new Error("Expected shell chunk");
    html += decoder.decode(first.value);

    ready = true;
    gate.resolve();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      html += decoder.decode(chunk.value);
    }

    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = html;
    const scope = {};
    for (const script of host.querySelectorAll("script")) {
      // oxlint-disable-next-line typescript-eslint/no-implied-eval
      new Function("document", "globalThis", script.textContent ?? "")(
        document,
        scope,
      );
    }

    const circle = host.querySelector("svg g circle");
    expect(circle?.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(host.querySelectorAll("[id^='s-']")).toHaveLength(0);
    expect(host.querySelectorAll("svg[aria-hidden]")).toHaveLength(0);

    const errors: Error[] = [];
    const root = flushSync(() =>
      hydrateRoot(host, tree, {
        onRecoverableError(error) {
          if (error instanceof Error) errors.push(error);
        },
      }),
    );
    try {
      await waitForHostTurns();
      expect(errors).toEqual([]);
      expect(host.querySelector("svg g circle")).toBe(circle);
    } finally {
      flushSync(() => root.unmount());
      host.remove();
    }
  } finally {
    result.abort();
    reader.releaseLock();
  }
});

it("resolves MathML annotation-xml HTML integration points on initial client mount", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        h(
          "math",
          null,
          h(
            "annotation-xml",
            { encoding: "text/html" },
            h("span", { id: "annot-html" }, "HTML"),
          ),
          h(
            "annotation-xml",
            { encoding: "application/mathml+xml" },
            h("mi", { id: "annot-math" }, "x"),
          ),
        ),
      ),
    );
    expect(host.querySelector("#annot-html")?.namespaceURI).toBe(
      "http://www.w3.org/1999/xhtml",
    );
    expect(host.querySelector("#annot-math")?.namespaceURI).toBe(
      "http://www.w3.org/1998/Math/MathML",
    );
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
});
