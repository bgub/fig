---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Preserve streamed Suspense insertion context and retire orphaned segments

- Track WHATWG HTML parser insertion context (`table`, `tbody`/`thead`/`tfoot`, `tr`, `colgroup`, `svg`, `math`, MathML text integration points, and SVG/MathML HTML integration points) on server segments so streamed Suspense boundaries and partial segments parse in the right namespace and table insertion mode.
- Close implicit `<tbody>`/`<colgroup>` containers around `<table>`-direct Suspense boundary markers so bare `<tr>`/`<col>` children cannot swallow boundary comments.
- Clean up outer staging wrappers (`<table hidden>`, `<math>`) on reveal, partial fill, and error cleanup, and remove orphaned staged segments without starting view transitions or updating metadata when a pending boundary or placeholder was already removed on the client.
- Clear `__figRetry` hooks when dehydrated Suspense boundaries commit or are removed, and align `fig-dom`'s element namespace resolution with WHATWG SVG/MathML integration points.
