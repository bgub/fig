import type { Rolldown } from "tsdown";

/**
 * Properties that only the reconciler's own objects have, such as fibers and
 * roots. Minifiers rename variables but not properties, so the production build
 * gives these short names. This saves about 3% of an app's Fig code.
 *
 * Only list a name that no package which gets objects from the reconciler uses
 * and no public type mentions; scripts/release/shorten-properties.test.mts
 * checks both. The most used ones come first: 50 get a name of one letter.
 */
export const reconcilerProperties = [
  "flags",
  "alternate",
  "attempt",
  "memoizedState",
  "sibling",
  "stateNode",
  "lanes",
  "subtreeFlags",
  "renderLanes",
  "committedProps",
  "boundaryState",
  "hydrationScope",
  "childLanes",
  "readers",
  "commitIndex",
  "nextHydratableInstance",
  "pendingLanes",
  "attemptId",
  "deletions",
  "interleaved",
  "contextMask",
  "suspendedLanes",
  "hiddenUpdate",
  "memoizedProps",
  "pendingCapture",
  "queuedHooks",
  "retryLanes",
  "dehydratedBoundaries",
  "hydratingRawText",
  "retries",
  "baseQueue",
  "clearContainerBeforeCommit",
  "hiddenUpdates",
  "hydrationParent",
  "contextValues",
  "hiddenPrimaryChild",
  "hydratingPortal",
  "reactiveCallback",
  "suspendedDataReads",
  "contextStack",
  "entangledLanes",
  "hiddenStates",
  "hydrationInitialElement",
  "pingedLanes",
  "primaryChild",
  "transitionLanes",
  "uncaughtErrorInfo",
  "coalescedReadyLanes",
  "committedCaughtErrors",
  "entanglements",
  "expiredLanes",
  "keyed",
  "memoizedValue",
  "pendingReactiveEffects",
  "readThrough",
  "savedResults",
  "steps",
  "callbackPriority",
  "committedSubscribe",
  "consecutiveStoreRetries",
  "didReport",
  "dispatch",
  "expirationTimes",
  "furthest",
  "nextClientId",
  "parkedOffscreen",
  "rebuildSteps",
  "recoverableErrors",
  "stores",
  "suspendedThenables",
  "changedContextMask",
  "fullChildren",
  "runner",
  "unkeyed",
  "attachedSuspenseRetries",
  "baseState",
  "contexts",
  "hydrationCursor",
  "idPath",
  "renderCheckpoint",
  "retired",
  "retrySuppressed",
  "revealed",
  "wasPending",
  "hadPrevious",
  "hiddenByAttempt",
  "previousHooks",
];

// Without x and y, which view transitions measure.
const letters = "abcdefghijklmnopqrstuvwzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const shortNames = new Map(
  reconcilerProperties.map((name, index) => [
    name,
    letters[index % letters.length] +
      "_".repeat(Math.floor(index / letters.length)),
  ]),
);
const taken = new Set(shortNames.values());

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export function shortenProperties(): Rolldown.Plugin {
  return {
    name: "shorten-properties",
    renderChunk(code, chunk, _options, { magicString }) {
      if (chunk.fileName.endsWith(".d.ts")) return null;
      if (magicString === undefined)
        throw new Error("Enable experimental.nativeMagicString.");

      function visit(node: Node): void {
        // It could be the key of a property that got a short name.
        const text =
          node.type === "TemplateElement"
            ? (node.value as { cooked: string }).cooked
            : node.type === "Literal" && node.value;
        if (shortNames.has(text as string))
          throw new Error(
            `Cannot shorten "${String(text)}", which is also a string.`,
          );
        if (node.type === "MemberExpression" && node.computed === false)
          rename(node.property as Node);
        if (
          (node.type === "Property" ||
            node.type === "PropertyDefinition" ||
            node.type === "MethodDefinition") &&
          node.computed === false
        )
          rename(node.key as Node, node.shorthand === true);

        for (const key in node) {
          const value = node[key];
          for (const child of Array.isArray(value) ? value : [value])
            if (typeof child?.type === "string") visit(child as Node);
        }
      }

      function rename(key: Node, shorthand = false): void {
        const current = (key.name ?? key.value) as string;
        if (taken.has(current))
          throw new Error(
            `"${current}" is the short name of another property.`,
          );
        const name = shortNames.get(key.name as string);
        if (name === undefined) return;
        if (shorthand) magicString!.appendLeft(key.start, `${name}: `);
        else magicString!.update(key.start, key.end, name);
      }

      visit(this.parse(code) as unknown as Node);
      return { code: magicString };
    },
  };
}
