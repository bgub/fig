---
packages:
  "@bgub/fig-dom":
    type: patch
  "@bgub/fig-server":
    type: patch
---

## Embedded content loading twice

- Fix `iframe`, `object`, `embed`, `img` and `video` elements in server HTML loading a second time when they hydrated. Hydration no longer writes attributes that already have the right value.

## Windows line breaks in server-rendered text

- Fix a hydration mismatch, and a full client render, when text contained a carriage return (`\r\n`), as text submitted from a `<textarea>` does. Browsers turn a raw carriage return in HTML into a line feed, so the server now escapes it.
