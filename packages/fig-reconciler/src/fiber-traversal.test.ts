import { describe, expect, it } from "vitest";
import {
  walkFiberForest,
  walkFiberForestPostOrder,
  walkFiberSubtree,
  walkFiberSubtreePostOrder,
} from "./fiber-traversal.ts";

interface Node {
  child: Node | null;
  name: string;
  sibling: Node | null;
}

function node(name: string, child: Node | null = null): Node {
  return { child, name, sibling: null };
}

describe("fiber traversal", () => {
  it("walks a forest in depth-first order", () => {
    const nested = node("nested");
    const first = node("first", nested);
    const second = node("second");
    first.sibling = second;
    const visited: string[] = [];

    walkFiberForest(first, (current) => {
      visited.push(current.name);
    });

    expect(visited).toEqual(["first", "nested", "second"]);
  });

  it("keeps subtree walks inside the root", () => {
    const child = node("child");
    const root = node("root", child);
    root.sibling = node("outside");
    const visited: string[] = [];

    walkFiberSubtree(root, (current) => {
      visited.push(current.name);
    });

    expect(visited).toEqual(["root", "child"]);
  });

  it("prunes children when the visitor returns false", () => {
    const root = node("root", node("child"));
    const visited: string[] = [];

    walkFiberSubtree(root, (current) => {
      visited.push(current.name);
      return false;
    });

    expect(visited).toEqual(["root"]);
  });

  it("walks a forest post-order (children first, left-to-right siblings)", () => {
    const a1 = node("a1");
    const a2 = node("a2");
    a1.sibling = a2;
    const a = node("a", a1);
    const b1 = node("b1");
    const b = node("b", b1);
    a.sibling = b;
    const visited: string[] = [];

    walkFiberForestPostOrder(
      a,
      () => true,
      (current) => visited.push(current.name),
    );

    expect(visited).toEqual(["a1", "a2", "a", "b1", "b"]);
  });

  it("keeps post-order subtree walks inside the root and prunes skipped branches", () => {
    const leaf = node("leaf");
    const skipped = node("skipped", leaf);
    const kept = node("kept");
    skipped.sibling = kept;
    const root = node("root", skipped);
    root.sibling = node("outside");
    const visited: string[] = [];

    walkFiberSubtreePostOrder(
      root,
      (current) => current.name !== "skipped",
      (current) => visited.push(current.name),
    );

    expect(visited).toEqual(["skipped", "kept", "root"]);
  });
});
