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

export function walkFiberForestPostOrder<Node extends TreeNode<Node>>(
  node: Node | null,
  shouldDescend: (node: Node) => boolean,
  visitor: (node: Node) => void,
): void {
  walkFiberTreePostOrder(node, true, shouldDescend, visitor);
}

export function walkFiberSubtreePostOrder<Node extends TreeNode<Node>>(
  node: Node,
  shouldDescend: (node: Node) => boolean,
  visitor: (node: Node) => void,
): void {
  walkFiberTreePostOrder(node, false, shouldDescend, visitor);
}

function walkFiberTreePostOrder<Node extends TreeNode<Node>>(
  node: Node | null,
  includeRootSiblings: boolean,
  shouldDescend: (node: Node) => boolean,
  visitor: (node: Node) => void,
): void {
  const parents: Node[] = [];
  let cursor = node;

  while (cursor !== null) {
    if (cursor.child !== null && shouldDescend(cursor)) {
      parents.push(cursor);
      cursor = cursor.child;
      continue;
    }

    for (;;) {
      visitor(cursor);
      const sibling =
        includeRootSiblings || cursor !== node ? cursor.sibling : null;
      if (sibling !== null) {
        cursor = sibling;
        break;
      }
      const parent = parents.pop();
      if (parent === undefined) return;
      cursor = parent;
    }
  }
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
    } else {
      cursor = sibling ?? stack?.pop() ?? null;
    }
  }
}
