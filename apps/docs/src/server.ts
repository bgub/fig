import { createFigStartHandler } from "@bgub/fig-tanstack-start/server";
import { payloadResponse } from "../../demo-payload/src/payload.server.tsx";
import documents from "./generated/agent/documents.json";

const render = createFigStartHandler();
const types = new Map([
  ["/llms.txt", "text/plain"],
  ["/robots.txt", "text/plain"],
  ["/sitemap.xml", "application/xml"],
]);
const files = new Map<string, string>(Object.entries(documents));

export default {
  fetch(request: Request) {
    const url = new URL(request.url);
    // Portless terminates TLS before forwarding requests to Vite.
    if (
      import.meta.env.DEV &&
      request.headers.get("x-forwarded-proto") === "https"
    ) {
      url.protocol = "https:";
    }
    const { pathname, origin } = url;
    if (
      pathname.startsWith("/examples/streaming/") &&
      pathname !== "/examples/streaming/"
    ) {
      if (request.method !== "GET")
        return new Response(null, { status: 405, headers: { Allow: "GET" } });
      return payloadResponse(
        pathname.slice("/examples/streaming".length),
        url.searchParams,
      );
    }
    const type = pathname.endsWith(".md")
      ? "text/markdown"
      : types.get(pathname);
    if (!type) return render(request);
    const source = files.get(pathname);
    if (!source) return new Response("Document not found\n", { status: 404 });
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    return new Response(
      request.method === "HEAD"
        ? null
        : source.replaceAll("{{origin}}", origin),
      {
        headers: {
          "Content-Type": type + "; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  },
};
