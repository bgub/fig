import { createElement as h, type FigNode } from "@bgub/fig";
import { hydrateRoot } from "@bgub/fig-dom";
import { renderToHtml } from "@bgub/fig-server";

const text = "one\r\ntwo\rthree";
const image = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
const cases: Record<string, FigNode> = {
  "iframe srcdoc": h("iframe", { srcdoc: "one\ntwo" }),
  "iframe srcdoc with carriage returns": h("iframe", { srcdoc: text }),
  "iframe src": h("iframe", { src: "data:text/html,x" }),
  object: h("object", { data: "data:text/html,x", type: "text/html" }),
  embed: h("embed", { src: "data:text/html,x", type: "text/html" }),
  img: h("img", { alt: "", src: image }),
  "img srcset with carriage returns": h("img", {
    alt: "",
    srcset: `${image} 1x,\r\n${image} 2x`,
  }),
  "text with carriage returns": h("p", { title: text }, text),
  "pre that starts with a carriage return": h("pre", null, "\r\none"),
};

async function hydrate(name: string) {
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = await renderToHtml(cases[name]);
  const element = container.firstElementChild!;
  // The server HTML's own load must finish first, however long it takes.
  if (!["P", "PRE"].includes(element.tagName))
    await new Promise((resolve) =>
      element.addEventListener("load", resolve, { once: true }),
    );
  const errors: string[] = [];
  let loads = 0;
  let writes = 0;
  element.addEventListener("load", () => loads++);
  const observer = new MutationObserver((records) => {
    writes += records.length;
  });
  observer.observe(container, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  hydrateRoot(container, cases[name], {
    onRecoverableError: (error) => errors.push(String(error)),
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  return {
    errors,
    loads,
    sameElement: container.firstElementChild === element,
    writes,
  };
}

declare global {
  interface Window {
    hydrationLoads: { hydrate: typeof hydrate; names: string[] };
  }
}
window.hydrationLoads = { hydrate, names: Object.keys(cases) };
