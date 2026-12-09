import type { Props } from "@bgub/fig";
import type { AssetResourceOwner } from "@bgub/fig-reconciler";
import { updateElement } from "./props.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export class MetadataClaims {
  private readonly byOwner = new Map<AssetResourceOwner, Props>();
  private rendered: Props | null = null;
  private winner: AssetResourceOwner;

  constructor(
    readonly element: Element,
    private readonly resourceKind: "title" | "meta",
    owner: AssetResourceOwner,
    props: Props,
  ) {
    this.winner = owner;
    this.byOwner.set(owner, props);
    this.applyWinner(props);
  }

  acquire(owner: AssetResourceOwner, props: Props): void {
    const isNewOwner = !this.byOwner.has(owner);
    this.byOwner.set(owner, props);
    if (isNewOwner) this.winner = owner;
    if (this.winner === owner) this.applyWinner(props);
  }

  update(owner: AssetResourceOwner, props: Props): void {
    if (!this.byOwner.has(owner)) {
      if (__DEV__) throw new Error("Expected a live metadata claim.");
      return;
    }
    this.byOwner.set(owner, props);
    if (this.winner === owner) this.applyWinner(props);
  }

  release(owner: AssetResourceOwner): "empty" | "retained" {
    if (!this.byOwner.delete(owner)) {
      if (__DEV__) throw new Error("Expected a live metadata claim.");
      return "retained";
    }
    if (this.byOwner.size === 0) return "empty";
    if (this.winner !== owner) return "retained";

    let winner!: AssetResourceOwner;
    let props!: Props;
    for (const [candidate, candidateProps] of this.byOwner) {
      winner = candidate;
      props = candidateProps;
    }
    this.winner = winner;
    this.applyWinner(props);
    return "retained";
  }

  private applyWinner(props: Props): void {
    updateElement(this.element, this.rendered ?? {}, props, {
      assetOwner: this.winner,
    });
    if (this.resourceKind === "title") {
      this.element.textContent = String(props.children ?? "");
    }
    this.rendered = props;
  }
}
