import {
  assets,
  useBeforePaint,
  useState,
  createElement,
  type FigAssetResource,
  type FigNode,
} from "@bgub/fig";
import {
  assetResourceDestination,
  assetResourceFromHostValues,
  preventAssetResourceHoist,
} from "@bgub/fig/internal";
import {
  appendUniqueUserTags,
  DEV_STYLES_ATTR,
  getAssetCrossOrigin,
  getScriptPreloadAttrs,
  resolveManifestCssLink,
  type AnyRouteMatch,
  type AnyRouter,
  escapeHtml,
  type Manifest,
  type RouterManagedTag,
} from "@tanstack/router-core";

import { isServer } from "@tanstack/router-core/isServer";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

interface RouteAssets {
  resources: FigAssetResource[];
  links: RouterManagedTag[];
  headScripts: RouterManagedTag[];
  scripts: RouterManagedTag[];
}

interface CachedRouteAssets {
  manifest: Manifest | undefined;
  router: AnyRouter;
  value: RouteAssets;
}

let routeAssetsCache: WeakMap<AnyRouteMatch, CachedRouteAssets> | undefined;

const inlineCssHydrationAttribute = "data-tsr-inline-css";
const emptyList: readonly never[] = [];

export function collectRouteAssets(
  router: AnyRouter,
  match: AnyRouteMatch,
  manifest: Manifest | undefined,
): RouteAssets {
  return (isServer ?? router.isServer)
    ? collectCachedRouteAssets(router, match, manifest)
    : collectUncachedRouteAssets(router, match, manifest);
}

const collectCachedRouteAssets =
  (isServer ?? true)
    ? function collectCachedRouteAssets(
        router: AnyRouter,
        match: AnyRouteMatch,
        manifest: Manifest | undefined,
      ): RouteAssets {
        const cached = routeAssetsCache?.get(match);
        if (cached?.router === router && cached.manifest === manifest) {
          return cached.value;
        }
        const value = collectUncachedRouteAssets(router, match, manifest);
        (routeAssetsCache ??= new WeakMap()).set(match, {
          manifest,
          router,
          value,
        });
        return value;
      }
    : (undefined as never);

function collectUncachedRouteAssets(
  router: AnyRouter,
  match: AnyRouteMatch,
  manifest: Manifest | undefined,
): RouteAssets {
  const nonce = router.options.ssr?.nonce;
  const resources: FigAssetResource[] = [];
  const links: RouterManagedTag[] = [];
  const headScripts: RouterManagedTag[] = [];
  const scripts: RouterManagedTag[] = [];
  const manifestRoute = manifest?.routes[match.routeId];

  for (const link of match.links ?? emptyList) {
    if (link !== undefined) {
      collectTag({ tag: "link", attrs: { ...link, nonce } }, resources, links);
    }
  }

  if (manifestRoute !== undefined) {
    const stylesheetCrossOrigin = getAssetCrossOrigin(
      router.options.assetCrossOrigin,
      "stylesheet",
    );
    for (const link of manifestRoute.css ?? emptyList) {
      const resolved = resolveManifestCssLink(link);
      collectTag(
        {
          tag: "link",
          attrs: {
            rel: "stylesheet",
            ...resolved,
            crossOrigin: stylesheetCrossOrigin ?? resolved.crossOrigin,
            nonce,
            suppressHydrationWarning: true,
          },
        },
        resources,
        links,
      );
    }

    for (const link of manifestRoute.preloads ?? emptyList) {
      // Strip Router Core 1.172+'s default fetchPriority: "low" so manifest script
      // preloads deduplicate cleanly against route- and component-authored preloads.
      collectTag(
        {
          tag: "link",
          attrs: {
            ...getScriptPreloadAttrs(
              manifest,
              link,
              router.options.assetCrossOrigin,
            ),
            fetchPriority: undefined,
            nonce,
          },
        },
        resources,
        links,
      );
    }
  }

  collectScripts(match.headScripts, nonce, resources, headScripts);
  collectScripts(match.scripts, nonce, resources, scripts);

  for (const script of manifestRoute?.scripts ?? emptyList) {
    collectTag(
      {
        tag: "script",
        attrs: { ...script.attrs, nonce },
        children: script.children,
      },
      resources,
      scripts,
    );
  }

  return { resources, links, headScripts, scripts };
}

function stringField(value: object, key: string): string | undefined {
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : undefined;
}

export function collectRouterHeadTags(
  router: AnyRouter,
  matches: AnyRouteMatch[],
  manifest: Manifest | undefined,
): RouterManagedTag[] {
  const nonce = router.options.ssr?.nonce;
  const metaTags: RouterManagedTag[] = [];
  const seenMeta = new Set<string>();
  let selectedTitle: RouterManagedTag | undefined;

  for (let matchIndex = matches.length - 1; matchIndex >= 0; matchIndex -= 1) {
    const routeMeta = matches[matchIndex].meta ?? emptyList;
    for (let metaIndex = routeMeta.length - 1; metaIndex >= 0; metaIndex -= 1) {
      const value = routeMeta[metaIndex];
      if (value === undefined) continue;
      const title = stringField(value, "title");
      if (title !== undefined) {
        selectedTitle ??= { tag: "title", children: title };
        continue;
      }
      if ("script:ld+json" in value) {
        try {
          metaTags.push({
            tag: "script",
            attrs: { type: "application/ld+json" },
            children: escapeHtml(JSON.stringify(value["script:ld+json"])),
          });
        } catch {
          // Invalid JSON-LD is omitted, matching TanStack Router's adapters.
        }
        continue;
      }
      const identity =
        stringField(value, "name") ?? stringField(value, "property");
      if (identity !== undefined) {
        if (seenMeta.has(identity)) continue;
        seenMeta.add(identity);
      }
      metaTags.push({ tag: "meta", attrs: { ...value, nonce } });
    }
  }
  if (selectedTitle !== undefined) metaTags.push(selectedTitle);
  if (nonce !== undefined) {
    metaTags.push({
      tag: "meta",
      attrs: { content: nonce, property: "csp-nonce" },
    });
  }
  metaTags.reverse();

  const links: RouterManagedTag[] = [];
  const styles: RouterManagedTag[] = [];
  const headScripts: RouterManagedTag[] = [];
  for (const match of matches) {
    const routeAssets = collectRouteAssets(router, match, manifest);
    links.push(...routeAssets.links);
    headScripts.push(...routeAssets.headScripts);
    for (const style of match.styles ?? emptyList) {
      if (style === undefined) continue;
      const { children, ...attrs } = style;
      styles.push({
        tag: "style",
        attrs: { ...attrs, nonce },
        children: children as string | undefined,
      });
    }
  }

  const tags: RouterManagedTag[] = [];
  appendUniqueUserTags(tags, metaTags);
  appendUniqueUserTags(tags, links);
  if (manifest?.inlineStyle !== undefined) {
    tags.push({
      tag: "style",
      attrs: { ...manifest.inlineStyle.attrs, nonce },
      children: manifest.inlineStyle.children,
      inlineCss: true,
    });
  }
  appendUniqueUserTags(tags, styles);
  appendUniqueUserTags(tags, headScripts);
  return tags;
}

export function renderRouterHeadTags(
  tags: RouterManagedTag[],
  ownerDocument?: Document,
): FigNode {
  const resources: FigAssetResource[] = [];
  const nodes: FigNode[] = [];
  for (const tag of tags) {
    if (__DEV__ && isDevStylesLink(tag)) {
      nodes.push(createElement(DevStylesLink, { key: DEV_STYLES_ATTR, tag }));
      continue;
    }
    const resource = resourceFromTag(tag);
    if (resource === null || assetResourceDestination(resource) !== "head") {
      nodes.push(renderPositionedRouterTag(tag, ownerDocument));
    } else {
      resources.push(resource);
    }
  }
  return resources.length === 0 ? nodes : assets(resources, nodes);
}

function isDevStylesLink(tag: RouterManagedTag): boolean {
  return tag.tag === "link" && tag.attrs?.[DEV_STYLES_ATTR] === true;
}

// Vite owns CSS after hydration. Keeping Start's initial snapshot would
// let declarations deleted during HMR keep applying from the older sheet.
function DevStylesLink({ tag }: { tag: RouterManagedTag }): FigNode {
  const [hydrated, setHydrated] = useState(false);
  useBeforePaint(() => {
    setHydrated(true);
  }, []);
  return hydrated ? null : renderPositionedRouterTag(tag);
}

export function renderPositionedRouterTag(
  tag: RouterManagedTag,
  ownerDocument?: Document,
): FigNode {
  const inlineCss = tag.tag === "style" && tag.inlineCss === true;
  const props = nativeAttributes(tag.attrs);
  if (inlineCss) props[inlineCssHydrationAttribute] = "";
  const children =
    inlineCss && tag.children === undefined
      ? ((
          ownerDocument ?? globalThis.document
        )?.querySelector<HTMLStyleElement>(
          `style[${inlineCssHydrationAttribute}]`,
        )?.textContent ?? "")
      : tag.children;
  if (children !== undefined) props.unsafeHTML = children;
  return createElement(tag.tag, preventAssetResourceHoist(props));
}

const htmlAttributeNames: Record<string, string> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    charSet: "charset",
    className: "class",
    crossOrigin: "crossorigin",
    fetchPriority: "fetchpriority",
    httpEquiv: "http-equiv",
    referrerPolicy: "referrerpolicy",
  },
);

function nativeAttributes(
  attrs: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (attrs === undefined) return {};
  const result: Record<string, unknown> = { ...attrs };
  for (const from in htmlAttributeNames) {
    if (from in result) {
      const to = htmlAttributeNames[from]!;
      if (result[from] !== undefined && result[to] === undefined) {
        result[to] = result[from];
      }
      delete result[from];
    }
  }
  return result;
}

function collectScripts(
  values: AnyRouteMatch["scripts"],
  nonce: string | undefined,
  resources: FigAssetResource[],
  positioned: RouterManagedTag[],
): void {
  for (const script of values ?? emptyList) {
    if (script === undefined) continue;
    const { children, ...attrs } = script;
    collectTag(
      {
        tag: "script",
        attrs: { ...attrs, nonce, suppressHydrationWarning: true },
        children: children as string | undefined,
      },
      resources,
      positioned,
    );
  }
}

function collectTag(
  tag: RouterManagedTag,
  resources: FigAssetResource[],
  positioned: RouterManagedTag[],
): void {
  const resource =
    __DEV__ && isDevStylesLink(tag) ? null : resourceFromTag(tag);
  if (resource === null) positioned.push(tag);
  else resources.push(resource);
}

function resourceFromTag(tag: RouterManagedTag): FigAssetResource | null {
  const attrs = tag.attrs;
  return assetResourceFromHostValues(
    tag.tag,
    attrs === undefined ? emptyAttr : (name) => readNativeAttr(attrs, name),
    tag.children,
    true,
  );
}

function emptyAttr(): undefined {
  return undefined;
}

function readNativeAttr(attrs: Record<string, unknown>, name: string): unknown {
  const direct = attrs[name];
  if (direct !== undefined) return direct;
  for (const camel in htmlAttributeNames) {
    if (htmlAttributeNames[camel] === name) return attrs[camel];
  }
  return undefined;
}
