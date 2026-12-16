import type { Props } from "@bgub/fig";
import type { AssetResourceOwner } from "@bgub/fig-reconciler";
import { updateElement } from "./props.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export interface MetadataClaims {
  readonly byOwner: Map<AssetResourceOwner, Props>;
  readonly element: Element;
  readonly kind: "title" | "meta";
  rendered: Props;
  winner: AssetResourceOwner;
}

export function createMetadataClaims(
  element: Element,
  kind: "title" | "meta",
  owner: AssetResourceOwner,
  props: Props,
): MetadataClaims {
  const claims: MetadataClaims = {
    byOwner: new Map(),
    element,
    kind,
    rendered: {},
    winner: owner,
  };
  setMetadataClaim(claims, owner, props);
  return claims;
}

export function setMetadataClaim(
  claims: MetadataClaims,
  owner: AssetResourceOwner,
  props: Props,
  update?: boolean,
): void {
  const known = claims.byOwner.has(owner);
  if (update && !known) {
    if (__DEV__) throw new Error("Expected a live metadata claim.");
    return;
  }
  claims.byOwner.set(owner, props);
  if (!known) claims.winner = owner;
  if (claims.winner === owner) applyWinner(claims, props);
}

/** Returns true when the last owner was released and the element can be removed. */
export function releaseMetadataClaimEntry(
  claims: MetadataClaims,
  owner: AssetResourceOwner,
): boolean {
  if (!claims.byOwner.delete(owner)) {
    if (__DEV__) throw new Error("Expected a live metadata claim.");
    return false;
  }
  if (claims.byOwner.size === 0) return true;
  if (claims.winner === owner) {
    let props!: Props;
    for ([claims.winner, props] of claims.byOwner);
    applyWinner(claims, props);
  }
  return false;
}

function applyWinner(claims: MetadataClaims, props: Props): void {
  updateElement(claims.element, claims.rendered, props, {
    assetOwner: claims.winner,
  });
  if (claims.kind === "title") {
    claims.element.textContent = String(props.children ?? "");
  }
  claims.rendered = props;
}
