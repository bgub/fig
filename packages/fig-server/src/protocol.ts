import {
  EARLY_EVENT_HANDLER_PROPERTY,
  EARLY_EVENT_QUEUE_PROPERTY,
  HYDRATION_SKIP_ATTRIBUTE,
  REPLAYABLE_EVENT_TYPES,
  STREAMED_DATA_PROPERTY,
  SUSPENSE_CLIENT_MARKER,
  SUSPENSE_BROWSER_MARKER,
  SUSPENSE_COMPLETED_MARKER,
  SUSPENSE_END_MARKER,
  SUSPENSE_MARKER_PREFIX,
  VIEW_TRANSITION_CLASS_ATTRIBUTE,
  VIEW_TRANSITION_NAME_ATTRIBUTE,
  VIEW_TRANSITION_PENDING_PROPERTY,
  VIEW_TRANSITION_TIMEOUT_MS,
} from "@bgub/fig/internal";
import { escapeAttribute, escapeScriptJson } from "./escaping.ts";
import type { InsertionContext } from "./insertion-context.ts";
import { nonceAttribute, STREAMED_METADATA_ATTRIBUTE } from "./shared.ts";

interface ProtocolRequest {
  nonce?: string;
  runtimeName: string;
  runtimeWritten: boolean;
  write(chunk: string): void;
}

interface IdentifierRequest {
  identifierPrefix: string;
}

// Runtime ops, in order: r=resource gate, s=fill partial segment, c=reveal
// boundary, x=client-render boundary, ac/ax=the Activity-aware variants,
// d=queue data rows for the hydrating root that owns the prefix. The
// boundary markers sit in the activity's inert <template>, whose `.content`
// DocumentFragment is unreachable by getElementById, so Activity-aware ops first
// search that fragment and then fall back to the light DOM if the activity has
// already revealed and unpacked.
const SERVER_RUNTIME_SUFFIX = `]??={r(a,f){let n=0,d=()=>{--n||f()};for(let i of a){let e=document.getElementById(i);if(e&&e.tagName==='LINK'&&e.rel==='stylesheet'&&!e.sheet){n++;e.addEventListener('load',d,{once:true});e.addEventListener('error',d,{once:true})}}n||f()},q(e,a){if(e&&e.nodeType===1){if(e.hasAttribute&&e.hasAttribute('${VIEW_TRANSITION_NAME_ATTRIBUTE}'))a.push([e,e.getAttribute('${VIEW_TRANSITION_NAME_ATTRIBUTE}'),e.getAttribute('${VIEW_TRANSITION_CLASS_ATTRIBUTE}')]);if(e.querySelectorAll)for(let x of e.querySelectorAll('[${VIEW_TRANSITION_NAME_ATTRIBUTE}]'))a.push([x,x.getAttribute('${VIEW_TRANSITION_NAME_ATTRIBUTE}'),x.getAttribute('${VIEW_TRANSITION_CLASS_ATTRIBUTE}')])}},g(r){let a=[];this.q(r,a);return a},h(b){let a=[],d=0;for(let e=b;e;){if(e.nodeType===8){if(e.data.indexOf('${SUSPENSE_MARKER_PREFIX}')===0)d++;else if(e.data==='${SUSPENSE_END_MARKER}'){if(d===0)break;d--}}else this.q(e,a);e=e.nextSibling}return a},a(l){for(let x of l){let e=x[0],s=e.style;x[3]=s.viewTransitionName;x[4]=s.viewTransitionClass;s.viewTransitionName=x[1];if(x[2])s.viewTransitionClass=x[2]}},u(l){for(let x of l){let e=x[0],s=e.style;s.viewTransitionName=x[3]||'';s.viewTransitionClass=x[4]||'';!(e.getAttribute&&e.getAttribute('style'))&&e.removeAttribute&&e.removeAttribute('style')}},z(l){for(let f of l)f()},j(t,r){let p=t&&(t.ready||t.finished);p&&p.then?p.then(r,()=>{let f=t&&t.finished;f&&f.then?f.then(r,r):r()}):r()},v(g,s,f){if(!s.isConnected)return;let b=g();if(!b){this.w(s);return}let o=this.h(b),n=this.g(s);if(!o.length&&!n.length){f();return}let d=document,w=d.startViewTransition;if(typeof w!='function'){f();return}let p=d.${VIEW_TRANSITION_PENDING_PROPERTY},pw=p&&(p.finished||p.ready);if(pw&&pw.then){let q=0,i,u=()=>{if(q)return;q=1;clearTimeout(i);d.${VIEW_TRANSITION_PENDING_PROPERTY}===p&&(d.${VIEW_TRANSITION_PENDING_PROPERTY}=null);this.v(g,s,f)};i=setTimeout(u,${VIEW_TRANSITION_TIMEOUT_MS});pw.then(u,u);return}this.a(o);let m=0,l=[],r=()=>{this.u(o);this.u(n);this.z(l)};try{let t=w.call(d,()=>{m=1;f(l);this.a(n)});if(t){d.${VIEW_TRANSITION_PENDING_PROPERTY}=t;let c=()=>{d.${VIEW_TRANSITION_PENDING_PROPERTY}===t&&(d.${VIEW_TRANSITION_PENDING_PROPERTY}=null)},cw=t.finished||t.ready;cw&&cw.then?cw.then(c,c):c()}this.j(t,r)}catch(e){r();if(m)throw e;f()}},m(a){let h=document.head,e=new Map;for(let n of h.querySelectorAll('[${STREAMED_METADATA_ATTRIBUTE}]'))e.set(n.getAttribute('${STREAMED_METADATA_ATTRIBUTE}'),n);for(let d of a){let k=d[0],t=d[1],v=d[2],n=e.get(k);if(!n||n.tagName.toLowerCase()!==t){n&&n.remove();n=document.createElement(t);n.setAttribute('${STREAMED_METADATA_ATTRIBUTE}',k);n.setAttribute('${HYDRATION_SKIP_ATTRIBUTE}','');h.appendChild(n)}e.delete(k);if(t==='title')n.textContent=v;else{for(let x of Array.from(n.attributes))if(x.name!=='${STREAMED_METADATA_ATTRIBUTE}'&&x.name!=='${HYDRATION_SKIP_ATTRIBUTE}')n.removeAttribute(x.name);for(let x of v)n.setAttribute(x[0],x[1])}}for(let n of e.values())n.remove()},w(e){if(!e)return;(/^(TBODY|TR|COLGROUP|mtext)$/i.test(e.nodeName)&&e.closest&&e.closest('table[${HYDRATION_SKIP_ATTRIBUTE}],math[${HYDRATION_SKIP_ATTRIBUTE}]')||e).remove()},s(p,s){let y=document.getElementById(s);if(!y)return;this.v(()=>document.getElementById(p),y,()=>{if(!y.isConnected)return;let z=document.getElementById(p);if(!z||!z.parentNode){this.w(y);return}while(y.firstChild)z.parentNode.insertBefore(y.firstChild,z);z.remove();this.w(y)})},f(r,i){if(!r)return null;if(r.id===i)return r;for(let e of r.querySelectorAll?r.querySelectorAll('[id]'):[])if(e.id===i)return e;return null},b(t,b){let e=document.getElementById(t),r=e&&(e.content||e);return this.f(r,b)||document.getElementById(b)},k(g,s,m){let y=document.getElementById(s);if(!y)return;this.v(g,y,r=>this.o(g(),y,r,m))},c(b,s,m){this.k(()=>document.getElementById(b),s,m)},o(b,s,l,m){if(!s||!s.isConnected)return;let a=b&&(b.previousSibling||b),p=a&&a.parentNode,c=s.content||s;if(!p){this.w(s);return}let r=a.nodeType===8&&a.__figRetry;if(!r&&m)this.m(m);while(c.firstChild)p.insertBefore(c.firstChild,b);for(let e=b,d=0;e;){if(e.nodeType===8){if(e.data.indexOf('${SUSPENSE_MARKER_PREFIX}')===0)d++;else if(e.data==='${SUSPENSE_END_MARKER}'){if(d===0)break;d--}}let x=e.nextSibling;e.remove();e=x}this.w(s);if(a.nodeType===8){a.data='${SUSPENSE_COMPLETED_MARKER}';if(r){if(l)l.push(r);else r()}}},x(b,d,m,a,r){this.y(document.getElementById(b),d,m,a,r)},y(b,d,m,a,r){for(let i of a||[])this.w(document.getElementById(i));if(!b)return;let s=b.previousSibling;if(s&&s.nodeType===8){s.data=r?'${SUSPENSE_BROWSER_MARKER}':'${SUSPENSE_CLIENT_MARKER}';if(d)b.setAttribute('data-dgst',d);if(m)b.setAttribute('data-msg',m);s.__figRetry&&s.__figRetry()}},ac(t,b,s,m){this.k(()=>this.b(t,b),s,m)},ax(t,b,d,m,a,r){this.y(this.b(t,b),d,m,a,r)},d(p,r){((document.${STREAMED_DATA_PROPERTY}??={})[p]??=[]).push(r)}}`;

export function serverRuntimeCodeFor(runtimeName: string): string {
  return `globalThis[${escapeScriptJson(runtimeName)}${SERVER_RUNTIME_SUFFIX}`;
}

export function writeRuntime(request: ProtocolRequest): void {
  if (request.runtimeWritten) return;
  request.runtimeWritten = true;
  writeScript(request, serverRuntimeCodeFor(request.runtimeName));
}

export function writeScript(
  request: Pick<ProtocolRequest, "nonce" | "write">,
  code: string,
): void {
  request.write(
    `<script ${HYDRATION_SKIP_ATTRIBUTE}=""${nonceAttribute(request.nonce)}>${code}</script>`,
  );
}

// Queues replayable events that fire before the client bundle executes so
// hydration can honor a user's first interaction instead of losing it. Sits
// first in <head> — capture must be live before any content paints. The
// first hydration root drains the queue and removes these listeners
// (fig-dom's adoptEarlyEvents); a document without a client bundle just
// carries a small inert array.
const EARLY_EVENT_CAPTURE_CODE = `(d=>{if(d.${EARLY_EVENT_QUEUE_PROPERTY})return;let q=d.${EARLY_EVENT_QUEUE_PROPERTY}=[],h=d.${EARLY_EVENT_HANDLER_PROPERTY}=e=>{q.push(e)};for(let t of [${REPLAYABLE_EVENT_TYPES.map((type) => `'${type}'`).join(",")}])d.addEventListener(t,h,!0)})(document)`;

export function earlyEventCaptureMarkup(
  request: Pick<ProtocolRequest, "nonce">,
): string {
  return `<script ${HYDRATION_SKIP_ATTRIBUTE}=""${nonceAttribute(request.nonce)}>${EARLY_EVENT_CAPTURE_CODE}</script>`;
}

export function placeholderMarkup(
  request: IdentifierRequest,
  id: number,
): string {
  return templateMarkup(placeholderId(request, id));
}

export function boundaryPlaceholderMarkup(
  request: IdentifierRequest,
  id: number,
): string {
  return templateMarkup(boundaryId(request, id));
}

function templateMarkup(id: string): string {
  return `<template id="${escapeAttribute(id)}"></template>`;
}

export function segmentContainerStartMarkup(
  request: IdentifierRequest,
  id: number,
  context: InsertionContext = "html",
): string {
  const escapedId = escapeAttribute(segmentId(request, id));
  if (context === "html") return `<div hidden id="${escapedId}">`;
  if (context === "table") return `<table hidden id="${escapedId}">`;
  if (context === "svg" || context === "math") {
    return `<${context} aria-hidden="true" style="display:none" id="${escapedId}">`;
  }
  if (context === "mtext") {
    return `<math aria-hidden="true" style="display:none" ${HYDRATION_SKIP_ATTRIBUTE}=""><mtext id="${escapedId}">`;
  }
  return `<table hidden ${HYDRATION_SKIP_ATTRIBUTE}=""><${context} id="${escapedId}">`;
}

export function segmentContainerEndMarkup(
  context: InsertionContext = "html",
): string {
  if (context === "html") return "</div>";
  if (context === "table" || context === "svg" || context === "math") {
    return `</${context}>`;
  }
  if (context === "mtext") return "</mtext></math>";
  return `</${context}></table>`;
}

export function activityId(request: IdentifierRequest, id: number): string {
  return prefixedId(request, "a", id);
}

export function placeholderId(request: IdentifierRequest, id: number): string {
  return prefixedId(request, "p", id);
}

export function segmentId(request: IdentifierRequest, id: number): string {
  return prefixedId(request, "s", id);
}

export function boundaryId(request: IdentifierRequest, id: number): string {
  return prefixedId(request, "b", id);
}

export function jsString(value: string): string {
  return escapeScriptJson(value);
}

function prefixedId(
  request: IdentifierRequest,
  kind: string,
  id: number,
): string {
  return request.identifierPrefix === ""
    ? `${kind}-${id}`
    : `${request.identifierPrefix}-${kind}-${id}`;
}
