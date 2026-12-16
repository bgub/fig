import type { DataResourceKeyInput } from "@bgub/fig";
import {
  createPayloadGraphEncodeContext,
  encodePayloadValueWithGraph,
} from "@bgub/fig/internal";

export function encodePayloadKey(value: unknown): DataResourceKeyInput {
  const graph = createPayloadGraphEncodeContext();
  graph.sortKeys = true;
  return encodePayloadValueWithGraph(value, graph) as DataResourceKeyInput;
}
