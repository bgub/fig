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

/** An asset that rendered content declared. */
export interface DeclaredAsset {
  /** Whether an earlier declaration already delivered it. */
  delivered: boolean;
  resource: FigAssetResource;
}

export function undeliveredAssets(
  declared: readonly DeclaredAsset[],
): SerializedAssetResource[] {
  return declared
    .filter(({ delivered }) => !delivered)
    .map(({ resource }) => serializeAssetResource(resource));
}

/** Owns request-wide delivery-asset dedupe. */
export class PayloadAssets {
  private readonly emittedKeys = new Set<string>();

  constructor(
    private readonly resolveClientReference?: ResolveClientReferenceAssets,
  ) {}

  append(value: unknown, output: DeclaredAsset[]): void {
    if (isFigAssetResource(value)) {
      this.appendResource(value, output);
      return;
    }
    if (!Array.isArray(value)) return;
    for (const resource of value) {
      if (isFigAssetResource(resource)) this.appendResource(resource, output);
    }
  }

  /** Undefined if the reference declares none. */
  serializeClientReference(
    reference: FigClientReference,
  ): SerializedAssetResource[] | undefined {
    const declared = clientReferenceAssets(reference);
    const resolved = this.resolveClientReference?.({ id: reference.id });
    const output: DeclaredAsset[] = [];
    this.append(declared, output);
    this.append(resolved, output);
    return output.length > 0 ? undeliveredAssets(output) : undefined;
  }

  private appendResource(
    resource: FigAssetResource,
    output: DeclaredAsset[],
  ): void {
    // Delivery assets are request-global and persistent, so the first
    // definition wins. Metadata remains owner-scoped and may repeat.
    let delivered = false;
    if (assetResourceDestination(resource) === "stream") {
      const key = assetResourceKey(resource);
      delivered = this.emittedKeys.has(key);
      this.emittedKeys.add(key);
    }
    output.push({ delivered, resource });
  }
}

export function serializeAssetResource(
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
