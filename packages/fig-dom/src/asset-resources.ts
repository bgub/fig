import {
  type FigAssetResource,
  type FigAssetResourceList,
  type Props,
} from "@bgub/fig";
import {
  assetResourceFromHostAttributes,
  assetResourceFromHostProps,
  assetResourceHostProps,
  assetResourceKey,
  isFigAssetResource,
  sanitizeUrlAttribute,
} from "@bgub/fig/internal";
import type { AssetResourceOwner } from "@bgub/fig-reconciler";
import { attachSubtree, detachSubtree } from "./attachment.ts";
import { updateBind } from "./bind.ts";
import { eventDescriptorsFromProps } from "./event-descriptor.ts";
import { updateEvents } from "./events.ts";
import {
  createMetadataClaims,
  type MetadataClaims,
  releaseMetadataClaimEntry,
  setMetadataClaim,
} from "./metadata-claims.ts";
import { updateElement } from "./props.ts";
import { elementName, isElementNode, isEmptyPropValue } from "./tree.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

interface PersistentResourceEntry {
  element: Element;
  ready: Promise<void> | null;
}

type MetadataResource = Extract<FigAssetResource, { kind: "title" | "meta" }>;

interface DocumentResources {
  readonly persistent: Map<string, PersistentResourceEntry>;
  readonly metadata: Map<string, MetadataClaims>;
  readonly head: Element;
  discovered: Map<string, Element> | null;
  observer: MutationObserver | null;
}

const registries = new WeakMap<Element, DocumentResources>();
const resourceKeys = new WeakMap<Element, string>();
const headInsertions = new WeakSet<Node>();

export function commitAssetResources(
  previous: FigAssetResourceList | null,
  next: FigAssetResourceList | null,
  owner: AssetResourceOwner,
): void {
  const registry = currentDocumentResources();
  if (registry === null) return;

  const previousByKey = canonicalResources(previous);
  const nextByKey = canonicalResources(next);

  for (const key of previousByKey.keys()) {
    if (!nextByKey.has(key)) {
      const entry = registry.metadata.get(key);
      if (entry !== undefined)
        releaseMetadataClaim(registry, key, entry, owner);
    }
  }

  for (const [key, resource] of nextByKey) {
    if (isMetadataResource(resource)) {
      const existing = previousByKey.has(key)
        ? registry.metadata.get(key)
        : undefined;
      const props = metadataResourceProps(resource);
      if (existing !== undefined)
        setMetadataClaim(existing, owner, props, true);
      else acquireMetadataClaim(registry, resource, props, owner);
    } else if (!previousByKey.has(key)) {
      const element =
        findPersistent(registry, key) ??
        createDeliveryResourceElement(resource);
      registerPersistent(registry, key, element);
      attachDocumentResource(registry, element);
    }
  }
}

// Render only creates a detached candidate. Shared identities and their
// definitions are selected at commit, after retries have settled on props.
export function adoptDocumentResource(
  type: string,
  props: Props,
): Element | null {
  return currentDocumentResources() !== null &&
    assetResourceFromHostProps(type, props) !== null
    ? document.createElement(type)
    : null;
}

export function acquireDocumentResource(
  element: Element,
  props: Props,
  owner: AssetResourceOwner,
): Element {
  const registry = currentDocumentResources();
  if (registry === null) return element;

  const type = elementName(element);
  const hostResource = assetResourceFromHostProps(type, props);
  if (hostResource === null) {
    rejectHoistedDeclassification(element, {});
    return element;
  }
  if (isMetadataResource(hostResource)) {
    return acquireMetadataClaim(registry, hostResource, props, owner, element);
  }

  return acquireHoistedPersistent(
    registry,
    type,
    element,
    props,
    owner,
    assetResourceKey(hostResource),
  );
}

function acquireHoistedPersistent(
  registry: DocumentResources,
  type: string,
  candidate: Element | null,
  props: Props,
  owner: AssetResourceOwner,
  key: string,
): Element {
  const existing = findPersistent(registry, key);
  const resolved = existing ?? candidate ?? document.createElement(type);
  // An existing delivery asset keeps its first live definition, including
  // assets inserted by a payload or another owner while this render suspended.
  if (existing === null) {
    updateElement(resolved, {}, props, { initial: true, assetOwner: owner });
  } else {
    // Adoption still commits client behavior. Keep the live asset attributes,
    // and leave existing behavior alone when this owner declares none.
    const events = eventDescriptorsFromProps(props);
    if (events.length !== 0) updateEvents(existing, events);
    if (!isEmptyPropValue(props.bind)) updateBind(existing, props.bind, owner);
  }
  registerPersistent(registry, key, resolved);
  return attachDocumentResource(registry, resolved);
}

export function releaseDocumentResource(
  element: Element,
  owner: AssetResourceOwner,
): void {
  const registry = currentDocumentResources();
  const key = resourceKeys.get(element);
  if (registry === null || key === undefined) return;

  const metadata = registry.metadata.get(key);
  if (metadata !== undefined) {
    releaseMetadataClaim(registry, key, metadata, owner);
    return;
  }

  releasePersistentResource(registry, element, key);
}

function releasePersistentResource(
  registry: DocumentResources,
  element: Element,
  key: string,
): void {
  // An element displaced by a rekey collision is untracked. Forget it unless
  // another key still references it; persistent browser effects stay live.
  if (registry.persistent.get(key)?.element !== element) {
    for (const entry of registry.persistent.values()) {
      if (entry.element === element) return;
    }
    resourceKeys.delete(element);
  }
}

export function updateHoistedResource(
  element: Element,
  previousProps: Props,
  nextProps: Props,
  owner: AssetResourceOwner,
): Element {
  const type = elementName(element);
  const resource = assetResourceFromHostProps(type, nextProps);

  // Hoisted placement is static fiber state. Never let props that stop
  // classifying mutate either a shared delivery asset or a metadata claim.
  if (resource === null) {
    rejectHoistedDeclassification(element, previousProps);
    return element;
  }

  const registry = currentDocumentResources();
  const previousKey = resourceKeys.get(element);
  const key = assetResourceKey(resource);
  const metadata =
    registry === null || previousKey === undefined
      ? undefined
      : registry.metadata.get(previousKey);

  if (metadata !== undefined) {
    const metadataResource = resource as MetadataResource;
    if (key === previousKey) {
      setMetadataClaim(
        metadata,
        owner,
        metadataClaimProps(metadataResource, nextProps),
        true,
      );
      return metadata.element;
    }

    releaseMetadataClaim(registry!, previousKey!, metadata, owner);
    return acquireMetadataClaim(registry!, metadataResource, nextProps, owner);
  }

  if (registry === null || previousKey === undefined || key === previousKey) {
    updateElement(element, previousProps, nextProps, { assetOwner: owner });
    return element;
  }

  releasePersistentResource(registry, element, previousKey);
  return acquireHoistedPersistent(registry, type, null, nextProps, owner, key);
}

function rejectHoistedDeclassification(
  element: Element,
  previousProps: Props,
): void {
  if (__DEV__) {
    const type = elementName(element);
    const previous = assetResourceFromHostProps(type, previousProps);
    const identity =
      resourceKeys.get(element) ??
      (previous === null ? null : assetResourceKey(previous));
    const label = identity === null ? "" : ` (asset "${identity}")`;
    throw new Error(
      `A hoisted <${type}>${label} cannot update into an ordinary in-tree element. Keep its asset classification stable or replace it with a different Fig element key.`,
    );
  }
}

/**
 * Inserts render-discovered asset resources into the document head. Returns a
 * promise that settles when every newly discovered critical stylesheet loads
 * or errors; hints, scripts, fonts, and non-blocking styles never gate reveal.
 */
export function insertAssetResources(
  resources: readonly FigAssetResource[],
): Promise<void> {
  const registry = currentDocumentResources();
  if (registry === null) return Promise.resolve();

  const gates: Promise<void>[] = [];
  for (const resource of resources) {
    if (!isFigAssetResource(resource) || isMetadataResource(resource)) continue;

    const key = assetResourceKey(resource);
    // A registry entry only counts as present while its element is attached.
    // If external code detached it, create a replacement from this descriptor.
    const existing = findPersistent(registry, key, true);
    const element = existing ?? createDeliveryResourceElement(resource);
    const entry = registerPersistent(registry, key, element);

    if (
      isCriticalStylesheet(resource) &&
      (existing === null ||
        entry.ready !== null ||
        isPendingStylesheetElement(element))
    ) {
      // Newly inserted critical stylesheets and still-loading existing links
      // (e.g. Vite dev CSS links) share one reveal gate until load or error.
      gates.push(
        (entry.ready ??= whenResourceSettled(element).then(() => {
          if (registry.persistent.get(key) === entry) entry.ready = null;
        })),
      );
    }

    if (existing === null) insertDocumentResource(registry, element);
  }

  return gates.length === 0
    ? Promise.resolve()
    : Promise.all(gates).then(() => undefined);
}

function findPersistent(
  registry: DocumentResources,
  key: string,
  attachedOnly?: boolean,
): Element | null {
  const tracked = registry.persistent.get(key)?.element;
  return (
    (tracked && (!attachedOnly || tracked.parentNode === registry.head)
      ? tracked
      : null) ?? findDocumentResource(registry, key)
  );
}

function registerPersistent(
  registry: DocumentResources,
  key: string,
  element: Element,
): PersistentResourceEntry {
  let entry = registry.persistent.get(key);
  if (entry?.element !== element) {
    entry = { element, ready: null };
    registry.persistent.set(key, entry);
    resourceKeys.set(element, key);
  }
  return entry;
}

function currentDocumentResources(): DocumentResources | null {
  if (typeof document === "undefined" || document.head == null) return null;
  const head = document.head;

  let registry = registries.get(head);
  if (registry === undefined) {
    const created: DocumentResources = {
      persistent: new Map(),
      metadata: new Map(),
      head,
      discovered: null,
      observer: null,
    };
    const Observer = document.defaultView?.MutationObserver;
    if (Observer !== undefined) {
      created.observer = new Observer((records) =>
        invalidateDiscovered(created, records),
      );
      created.observer.observe(head, {
        childList: true,
        attributes: true,
        subtree: true,
      });
    }
    registry = created;
    registries.set(head, registry);
  }
  return registry;
}

function canonicalResources(
  resources: FigAssetResourceList | null,
): Map<string, FigAssetResource> {
  const result = new Map<string, FigAssetResource>();
  if (resources === null) return result;

  for (const resource of Array.isArray(resources) ? resources : [resources]) {
    if (!isFigAssetResource(resource)) continue;
    const key = assetResourceKey(resource);
    if (!result.has(key) || isMetadataResource(resource)) {
      result.set(key, resource);
    }
  }
  return result;
}

function acquireMetadataClaim(
  registry: DocumentResources,
  resource: MetadataResource,
  props: Props,
  owner: AssetResourceOwner,
  candidate?: Element,
): Element {
  const key = assetResourceKey(resource);
  const claimProps = metadataClaimProps(resource, props);
  let entry = registry.metadata.get(key);

  if (entry === undefined) {
    const element =
      findDocumentResource(registry, key) ??
      candidate ??
      document.createElement(resource.kind);
    entry = createMetadataClaims(element, resource.kind, owner, claimProps);
    registry.metadata.set(key, entry);
    resourceKeys.set(element, key);
  } else {
    setMetadataClaim(entry, owner, claimProps);
  }

  return attachDocumentResource(registry, entry.element);
}

function releaseMetadataClaim(
  registry: DocumentResources,
  key: string,
  entry: MetadataClaims,
  owner: AssetResourceOwner,
): void {
  if (!releaseMetadataClaimEntry(entry, owner)) return;
  registry.metadata.delete(key);
  resourceKeys.delete(entry.element);
  detachSubtree(entry.element);
  entry.element.parentNode?.removeChild(entry.element);
}

function metadataResourceProps(resource: MetadataResource): Props {
  return resource.kind === "title"
    ? { children: resource.value }
    : {
        charset: resource.charset,
        content: resource.content,
        "data-fig-resource-key": resource.key,
        "http-equiv": resource["http-equiv"],
        name: resource.name,
        property: resource.property,
      };
}

function metadataClaimProps(resource: MetadataResource, props: Props): Props {
  // The resource parser has already read promise-valued title children. Store
  // that resolved value so applying a claim cannot overwrite it with empty
  // text by inspecting the original thenable again during commit.
  return resource.kind === "title"
    ? { ...props, children: resource.value }
    : props;
}

function isMetadataResource(
  resource: FigAssetResource,
): resource is MetadataResource {
  return resource.kind === "title" || resource.kind === "meta";
}

function attachDocumentResource(
  registry: DocumentResources,
  element: Element,
): Element {
  if (element.parentNode !== registry.head) {
    insertDocumentResource(registry, element);
  }
  attachSubtree(element);
  return element;
}

// Stylesheets are grouped by precedence. Bucket order is set by first
// discovery; later members join before the next bucket.
function insertDocumentResource(
  registry: DocumentResources,
  element: Element,
): void {
  headInsertions.add(element);
  const precedence = stylesheetPrecedence(element);
  if (precedence !== null) {
    let foundBucket = false;
    for (
      let child = registry.head.firstChild;
      child !== null;
      child = child.nextSibling
    ) {
      const current = isElementNode(child) ? stylesheetPrecedence(child) : null;
      if (current === precedence) foundBucket = true;
      else if (current !== null && foundBucket) {
        registry.head.insertBefore(element, child);
        return;
      }
    }
  }
  registry.head.appendChild(element);
}

function findDocumentResource(
  registry: DocumentResources,
  key: string,
): Element | null {
  // Drain same-turn external edits before using the index. Fig's own
  // insertions are already keyed in the live registry and need no rescan.
  if (registry.observer === null) registry.discovered = null;
  else invalidateDiscovered(registry, registry.observer.takeRecords());

  if (registry.discovered === null) {
    const discovered = new Map<string, Element>();
    for (
      let child = registry.head.firstChild;
      child !== null;
      child = child.nextSibling
    ) {
      if (isElementNode(child)) {
        const resource = resourceFromElement(child);
        if (resource !== null) {
          const foundKey = assetResourceKey(resource);
          if (!discovered.has(foundKey)) discovered.set(foundKey, child);
        }
      }
    }
    registry.discovered = discovered;
  }
  return registry.discovered.get(key) ?? null;
}

function invalidateDiscovered(
  registry: DocumentResources,
  records: MutationRecord[],
): void {
  for (const record of records) {
    if (record.type === "attributes" || record.removedNodes.length !== 0) {
      registry.discovered = null;
    }
    // Drain every record, even after invalidation, so a later external
    // reinsertion cannot inherit the marker from an earlier Fig insertion.
    for (const node of record.addedNodes) {
      if (!headInsertions.delete(node)) registry.discovered = null;
    }
  }
}

function resourceFromElement(element: Element): FigAssetResource | null {
  return assetResourceFromHostAttributes(elementName(element), (name) =>
    element.getAttribute(name),
  );
}

function stylesheetPrecedence(element: Element): string | null {
  if (elementName(element) !== "link") return null;
  const resource = resourceFromElement(element);
  return resource?.kind === "stylesheet" ? (resource.precedence ?? "") : null;
}

function isCriticalStylesheet(resource: FigAssetResource): boolean {
  return (
    resource.kind === "stylesheet" &&
    resource.blocking !== "none" &&
    (!resource.media ||
      typeof matchMedia !== "function" ||
      matchMedia(resource.media).matches)
  );
}

function isPendingStylesheetElement(element: Element): boolean {
  return (
    "sheet" in element &&
    (element as { sheet: StyleSheet | null }).sheet === null
  );
}

function whenResourceSettled(element: Element): Promise<void> {
  return new Promise<void>((resolve) => {
    const settle = () => {
      element.removeEventListener("load", settle);
      element.removeEventListener("error", settle);
      resolve();
    };
    // Resolve on error too: a failed stylesheet must not block reveal forever.
    element.addEventListener("load", settle);
    element.addEventListener("error", settle);
  });
}

function createDeliveryResourceElement(resource: FigAssetResource): Element {
  const element = document.createElement(
    resource.kind === "script" ? "script" : "link",
  );
  const props = assetResourceHostProps(resource);
  for (const name in props) {
    const value = props[name];
    element.setAttribute(
      name,
      value === true ? "" : sanitizeUrlAttribute(name, value),
    );
  }
  return element;
}
