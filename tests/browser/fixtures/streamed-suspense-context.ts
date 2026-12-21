import { createElement as h, readPromise, Suspense } from "@bgub/fig";
import { renderToDocumentStream } from "@bgub/fig-server";

export async function renderStreamedContextDocument(): Promise<string> {
  let resolve!: (value: string) => void;
  const gate = new Promise<string>((r) => {
    resolve = r;
  });

  function TableBody() {
    return h(
      "tbody",
      { id: "resolved-tbody" },
      h("tr", null, h("td", null, `body:${readPromise(gate)}`)),
    );
  }
  function BareRow() {
    return h(
      "tr",
      { id: "resolved-bare-tr" },
      h("td", null, `bare:${readPromise(gate)}`),
    );
  }
  function PartialRow() {
    return h(
      "tr",
      { id: "resolved-partial-tr" },
      h("td", null, `partial:${readPromise(gate)}`),
    );
  }
  function PartialTableBody() {
    return h(
      "tbody",
      { id: "resolved-partial-tbody" },
      h("tr", null, h("td", null, `partial-tbody:${readPromise(gate)}`)),
    );
  }
  function TableRow() {
    return h(
      "tr",
      { id: "resolved-tr" },
      h("td", null, `row:${readPromise(gate)}`),
    );
  }
  function TableCell() {
    return h("td", { id: "resolved-td" }, `cell:${readPromise(gate)}`);
  }
  function TableCol() {
    readPromise(gate);
    return h("col", { id: "resolved-col", span: 2 });
  }
  function SvgContent() {
    readPromise(gate);
    return h(
      "g",
      { id: "resolved-svg-g" },
      h("circle", { id: "resolved-circle", cx: 5, cy: 5, r: 4 }),
    );
  }
  function MathContent() {
    return h("mi", { id: "resolved-mi" }, readPromise(gate));
  }
  function MtextContent() {
    return [
      h("span", { id: "resolved-mtext-span" }, readPromise(gate)),
      h("mglyph", { id: "resolved-mglyph", alt: "g" }),
    ];
  }

  const result = renderToDocumentStream(
    h(
      "html",
      null,
      h("head"),
      h(
        "body",
        null,
        h(
          "table",
          { id: "t-direct" },
          h(
            Suspense,
            {
              fallback: h(
                "tbody",
                null,
                h("tr", null, h("td", null, "loading-body")),
              ),
            },
            h(TableBody),
          ),
          h(
            "tbody",
            { id: "after-tbody" },
            h("tr", null, h("td", null, "after")),
          ),
        ),
        h(
          "table",
          { id: "t-bare" },
          h("tr", { id: "before-bare-tr" }, h("td", null, "before")),
          h(
            Suspense,
            { fallback: h("tr", null, h("td", null, "loading-bare")) },
            h(BareRow),
          ),
          h(
            "tbody",
            { id: "after-bare-tbody" },
            h("tr", null, h("td", null, "after-bare")),
          ),
        ),
        h(
          "div",
          { id: "partial-table-host" },
          h(
            Suspense,
            { fallback: h("p", null, "loading-partial-table") },
            h("table", null, h("tbody", null, h(PartialRow))),
          ),
        ),
        h(
          "div",
          { id: "partial-direct-table-host" },
          h(
            Suspense,
            { fallback: h("p", null, "loading-partial-direct") },
            h(
              "table",
              { id: "partial-direct-table" },
              h("tr", { id: "partial-before-tr" }, h("td", null, "before")),
              h(PartialTableBody),
            ),
          ),
        ),
        h(
          "table",
          { id: "t-parts" },
          h(
            "colgroup",
            null,
            h(Suspense, { fallback: h("col", { span: 1 }) }, h(TableCol)),
          ),
          h(
            "tbody",
            null,
            h(
              Suspense,
              { fallback: h("tr", null, h("td", null, "loading-row")) },
              h(TableRow),
            ),
            h(
              "tr",
              { id: "host-tr" },
              h(
                Suspense,
                { fallback: h("td", null, "loading-cell") },
                h(TableCell),
              ),
            ),
          ),
        ),
        h(
          "svg",
          { id: "svg-host" },
          h(Suspense, { fallback: h("g", null) }, h(SvgContent)),
        ),
        h(
          "math",
          { id: "math-host" },
          h(
            "mrow",
            null,
            h(Suspense, { fallback: h("mn", null, "0") }, h(MathContent)),
          ),
          h(
            "mtext",
            { id: "mtext-host" },
            h(
              Suspense,
              { fallback: h("span", null, "loading") },
              h(MtextContent),
            ),
          ),
        ),
      ),
    ),
  );
  await result.shellReady;
  resolve("Ready");

  const reader = result.stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    html += decoder.decode(chunk.value);
  }
  return html;
}
