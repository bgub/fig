import type {
  FigAssetResource,
  FigAssetResourceList,
  FigClientReference,
} from "@bgub/fig";
import {
  assetResourceDestination,
  assetResourceKey,
  clientReferenceAssets,
  isFigAssetResource,
  type SerializedAssetResource,
} from "@bgub/fig/internal";

type ResolveClientReferenceAssets = (metadata: {
  id: string;
}) => FigAssetResourceList;

/** Owns request-wide delivery-asset dedupe and wire lowering. */
export class PayloadAssets {
  private readonly emittedKeys = new Set<string>();

  constructor(
    private readonly resolveClientReference?: ResolveClientReferenceAssets,
  ) {}

  /** Returns whether the value holds any resource, already emitted or not. */
  append(value: unknown, output: SerializedAssetResource[]): boolean {
    let found = false;
    for (const resource of Array.isArray(value) ? value : [value]) {
      if (!isFigAssetResource(resource)) continue;
      found = true;
      this.appendResource(resource, output);
    }
    return found;
  }

  /** Undefined if the reference declares none. */
  serializeClientReference(
    reference: FigClientReference,
  ): SerializedAssetResource[] | undefined {
    const declared = clientReferenceAssets(reference);
    const resolved = this.resolveClientReference?.({ id: reference.id });
    const serialized: SerializedAssetResource[] = [];
    const hasDeclared = this.append(declared, serialized);
    const hasResolved = this.append(resolved, serialized);
    return hasDeclared || hasResolved ? serialized : undefined;
  }

  private appendResource(
    resource: FigAssetResource,
    output: SerializedAssetResource[],
  ): void {
    // Delivery assets are request-global and persistent, so the first
    // definition wins. Metadata remains owner-scoped and may repeat.
    if (assetResourceDestination(resource) === "stream") {
      const key = assetResourceKey(resource);
      if (this.emittedKeys.has(key)) return;
      this.emittedKeys.add(key);
    }
    output.push(serializeAssetResource(resource));
  }
}

function serializeAssetResource(
  resource: FigAssetResource,
): SerializedAssetResource {
  // Delivery assets intentionally omit author-supplied `key` and dedupe by
  // concrete URL. JSON omits the optional fields that remain undefined.
  switch (resource.kind) {
    case "stylesheet":
      return {
        href: resource.href,
        kind: resource.kind,
        crossorigin: resource.crossorigin,
        media: resource.media,
        precedence: resource.precedence,
      };
    case "preload":
      return {
        as: resource.as,
        kind: resource.kind,
        crossorigin: resource.crossorigin,
        fetchpriority: resource.fetchpriority,
        href: resource.href,
        imagesizes: resource.imagesizes,
        imagesrcset: resource.imagesrcset,
        referrerpolicy: resource.referrerpolicy,
        type: resource.type,
      };
    case "modulepreload":
      return {
        href: resource.href,
        kind: resource.kind,
        crossorigin: resource.crossorigin,
        fetchpriority: resource.fetchpriority,
      };
    case "script":
      return {
        kind: resource.kind,
        src: resource.src,
        async: resource.async,
        crossorigin: resource.crossorigin,
        defer: resource.defer,
        module: resource.module,
      };
    case "preconnect":
      return {
        href: resource.href,
        kind: resource.kind,
        crossorigin: resource.crossorigin,
      };
    case "title":
      return { kind: resource.kind, value: resource.value };
    case "meta":
      return {
        kind: resource.kind,
        charset: resource.charset,
        content: resource.content,
        "http-equiv": resource["http-equiv"],
        key: resource.key,
        name: resource.name,
        property: resource.property,
      };
  }
}
