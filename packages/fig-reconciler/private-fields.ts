import { Rolldown } from "tsdown";

// The scheduler, renderer, and optional planner share private objects across
// chunks. Assign the same names in all three, independent of build order.
// Only include storage owned entirely by this package. Keep the fields used
// by the queue inspection test and all public protocols unchanged.
const fields = `
  flags subtreeFlags stateNode alternate sibling tag return memoizedProps
  committedProps assetResourceOwner boundaryState contextMask hiddenPrimaryChild
  renderCheckpoint deletions childLanes lanes effects slot attempt commitIndex
  readers reads queuedHooks retries retryLanes readThrough baseQueue baseState
  transitionLanes committedSubscribe controller live pendingLanes expiredLanes
  entanglements entangledLanes pingedLanes suspendedLanes expirationTimes
  renderLanes hydrationScope dehydratedBoundaries nextHydratableInstance
  hydrationParent clearContainerBeforeCommit hydrationInitialElement
  coalescedReadyLanes suspendedThenables suspendedDataReads pendingReactiveEffects
  reactiveCallback callbackPriority pendingCapture attachedSuspenseRetries
  uncaughtErrorInfo committedCaughtErrors hiddenStates recoverableErrors
  contextValues contextStack parkedOffscreen wip nextClientId memoizedValue
  retrySuppressed wasPending didReport hadPrevious idPath expirationTime
  dehydrated keyed unkeyed stores
`
  .trim()
  .split(/\s+/);

// x and y belong to the public transition measurement protocol.
const alphabet = "abcdefghijklmnopqrstuvwzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const aliases = new Map(
  fields.map((field, index) => [
    field,
    alphabet[index] ?? "_" + index.toString(36),
  ]),
);
const reserved = new Set(aliases.values());

interface PropertyKeyNode {
  type: string;
  name?: string;
  value?: unknown;
  start: number;
  end: number;
}

export function compactFields(): Rolldown.Plugin {
  return {
    name: "fig-reconciler-private-fields",
    renderChunk(code, chunk) {
      const declaration = chunk.fileName.endsWith(".d.ts");
      const output = new Rolldown.RolldownMagicString(code);
      function visit(value: unknown): void {
        if (value === null || typeof value !== "object") return;
        const node = value as {
          type: string;
          key?: PropertyKeyNode;
          property?: PropertyKeyNode;
          computed?: boolean;
          shorthand?: boolean;
        };
        const key = node.type === "MemberExpression" ? node.property : node.key;
        if (key) {
          const name =
            key.type === "Identifier" && !node.computed ? key.name : key.value;
          if (typeof name === "string") {
            const alias = aliases.get(name);
            if (
              reserved.has(name) ||
              (alias && (declaration || key.type !== "Identifier"))
            ) {
              throw new Error(
                `Reserved reconciler field "${name}" in ${chunk.fileName}`,
              );
            }
            if (alias)
              output.overwrite(
                key.start,
                key.end,
                node.shorthand ? alias + ":" + name : alias,
              );
          }
        }
        for (const child of Object.values(value)) visit(child);
      }
      visit(this.parse(code, { lang: declaration ? "dts" : "js" }));
      return declaration ? null : output;
    },
  };
}
