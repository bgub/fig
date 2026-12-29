import {
  Assets,
  createElement,
  type FigClientReference,
  type FigElement,
  type FigNode,
  type Props,
} from "./element.ts";
import { isThenable, readThenable } from "./thenables.ts";

const PreventAssetResourceHoistSymbol = Symbol.for(
  "fig.prevent-asset-resource-hoist",
);
type PreventAssetResourceHostProps = Props & {
  [PreventAssetResourceHoistSymbol]?: true;
};

/** Describes asset resource blocking. */
export type AssetResourceBlocking = "reveal" | "none";
/** Describes cross origin. */
export type CrossOrigin = "anonymous" | "use-credentials" | "";
/** Describes fetch priority. */
export type FetchPriority = "high" | "low" | "auto";
/** Describes asset resource destination. */
export type AssetResourceDestination = "head" | "stream";

/** Describes Fig asset resource. */
export type FigAssetResource =
  | StylesheetResource
  | PreloadResource
  | ModulePreloadResource
  | ScriptResource
  | PreconnectResource
  | TitleResource
  | MetaResource;

interface ResourceBase {
  key?: string;
}

/** Describes stylesheet resource. */
export interface StylesheetResource extends ResourceBase {
  blocking?: AssetResourceBlocking;
  crossorigin?: CrossOrigin;
  href: string;
  kind: "stylesheet";
  media?: string;
  precedence?: string;
}

/** Describes preload resource. */
export interface PreloadResource extends ResourceBase {
  as: string;
  crossorigin?: CrossOrigin;
  fetchpriority?: FetchPriority;
  href?: string;
  imagesizes?: string;
  imagesrcset?: string;
  kind: "preload";
  referrerpolicy?: string;
  type?: string;
}

/** Describes module preload resource. */
export interface ModulePreloadResource extends ResourceBase {
  crossorigin?: CrossOrigin;
  fetchpriority?: FetchPriority;
  href: string;
  kind: "modulepreload";
}

/** Describes script resource. */
export interface ScriptResource extends ResourceBase {
  async?: boolean;
  crossorigin?: CrossOrigin;
  defer?: boolean;
  kind: "script";
  module?: boolean;
  src: string;
}

/** Describes preconnect resource. */
export interface PreconnectResource extends ResourceBase {
  crossorigin?: CrossOrigin;
  href: string;
  kind: "preconnect";
}

/** Describes title resource. */
export interface TitleResource extends ResourceBase {
  kind: "title";
  value: string;
}

interface MetaResourceBase extends ResourceBase {
  kind: "meta";
}

type DistributiveOmit<Value, Key extends PropertyKey> = Value extends unknown
  ? Omit<Value, Key>
  : never;

/** Describes meta resource. */
export type MetaResource =
  | (MetaResourceBase & {
      charset: string;
      content?: never;
      "http-equiv"?: never;
      name?: never;
      property?: never;
    })
  | (MetaResourceBase & {
      charset?: never;
      content: string;
      "http-equiv"?: never;
      name: string;
      property?: never;
    })
  | (MetaResourceBase & {
      charset?: never;
      content: string;
      "http-equiv"?: never;
      name?: never;
      property: string;
    })
  | (MetaResourceBase & {
      charset?: never;
      content: string;
      "http-equiv": string;
      name?: never;
      property?: never;
    });

/** Describes meta resource options. */
export type MetaResourceOptions = DistributiveOmit<MetaResource, "kind">;

/** Describes Fig asset resource list. */
export type FigAssetResourceList =
  | FigAssetResource
  | readonly FigAssetResource[];

// Asset resources a client reference contributes when it renders. Eager for
// hand-written lists; a thunk for bundler-manifest resolution that may not be
// available until serialization time, or that maps paths differently per build.
/** Describes client reference assets. */
export type ClientReferenceAssets =
  | FigAssetResourceList
  | (() => FigAssetResourceList);

/** Describes assets props. */
export interface AssetsProps {
  assets: FigAssetResourceList;
  children?: FigNode;
}

/** Assets. */
export function assets(
  value: FigAssetResourceList,
  children?: FigNode,
): FigElement<AssetsProps> {
  return createElement(Assets, { assets: value }, children);
}

/** Stylesheet. */
export function stylesheet(
  href: string,
  options: Omit<StylesheetResource, "href" | "kind"> = {},
): StylesheetResource {
  return { ...options, href, kind: "stylesheet" };
}

/** Preload. */
export function preload(
  href: string,
  as: string,
  options: Omit<PreloadResource, "as" | "href" | "kind"> = {},
): PreloadResource {
  return {
    ...options,
    as,
    href,
    imagesrcset: as === "image" ? options.imagesrcset || undefined : undefined,
    kind: "preload",
  };
}

/** Modulepreload. */
export function modulepreload(
  href: string,
  options: Omit<ModulePreloadResource, "href" | "kind"> = {},
): ModulePreloadResource {
  return { ...options, href, kind: "modulepreload" };
}

/** Script. */
export function script(
  src: string,
  options: Omit<ScriptResource, "kind" | "src"> = {},
): ScriptResource {
  return { ...options, kind: "script", src };
}

/** Font. */
export function font(
  href: string,
  type: string,
  options: Pick<PreloadResource, "key" | "crossorigin" | "fetchpriority"> = {},
): PreloadResource {
  return preload(href, "font", {
    ...options,
    crossorigin: options.crossorigin ?? "anonymous",
    type,
  });
}

/** Preconnect. */
export function preconnect(
  href: string,
  options: Omit<PreconnectResource, "href" | "kind"> = {},
): PreconnectResource {
  return { ...options, href, kind: "preconnect" };
}

/** Title. */
export function title(value: string): TitleResource {
  return { kind: "title", value };
}

/** Meta. */
export function meta(options: MetaResourceOptions): MetaResource {
  return { ...options, kind: "meta" };
}

const resourceKinds: readonly FigAssetResource["kind"][] = [
  "stylesheet",
  "preload",
  "modulepreload",
  "script",
  "preconnect",
  "title",
  "meta",
];

/** Checks whether Fig asset resource. */
export function isFigAssetResource(value: unknown): value is FigAssetResource {
  if (typeof value !== "object" || value === null || !("kind" in value)) {
    return false;
  }

  return resourceKinds.includes(value.kind as FigAssetResource["kind"]);
}

/** Client reference assets. */
export function clientReferenceAssets(
  reference: FigClientReference,
): readonly FigAssetResource[] {
  const value = reference.assets;
  if (value === undefined) return [];

  // Resolved on each call rather than memoized: a lazy resolver may read a
  // manifest that is not loaded until serialization, and a consumer that wants
  // to cache can do so against the stable reference identity.
  const list = typeof value === "function" ? value() : value;
  if (isFigAssetResource(list)) return [list];
  // A thunk that yields nothing (e.g. a missing manifest entry) normalizes to an
  // empty list rather than leaking a non-array through the readonly contract.
  return Array.isArray(list) ? list : [];
}

// The attributes that can identify a <meta>. A valid one has exactly one.
const metaIdentityNames = [
  "charset",
  "name",
  "property",
  "http-equiv",
] as const;

/** Asset resource key. */
export function assetResourceKey(resource: FigAssetResource): string {
  // A document carries a single <title>; collapse every title to one key even
  // when an author supplies an explicit key, so the singleton invariant cannot
  // be bypassed into emitting multiple <title> elements (invalid HTML).
  if (resource.kind === "title") return "title";

  if (resource.key !== undefined) return `${resource.kind}:${resource.key}`;

  if (resource.kind === "meta") {
    let name: (typeof metaIdentityNames)[number] = "http-equiv";
    for (name of metaIdentityNames) if (resource[name] !== undefined) break;
    return `meta:${name}:${resource[name]}`;
  }
  if (resource.kind === "preload") {
    return `preload:${resource.as}:${
      resource.imagesrcset
        ? `${resource.imagesrcset}\n${resource.imagesizes ?? ""}`
        : (resource.href ?? "")
    }`;
  }
  return `${resource.kind}:${resource.kind === "script" ? resource.src : resource.href}`;
}

/** Asset resource destination. */
export function assetResourceDestination(
  resource: FigAssetResource,
): AssetResourceDestination {
  return resource.kind === "title" || resource.kind === "meta"
    ? "head"
    : "stream";
}

const lowerCaseNames = /* @__PURE__ */ new Map<string, string>();

/**
 * An element or attribute name in lower case. toLowerCase makes a new string
 * each time, and browsers handle a string that they have seen before faster.
 */
export function lowerCaseName(name: string): string {
  let lower = lowerCaseNames.get(name);
  if (lower === undefined) {
    lower = name.toLowerCase();
    if (lower === name) lower = name;
    // Names can come from user content on a server.
    if (lowerCaseNames.size < 512) lowerCaseNames.set(name, lower);
  }
  return lower;
}

/** Whether elements with this tag can declare an asset. Most elements can't. */
export function isAssetHost(type: string): boolean {
  switch (lowerCaseName(type)) {
    case "link":
    case "meta":
    case "script":
    case "title":
      return true;
    default:
      return false;
  }
}

/** Asset resource from host props. */
export function assetResourceFromHostProps(
  type: string,
  props: Props,
): FigAssetResource | null {
  if (
    (props as PreventAssetResourceHostProps)[
      PreventAssetResourceHoistSymbol
    ] === true
  ) {
    return null;
  }
  return assetResourceFromHostValues(
    type,
    (name) => props[name],
    props.children,
    true,
  );
}

/** Prevent asset resource hoist. */
export function preventAssetResourceHoist<P extends Props>(props: P): P {
  Object.defineProperty(props, PreventAssetResourceHoistSymbol, {
    enumerable: true,
    value: true,
  });
  return props;
}

/** Asset resource from host attributes. */
export function assetResourceFromHostAttributes(
  type: string,
  getAttribute: (name: string) => unknown,
): FigAssetResource | null {
  return assetResourceFromHostValues(type, getAttribute, undefined, false);
}

const resourceKeyAttribute = "data-fig-resource-key";

/** Describes asset resource host props. */
export type AssetResourceHostProps = Record<string, string | true>;

// Canonical host props for hoisted asset-resource elements, shared by the
// server's registry writer and the client's head insertion so the two renders
// cannot drift. `true` marks a boolean attribute (bare on the server,
// empty-string in the DOM). Server-only attributes (id, nonce) stay with the
// server writer; title/meta are written by their own paths.
/** Asset resource host props. */
export function assetResourceHostProps(
  resource: FigAssetResource,
  props: AssetResourceHostProps = {},
): AssetResourceHostProps {
  if (resource.kind === "title" || resource.kind === "meta") return props;

  const set = (name: string, value: string | undefined): void => {
    if (value !== undefined) props[name] = value;
  };
  if (resource.kind === "script") {
    props.src = resource.src;
    if (resource.module === true) props.type = "module";
    set(resourceKeyAttribute, resource.key);
    // Hoisted scripts default to async, but an explicit defer opts into
    // ordered execution and must not be overridden (async wins over defer in
    // browsers).
    if (resource.async ?? resource.defer !== true) props.async = true;
    if (resource.defer === true) props.defer = true;
    set("crossorigin", resource.crossorigin);
    return props;
  }

  // Each kind declares only some of these, so the rest are undefined. Only a
  // preload may replace its href with an image source set.
  const link: Partial<
    Omit<StylesheetResource, "kind"> & Omit<PreloadResource, "kind">
  > = resource;
  const imagesrcset =
    (resource.kind === "preload" && resource.imagesrcset) || undefined;
  props.rel = resource.kind;
  if (imagesrcset === undefined) set("href", link.href);
  set("as", link.as);
  set(resourceKeyAttribute, link.key);
  set("data-precedence", link.precedence);
  set("media", link.media);
  set("type", link.type);
  set("crossorigin", link.crossorigin);
  set("fetchpriority", link.fetchpriority);
  set("imagesrcset", imagesrcset);
  set("imagesizes", link.imagesizes);
  set("referrerpolicy", link.referrerpolicy);
  return props;
}

/** Asset resource from host values. */
export function assetResourceFromHostValues(
  type: string,
  prop: (name: string) => unknown,
  children?: FigNode,
  requireAsyncScript = false,
): FigAssetResource | null {
  let resource: FigAssetResource | null;
  switch (type.toLowerCase()) {
    case "title":
      if (readProp(prop, "itemprop") !== undefined) return null;
      resource = { kind: "title", value: textResourceValue(children) };
      break;
    case "meta":
      if (readProp(prop, "itemprop") !== undefined) return null;
      resource = metaResourceFromHost(prop);
      break;
    case "link":
      resource = linkResourceFromHost(prop);
      break;
    case "script": {
      const src = readProp(prop, "src");
      // A raw script keeps native placement and execution semantics unless the
      // author explicitly marks it async. Explicit script() descriptors remain
      // the opt-in path for hoisted defer, module, or synchronous scripts.
      const async = hasBooleanAttribute(prop("async"));
      if (src === undefined || (requireAsyncScript && !async)) return null;
      resource = {
        async,
        crossorigin: readCrossorigin(prop),
        defer: hasBooleanAttribute(prop("defer")),
        kind: "script",
        module: prop("type") === "module",
        src,
      };
      break;
    }
    default:
      return null;
  }

  if (resource === null) return null;
  const key = readProp(prop, resourceKeyAttribute);
  return key === undefined ? resource : { ...resource, key };
}

function metaResourceFromHost(
  prop: (name: string) => unknown,
): MetaResource | null {
  let identity: string | undefined;
  let value: string | undefined;
  let ambiguous = false;
  for (const name of metaIdentityNames) {
    const candidate = readProp(prop, name);
    if (candidate === undefined) continue;
    ambiguous = identity !== undefined;
    identity = name;
    value = candidate;
  }
  if (identity === undefined || ambiguous) return null;

  const resource: Record<string, string> = { kind: "meta", [identity]: value! };
  if (identity !== "charset") {
    const content = readProp(prop, "content");
    if (content === undefined) return null;
    resource.content = content;
  }
  return resource as unknown as MetaResource;
}

function hasBooleanAttribute(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

function linkResourceFromHost(
  prop: (name: string) => unknown,
): FigAssetResource | null {
  const rel = readProp(prop, "rel")?.toLowerCase();
  const href = readProp(prop, "href");
  if (rel === undefined || readProp(prop, "itemprop") !== undefined) {
    return null;
  }

  if (rel === "preload") {
    const as = readProp(prop, "as");
    const imagesrcset =
      as === "image" ? readProp(prop, "imagesrcset") || undefined : undefined;
    if (as === undefined || (href === undefined && imagesrcset === undefined)) {
      return null;
    }
    return {
      as,
      crossorigin: readCrossorigin(prop),
      fetchpriority: readFetchpriority(prop),
      href,
      imagesizes: imagesrcset && readProp(prop, "imagesizes"),
      imagesrcset,
      kind: rel,
      referrerpolicy: readProp(prop, "referrerpolicy"),
      type: readProp(prop, "type"),
    };
  }

  if (href === undefined) return null;

  switch (rel) {
    case "stylesheet":
      return {
        blocking: prop("blocking") === "none" ? "none" : undefined,
        crossorigin: readCrossorigin(prop),
        href,
        kind: rel,
        media: readProp(prop, "media"),
        // Hoisted elements serialize the canonical data-precedence attribute;
        // host-rendered <link precedence> keeps the author-facing prop name.
        precedence:
          readProp(prop, "precedence") ?? readProp(prop, "data-precedence"),
      };
    case "modulepreload":
      return {
        crossorigin: readCrossorigin(prop),
        fetchpriority: readFetchpriority(prop),
        href,
        kind: rel,
      };
    case "preconnect":
      return { crossorigin: readCrossorigin(prop), href, kind: rel };
    default:
      return null;
  }
}

function readProp(
  prop: (name: string) => unknown,
  name: string,
): string | undefined {
  const value = prop(name);
  if (!hasBooleanAttribute(value)) return undefined;
  if (
    typeof value === "object" ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    throw new Error(
      "Resource host props must be serializable during server render.",
    );
  }
  return String(value as string | number | bigint | true);
}

function readCrossorigin(
  prop: (name: string) => unknown,
): CrossOrigin | undefined {
  const value = readProp(prop, "crossorigin");
  return value === "anonymous" || value === "use-credentials" || value === ""
    ? value
    : undefined;
}

function readFetchpriority(
  prop: (name: string) => unknown,
): FetchPriority | undefined {
  const value = readProp(prop, "fetchpriority");
  return value === "high" || value === "low" || value === "auto"
    ? value
    : undefined;
}

function textResourceValue(node: FigNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textResourceValue).join("");
  if (isThenable(node)) return textResourceValue(readThenable(node));

  throw new Error("<title> can only contain text during server render.");
}
