interface TreeNode<Node> {
  child: Node | null;
  sibling: Node | null;
}

export function walkFiberForest<Node extends TreeNode<Node>>(
  node: Node | null,
  visitor: (node: Node) => boolean | void,
): void {
  walkFiberTree(node, true, visitor);
}

export function walkFiberSubtree<Node extends TreeNode<Node>>(
  node: Node,
  visitor: (node: Node) => boolean | void,
): void {
  walkFiberTree(node, false, visitor);
}

// The explicit sibling stack bounds a subtree walk even when a detached
// deletion still points at kept siblings through its old fiber links.
function walkFiberTree<Node extends TreeNode<Node>>(
  node: Node | null,
  includeRootSiblings: boolean,
  visitor: (node: Node) => boolean | void,
): void {
  let stack: Node[] | null = null;
  let cursor = node;

  while (cursor !== null) {
    const shouldDescend = visitor(cursor) !== false && cursor.child !== null;
    const sibling =
      includeRootSiblings || cursor !== node ? cursor.sibling : null;

    if (shouldDescend) {
      if (sibling !== null) (stack ??= []).push(sibling);
      cursor = cursor.child!;
    } else if (sibling !== null) {
      cursor = sibling;
    } else {
      cursor = stack !== null && stack.length > 0 ? stack.pop()! : null;
    }
  }
}
