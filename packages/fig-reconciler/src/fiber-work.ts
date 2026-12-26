export const NoFlags = 0;

// Render emits transient work on individual fibers. Completion folds the
// subset in SubtreeVisibleFlags into subtreeFlags, and commit interprets the
// resulting tree summary in host order.
export const PlacementFlag = 1 << 0;
export const UpdateFlag = 1 << 1;
export const HydrationFlag = 1 << 2;
export const TextContentFlag = 1 << 3;
export const VisibilityFlag = 1 << 5;
export const DeletionFlag = 1 << 7;
export const ReactiveEffectFlag = 1 << 9;
export const BeforeLayoutEffectFlag = 1 << 16;
export const BeforePaintEffectFlag = 1 << 17;
export const EffectFlag =
  ReactiveEffectFlag | BeforeLayoutEffectFlag | BeforePaintEffectFlag;
export const ExternalStoreFlag = 1 << 11;
// An Assets fiber owes its renderer a committed descriptor-list diff. Asset
// work is sparse-indexed and out-of-band, so it never enters subtreeFlags.
export const AssetFlag = 1 << 14;

// The fiber reused its committed children without cloning; render skips the
// subtree and commit walks must not consume already-committed state below it.
export const AdoptedFlag = 1 << 4;
// A host fiber assembled its children at complete-time, so placement inserts
// the whole subtree once instead of placing each child independently.
export const AssembledFlag = 1 << 6;
// Membership in the root's sparse commit index. Recording is idempotent, and
// rollback clears this bit from every discarded index entry.
export const CommitIndexedFlag = 1 << 8;
// This render already propagated changed providers through the subtree.
export const ContextPropagationFlag = 1 << 10;
// Static capabilities survive commits and bailouts. A subtree capability is
// a durable fact about tree shape, unlike transient work owed by this commit.
export const ViewTransitionStaticFlag = 1 << 12;
// The host resolved this fiber to an out-of-band instance. Placement is fixed
// for the fiber's lifetime and survives updates without reclassifying props.
export const HoistedStaticFlag = 1 << 13;
// The host resolved this fiber to a persistent singleton instance. Placement
// acquires the existing instance instead of inserting it, and deletion
// releases its managed contents without removing the singleton itself.
export const SingletonStaticFlag = 1 << 15;
// A dehydrated Suspense boundary (or a subtree containing one). Durable across
// commits and bailouts so post-commit boundary collection prunes completely
// once hydration finishes.
export const DehydratedStaticFlag = 1 << 18;
// A Portal fiber (or a subtree containing one). Durable across commits and
// bailouts so preassembled placement and deletion skip portal scans when none
// exist.
export const PortalStaticFlag = 1 << 19;
// A fiber with live hook instances or external store subscriptions (or a
// subtree containing one). Durable across commits and bailouts so commit and
// teardown skip hook walks on pure state/host subtrees.
export const LiveHookStaticFlag = 1 << 20;
// A fiber that read data resources (or must release previous dependencies on
// commit). Sparse-indexed, so it never enters subtreeFlags.
export const DataDependencyFlag = 1 << 21;
// A declarative Assets owner or hoisted instance needs separate release
// when an enclosing host node is removed as a unit.
export const OutOfBandStaticFlag = 1 << 22;

// A temporary fiber: its alternate is the node's permanent fiber, which takes
// over its content at commit. Bubbles, so settling finds every one of them.
export const WorkFiberFlag = 1 << 23;

// child links only the children this render visited. The rest of the permanent
// fiber's list is unchanged and in the same places.
export const PartialChildrenFlag = 1 << 24;

// A list long enough that finding its children with work is worth remembering.
export const WideChildrenStaticFlag = 1 << 25;
// This render found its partial children without reading the whole list.
export const TrackedChildrenFlag = 1 << 26;

// This fiber comes from a paused render and has not been checked yet.
export const PausedFlag = 1 << 27;
// The fiber skipped its own render, whatever happened below it.
export const BailoutFlag = 1 << 28;
// This boundary caught in this render. Bubbles, because a resumed render tries
// the boundary's content again rather than keeping a fallback for it.
export const CapturedFlag = 1 << 29;

export type Flag = number;

export const MutationMask =
  PlacementFlag | UpdateFlag | HydrationFlag | TextContentFlag | VisibilityFlag;
export const HostUpdateMask = UpdateFlag | TextContentFlag;

// These marks never enter subtreeFlags. Host updates are found through the
// sparse commit index; cache and traversal marks are not descendant work.
const SubtreeMaskedFlags =
  AssetFlag |
  DataDependencyFlag |
  HostUpdateMask |
  HoistedStaticFlag |
  SingletonStaticFlag |
  PartialChildrenFlag |
  WideChildrenStaticFlag |
  TrackedChildrenFlag |
  PausedFlag |
  BailoutFlag;
// Static facts survive commits and bailouts so adopted and deleted subtrees
// remain searchable without rebuilding their summaries.
export const StaticFlagsMask =
  ViewTransitionStaticFlag |
  HoistedStaticFlag |
  SingletonStaticFlag |
  DehydratedStaticFlag |
  PortalStaticFlag |
  LiveHookStaticFlag |
  OutOfBandStaticFlag |
  WideChildrenStaticFlag;

export function childSubtreeFlags(node: {
  flags: Flag;
  subtreeFlags: Flag;
}): Flag {
  return (node.flags & ~SubtreeMaskedFlags) | node.subtreeFlags;
}

export function clearTransientFlags(node: {
  flags: Flag;
  subtreeFlags: Flag;
}): void {
  node.flags &= StaticFlagsMask;
  node.subtreeFlags &= StaticFlagsMask;
}
