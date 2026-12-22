import type { AssetResourceOwner } from "@bgub/fig-reconciler";
import { expect, it } from "vitest";
import { releaseMetadataClaimEntry } from "./metadata-claims.ts";
import { FakeElement } from "./test-utils.ts";

it("throws when releasing an owner without a live metadata claim", () => {
  const owner = {} as AssetResourceOwner;
  const claims = {
    byOwner: new Map([[owner, {}]]),
    element: new FakeElement("meta") as unknown as Element,
    kind: "meta" as const,
    rendered: {},
    winner: owner,
  };

  expect(() =>
    releaseMetadataClaimEntry(claims, {} as AssetResourceOwner),
  ).toThrow("Expected a live metadata claim.");
});
