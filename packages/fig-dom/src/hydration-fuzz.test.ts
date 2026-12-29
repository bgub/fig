// @vitest-environment happy-dom
import {
  createElement as h,
  type FigNode,
  Fragment,
  type Props,
  Suspense,
} from "@bgub/fig";
import { renderToHtml } from "@bgub/fig-server";
import { afterEach, describe, expect, it } from "vitest";
import { createRoot, flushSync, hydrateRoot, on } from "./index.ts";
import { waitForHostTurns } from "./test-utils.ts";

// Random trees that hydrate and then update have to end up with the same DOM as
// ones that mount on the client.

type Random = () => number;

function randomFrom(seed: number): Random {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function pick<T>(random: Random, values: readonly T[]): T {
  return values[Math.floor(random() * values.length)];
}

const texts: FigNode[] = ["a", "b", "", "hello", "x<y", 1, 0, null, false];
const Pass = ({ children }: { children?: FigNode }) => children;

function randomNode(random: Random, depth: number): FigNode {
  if (depth === 0 || random() < 0.4) return pick(random, texts);
  const children = Array.from({ length: Math.floor(random() * 4) }, () =>
    randomNode(random, depth - 1),
  );
  const kind = pick(random, ["pass", "list", "fragment", "suspense", "raw"]);
  if (random() < 0.5) {
    const props: Props = {};
    if (random() < 0.4) props.title = `t${pick(random, [0, 1, 2])}`;
    if (random() < 0.2) props.mix = on("click", () => {});
    return h(pick(random, ["div", "span"]), props, ...children);
  }
  if (kind === "pass") return h(Pass, null, ...children);
  if (kind === "list") return [children];
  if (kind === "fragment") return h(Fragment, null, ...children);
  if (kind === "suspense")
    return h(Suspense, { fallback: "wait" }, ...children);
  return h(pick(random, ["style", "textarea"]), null, pick(random, ["", "a"]));
}

const randomTree = (random: Random) =>
  h("main", null, randomNode(random, 4), randomNode(random, 3));
const skipped = '<i data-fig-hydration-skip=""></i>';
const html = (element: Element) =>
  element.innerHTML.replaceAll(/<!--.*?-->/g, "").replaceAll(skipped, "");

// Adds nodes that hydration has to leave alone.
function addSkipped(container: Element, random: Random): void {
  for (const element of container.querySelectorAll("main, div, span")) {
    const nodes = [...element.childNodes];
    if (random() < 0.5) element.insertAdjacentHTML("afterbegin", skipped);
    if (random() < 0.5) element.insertAdjacentHTML("beforeend", skipped);
    const node = pick(random, nodes);
    if (node instanceof Element && random() < 0.5)
      node.insertAdjacentHTML("afterend", skipped);
  }
}

// Makes the server's HTML different from what the client renders.
function change(container: Element, random: Random): void {
  const nodes = [...container.querySelectorAll("*")]
    .flatMap((element) => [element, ...element.childNodes])
    .filter((node) => node.nodeType !== 8);
  const node = pick(random, nodes);
  pick(random, [
    () => node.remove(),
    () => node.after(document.createElement("b")),
    () => node.after("extra"),
    () => node.replaceWith(document.createElement("em")),
  ])();
}

async function hydrateAndUpdate(
  seed: number,
  prepare?: (container: Element, random: Random) => void,
): Promise<number> {
  const random = randomFrom(seed);
  const [first, ...rest] = Array.from({ length: 4 }, () => randomTree(random));
  const hydrated = document.createElement("div");
  const mounted = document.createElement("div");
  document.body.append(hydrated, mounted);
  hydrated.innerHTML = await renderToHtml(first);
  prepare?.(hydrated, random);
  const kept = hydrated.querySelectorAll("i");

  let errors = 0;
  const server = flushSync(() =>
    hydrateRoot(hydrated, first, {
      onRecoverableError() {
        errors += 1;
      },
    }),
  );
  const client = createRoot(mounted);
  flushSync(() => client.render(first));
  await waitForHostTurns(6);
  expect(html(hydrated), `seed ${seed}`).toBe(html(mounted));
  if (errors === 0)
    for (const node of kept)
      expect(node.isConnected, `seed ${seed}`).toBe(true);

  for (const tree of [...rest, first, rest[1]]) {
    flushSync(() => server.render(tree));
    flushSync(() => client.render(tree));
    expect(html(hydrated), `seed ${seed}`).toBe(html(mounted));
  }
  flushSync(() => server.unmount());
  flushSync(() => client.unmount());
  return errors;
}

afterEach(() => document.body.replaceChildren());

describe("random hydration", () => {
  it("matches a client render", async () => {
    for (let seed = 0; seed < 300; seed += 1)
      expect(await hydrateAndUpdate(seed), `seed ${seed}`).toBe(0);
  });

  it("leaves nodes alone that it skips", async () => {
    for (let seed = 0; seed < 300; seed += 1)
      expect(await hydrateAndUpdate(seed, addSkipped), `seed ${seed}`).toBe(0);
  });

  it("recovers from different server HTML", async () => {
    let recovered = 0;
    for (let seed = 0; seed < 300; seed += 1)
      if ((await hydrateAndUpdate(seed, change)) > 0) recovered += 1;
    expect(recovered).toBeGreaterThan(100);
  });
});
