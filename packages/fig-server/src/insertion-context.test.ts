import {
  createElement as h,
  readPromise,
  Suspense,
  type FigNode,
} from "@bgub/fig";
import { describe, expect, it } from "vitest";
import { renderToStream } from "./index.ts";
import { readStream } from "./test-utils.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function streamAfterShell(
  build: (gate: Promise<string>) => FigNode,
  resolveWith = "Ready",
): Promise<string> {
  const gate = deferred<string>();
  const result = renderToStream(build(gate.promise));
  await result.shellReady;
  gate.resolve(resolveWith);
  return readStream(result.stream);
}

describe("streamed Suspense insertion context", () => {
  it("stages table, tbody/thead/tfoot, tr, and colgroup boundaries in matching table containers", async () => {
    const tableHtml = await streamAfterShell((gate) => {
      function Body() {
        return h(
          "tbody",
          null,
          h("tr", null, h("td", null, readPromise(gate))),
        );
      }
      return h(
        "table",
        null,
        h(
          Suspense,
          {
            fallback: h("tbody", null, h("tr", null, h("td", null, "Loading"))),
          },
          h(Body),
        ),
      );
    });
    expect(tableHtml).toContain(
      '</tbody></colgroup><!--fig:suspense:pending:0--><template id="b-0"></template><tbody><tr><td>Loading</td></tr></tbody></tbody></colgroup><!--/fig:suspense-->',
    );
    expect(tableHtml).toContain(
      '<table hidden id="s-0"></tbody></colgroup><template id="p-1"></template></table>',
    );
    expect(tableHtml).toContain(
      '<table hidden id="s-1"><tbody><tr><td>Ready</td></tr></tbody></table>',
    );

    for (const sectionTag of ["tbody", "thead", "tfoot"] as const) {
      const sectionHtml = await streamAfterShell((gate) => {
        function Row() {
          return h("tr", null, h("td", null, readPromise(gate)));
        }
        return h(
          "table",
          null,
          h(
            sectionTag,
            null,
            h(
              Suspense,
              { fallback: h("tr", null, h("td", null, "Loading")) },
              h(Row),
            ),
          ),
        );
      });
      expect(sectionHtml).toContain(
        '<table hidden data-fig-hydration-skip=""><tbody id="s-0"><template id="p-1"></template></tbody></table>',
      );
      expect(sectionHtml).toContain(
        '<table hidden data-fig-hydration-skip=""><tbody id="s-1"><tr><td>Ready</td></tr></tbody></table>',
      );
    }

    const rowHtml = await streamAfterShell((gate) => {
      function Cell() {
        return h("td", null, readPromise(gate));
      }
      return h(
        "table",
        null,
        h(
          "tbody",
          null,
          h(
            "tr",
            null,
            h(Suspense, { fallback: h("td", null, "Loading") }, h(Cell)),
          ),
        ),
      );
    });
    expect(rowHtml).toContain(
      '<table hidden data-fig-hydration-skip=""><tr id="s-0"><template id="p-1"></template></tr></table>',
    );
    expect(rowHtml).toContain(
      '<table hidden data-fig-hydration-skip=""><tr id="s-1"><td>Ready</td></tr></table>',
    );

    const colgroupHtml = await streamAfterShell((gate) => {
      function Col() {
        readPromise(gate);
        return h("col", { span: 2 });
      }
      return h(
        "table",
        null,
        h(
          "colgroup",
          null,
          h(Suspense, { fallback: h("col", { span: 1 }) }, h(Col)),
        ),
      );
    });
    expect(colgroupHtml).toContain(
      '<table hidden data-fig-hydration-skip=""><colgroup id="s-0"><template id="p-1"></template></colgroup></table>',
    );
    expect(colgroupHtml).toContain(
      '<table hidden data-fig-hydration-skip=""><colgroup id="s-1"><col span="2"></colgroup></table>',
    );
  });

  it("stages partial segments inside nested table hosts with their own insertion context", async () => {
    const html = await streamAfterShell((gate) => {
      function SlowRow() {
        return h("tr", null, h("td", null, readPromise(gate)));
      }
      return h(
        "div",
        null,
        h(
          Suspense,
          { fallback: h("p", null, "Loading") },
          h("table", null, h("tbody", null, h(SlowRow))),
        ),
      );
    });

    expect(html).toContain(
      '<div hidden id="s-0"><table><tbody><template id="p-1"></template></tbody></table></div>',
    );
    expect(html).toContain(
      '<table hidden data-fig-hydration-skip=""><tbody id="s-1"><tr><td>Ready</td></tr></tbody></table>',
    );
  });

  it("stages SVG, MathML, and WHATWG integration-point boundaries in matching containers", async () => {
    const svgHtml = await streamAfterShell((gate) => {
      function Shape() {
        readPromise(gate);
        return h("g", null, h("title", null, "Icon"), h("circle", { r: 4 }));
      }
      return h(
        "svg",
        null,
        h("g", null, h(Suspense, { fallback: h("g", null) }, h(Shape))),
      );
    });
    expect(svgHtml).toContain(
      '<svg aria-hidden="true" style="display:none" id="s-0"><template id="p-1"></template></svg>',
    );
    expect(svgHtml).toContain(
      '<svg aria-hidden="true" style="display:none" id="s-1"><g><title>Icon</title><circle r="4"></circle></g></svg>',
    );

    for (const integrationTag of ["foreignObject", "desc", "title"] as const) {
      const html = await streamAfterShell((gate) => {
        function Label() {
          return h("span", null, readPromise(gate));
        }
        return h(
          "svg",
          null,
          h(
            integrationTag,
            null,
            h(Suspense, { fallback: h("span", null, "Loading") }, h(Label)),
          ),
        );
      });
      expect(html).toContain('<div hidden id="s-1"><span>Ready</span></div>');
    }

    const mathHtml = await streamAfterShell((gate) => {
      function Term() {
        return h("mi", null, readPromise(gate));
      }
      return h(
        "math",
        null,
        h("mrow", null, h(Suspense, { fallback: h("mn", null, "0") }, h(Term))),
      );
    });
    expect(mathHtml).toContain(
      '<math aria-hidden="true" style="display:none" id="s-0"><template id="p-1"></template></math>',
    );
    expect(mathHtml).toContain(
      '<math aria-hidden="true" style="display:none" id="s-1"><mi>Ready</mi></math>',
    );

    const mtextHtml = await streamAfterShell((gate) => {
      function Mixed() {
        return [
          h("span", null, readPromise(gate)),
          h("mglyph", { alt: "glyph" }),
        ];
      }
      return h(
        "math",
        null,
        h(
          "mtext",
          null,
          h(Suspense, { fallback: h("span", null, "Loading") }, h(Mixed)),
        ),
      );
    });
    expect(mtextHtml).toContain(
      '<math aria-hidden="true" style="display:none" data-fig-hydration-skip=""><mtext id="s-0"><template id="p-1"></template></mtext></math>',
    );
    expect(mtextHtml).toContain(
      '<math aria-hidden="true" style="display:none" data-fig-hydration-skip=""><mtext id="s-1"><span>Ready</span><mglyph alt="glyph"></mglyph></mtext></math>',
    );

    const mglyphHtml = await streamAfterShell((gate) => {
      function Inner() {
        return h("mrow", null, h("mi", null, readPromise(gate)));
      }
      return h(
        "math",
        null,
        h(
          "mtext",
          null,
          h(
            "mglyph",
            null,
            h(Suspense, { fallback: h("mn", null, "0") }, h(Inner)),
          ),
        ),
      );
    });
    expect(mglyphHtml).toContain(
      '<math aria-hidden="true" style="display:none" id="s-1"><mrow><mi>Ready</mi></mrow></math>',
    );

    const htmlAnnotation = await streamAfterShell((gate) => {
      function Note() {
        return h("span", null, readPromise(gate));
      }
      return h(
        "math",
        null,
        h(
          "annotation-xml",
          { encoding: "text/html" },
          h(Suspense, { fallback: h("span", null, "Loading") }, h(Note)),
        ),
      );
    });
    expect(htmlAnnotation).toContain(
      '<div hidden id="s-1"><span>Ready</span></div>',
    );

    const mathAnnotation = await streamAfterShell((gate) => {
      function Term() {
        return h("mi", null, readPromise(gate));
      }
      return h(
        "math",
        null,
        h(
          "annotation-xml",
          { encoding: "application/mathml+xml" },
          h(Suspense, { fallback: h("mn", null, "0") }, h(Term)),
        ),
      );
    });
    expect(mathAnnotation).toContain(
      '<math aria-hidden="true" style="display:none" id="s-1"><mi>Ready</mi></math>',
    );
  });
});
