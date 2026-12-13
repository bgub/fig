import app from "./app.mjs";
import { pipeline } from "node:stream/promises";
export default async function handler(req, res) {
  if (!["HEAD", "GET"].includes(req.method)) {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    return res.end();
  }
  const request = new Request("https://" + req.headers.host + req.url, {
    headers: req.headers,
    method: req.method,
  });
  const response = await app.fetch(request);
  res.statusCode = response.status;
  for (const [k, v] of response.headers) res.setHeader(k, v);
  if (!response.body || req.method === "HEAD") return res.end();
  await pipeline(response.body, res);
}
