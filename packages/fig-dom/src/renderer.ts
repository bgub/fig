import type { Props } from "@bgub/fig";
import {
  lowerCaseName,
  isAssetHost,
  validateInstanceNesting,
  validateTextNesting,
} from "@bgub/fig/internal";
import {
  createRenderer,
  type FigRenderer,
  type HostConfig,
} from "@bgub/fig-reconciler";
import {
  acquireDocumentResource,
  adoptDocumentResource,
  commitAssetResources,
  releaseDocumentResource,
  updateHoistedResource,
} from "./asset-resources.ts";
import { attachNewTree, attachSubtree, detachSubtree } from "./attachment.ts";
import { deferBindCallbacks, resumeBind, suspendBind } from "./bind.ts";
import {
  type Container,
  registerPortalChild,
  removePortalChild,
  scheduleHydrationReplay,
  setEventBatching,
} from "./events.ts";
import { preserveFocus } from "./focus.ts";
import {
  shouldRestoreControlledFormState,
  updateInsertedOption,
} from "./form-controls.ts";
import { insertDomNode } from "./placement.ts";
import { noProps, setInitialProps, updateElement } from "./props.ts";
import { configureDomRefreshScheduler } from "./refresh-internal.ts";
import {
  elementName,
  htmlNamespace,
  isElementNode,
  mathNamespace,
  svgNamespace,
} from "./tree.ts";

export type TextLike = Text | Comment;

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export function isDocumentContainer(
  container: Container,
): container is Document {
  return container.nodeType === 9;
}

export function isDocumentShellName(name: string): boolean {
  return name === "html" || name === "head" || name === "body";
}

function hasOnlyText({ firstChild }: Element): boolean {
  return firstChild?.nodeType === 3 && firstChild.nextSibling === null;
}

const initialUpdate = { initial: true };
const newInstance = { initial: true, root: null };

export const hostConfig: HostConfig<Container, Element, TextLike> = {
  createInstance: createDomElement,
  commitMutation: (container, mutate) =>
    deferBindCallbacks(() => preserveFocus(container, mutate)),
  createTextInstance: (text) => document.createTextNode(text),
  // Keep dev-only nesting validators out of production hostConfig so both
  // dom-nesting.ts and the runtime ancestor-check overhead disappear in prod.
  ...(__DEV__
    ? {
        validateInstanceNesting: (
          type: string,
          _props: Props,
          ancestors: readonly string[],
        ) => {
          validateInstanceNesting(type, ancestors);
        },
        validateTextNesting: (text: string, ancestors: readonly string[]) => {
          validateTextNesting(text, ancestors);
        },
      }
    : undefined),
  containerType: (container) =>
    isElementNode(container) ? elementName(container) : null,
  appendInitialChild: (parent, child) => {
    parent.appendChild(child);
    // Render-phase assembly: the select is not live yet, so applying its
    // default to options that assemble after it is always safe.
    updateInsertedOption(child, true);
  },
  finalizeInitialInstance: (instance, props, type) =>
    setInitialProps(instance, type, props, newInstance),
  setTextContent: (instance, text) => {
    // Changing the text node in place avoids replacing it.
    if (text !== "" && hasOnlyText(instance))
      setTextNodeValue(instance.firstChild as Text, text);
    else if (instance.firstChild !== null || text !== "")
      instance.textContent = text;
  },
  hasOnlyText,
  resolveSingletonInstance: documentSingleton,
  acquireSingletonInstance: (instance, props) => {
    removeAttributes(instance);
    setInitialProps(instance, instance.localName, props, initialUpdate);
  },
  releaseSingletonInstance: (instance, props) => {
    updateElement(instance, props, noProps);
    removeAttributes(instance);
  },
  // Hoisted asset resources never appear at their fiber's server position
  // (the server registers them and emits nothing inline): hydration must not
  // match them against the DOM cursor, and commit acquires/releases them in
  // the head registry instead of inserting/removing at the fiber position.
  resolveHoistedInstance: (type, props, parent) =>
    isAssetHost(type) && namespaceFor(type, parent) === htmlNamespace
      ? adoptDocumentResource(type, props)
      : null,
  commitHoistedInstance: acquireDocumentResource,
  commitAssetResources,
  removeHoistedInstance: releaseDocumentResource,
  updateHoistedInstance: updateHoistedResource,
  shouldCommitUpdate: (type, _previousProps, nextProps) =>
    shouldRestoreControlledFormState(type, nextProps),
  clearContainer: (container) => {
    clearDomChildren(container, isDocumentContainer(container));
    // Hydration-mismatch recovery may detach queued event targets; drain them.
    scheduleHydrationReplay();
  },
  insertBefore: (parent, child, before, portal, isNew) => {
    if (portal) registerPortalChild(parent, child, portal);
    if (isNew) parent.insertBefore(child, before);
    else insertDomNode(parent, child, before);
    // Live insertion: re-assert a controlled select's value, but never
    // re-apply an uncontrolled default — the user owns the live selection
    // (defaults are mount-time only, matching React).
    updateInsertedOption(child);
    if (!isNew) attachSubtree(child);
  },
  attachNewTree,
  removeChild: removeDomChild,
  commitTextUpdate: setTextNodeValue,
  commitUpdate: (instance, previousProps, props, type) =>
    updateElement(instance, previousProps, props, undefined, type),
  hideInstance: (instance) => {
    suspendBind(instance);
    (instance as HTMLElement).style.setProperty("display", "none", "important");
  },
  unhideInstance: (instance, props) => {
    const display = props.style?.display;
    (instance as HTMLElement).style.setProperty(
      "display",
      typeof display === "string" ? display : "",
    );
    resumeBind(instance);
  },
  hideTextInstance: (text) => {
    text.nodeValue = "";
  },
  unhideTextInstance: setTextNodeValue,
};

let renderer: FigRenderer<Container, Element> | null = null;

export function getDomRenderer(): FigRenderer<Container, Element> {
  if (renderer === null) {
    renderer = createRenderer(hostConfig);
    setEventBatching(renderer.batchedUpdates, renderer.flushDiscreteUpdates);
    configureDomRefreshScheduler(renderer.scheduleRefresh);
  }
  return renderer;
}

function setTextNodeValue(text: TextLike, value: string): void {
  if (text.nodeValue !== value) text.nodeValue = value;
}

function createDomElement(
  type: string,
  props: Props,
  parent: Container | Element,
): Element {
  const namespace = namespaceFor(type, parent);
  const element =
    namespace === htmlNamespace
      ? document.createElement(type)
      : document.createElementNS(namespace, type);
  if (
    namespace === mathNamespace &&
    lowerCaseName(type) === "annotation-xml" &&
    typeof props.encoding === "string"
  ) {
    element.setAttribute("encoding", props.encoding);
  }
  return element;
}

function documentSingleton(
  type: string,
  parent: Container | Element,
): Element | null {
  const name = lowerCaseName(type);
  if (!isDocumentShellName(name)) return null;
  if (isDocumentContainer(parent)) {
    return name === "html" ? parent.documentElement : null;
  }

  const owner = parent.ownerDocument;
  if (owner == null || parent !== owner.documentElement) return null;
  if (name === "head") return owner.head;
  return name === "body" ? owner.body : null;
}

function removeAttributes(element: Element): void {
  while (element.attributes.length > 0) {
    element.removeAttributeNode(element.attributes[0] as Attr);
  }
}

function removeDomChild(parent: Container | Element, child: Node): void {
  detachSubtree(child);
  removePortalChild(child);
  parent.removeChild(child);
}

function clearDomChildren(
  parent: Container | Element,
  preserveShell: boolean,
): void {
  for (let child = parent.firstChild; child !== null;) {
    const next = child.nextSibling;
    if (child.nodeType !== 10) {
      const name =
        preserveShell && isElementNode(child) ? elementName(child) : null;
      if (name !== null && isDocumentShellName(name)) {
        clearDomChildren(child as Element, true);
      } else if (
        name !== "script" &&
        name !== "style" &&
        !(
          name === "link" &&
          (child as Element).getAttribute("rel")?.toLowerCase() === "stylesheet"
        )
      ) {
        removeDomChild(parent, child);
      }
    }
    child = next;
  }
}

const htmlIntegrationEncodingPattern =
  /^(text\/html|application\/xhtml\+xml)$/i;

function namespaceFor(type: string, parent: Container | Element): string {
  const normalizedType = lowerCaseName(type);
  if (normalizedType === "svg") return svgNamespace;
  if (normalizedType === "math") return mathNamespace;

  // Documents and fragments have none.
  const parentNamespace = (parent as Element).namespaceURI ?? htmlNamespace;
  if (parentNamespace === htmlNamespace) return htmlNamespace;
  const parentName = elementName(parent as Element);
  if (parentNamespace === svgNamespace) {
    return parentName === "foreignobject" ||
      parentName === "desc" ||
      parentName === "title"
      ? htmlNamespace
      : svgNamespace;
  }
  if (parentNamespace === mathNamespace) {
    if (
      parentName === "mi" ||
      parentName === "mo" ||
      parentName === "mn" ||
      parentName === "ms" ||
      parentName === "mtext"
    ) {
      return normalizedType === "mglyph" || normalizedType === "malignmark"
        ? mathNamespace
        : htmlNamespace;
    }
    if (
      parentName === "annotation-xml" &&
      htmlIntegrationEncodingPattern.test(
        (parent as Element).getAttribute("encoding") ?? "",
      )
    ) {
      return htmlNamespace;
    }
    return mathNamespace;
  }
  return parentNamespace;
}
