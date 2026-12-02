/// <reference types="node" />
import { AsyncLocalStorage } from "node:async_hooks";
import { createElement } from "@bgub/fig";
import { expect, it } from "vitest";
import { renderToStream } from "./index.ts";
import { renderToPayloadStream } from "./payload.ts";
import { readStream } from "./test-utils.ts";

for (const [name, render] of [
  ["HTML", renderToStream],
  ["Payload", renderToPayloadStream],
] as const) {
  it.each(["fulfillment", "rejection"] as const)(
    `${name} retries in its original request context after %s`,
    async (settlement) => {
      const storage = new AsyncLocalStorage<string>();
      const callbacks: Array<() => void> = [];
      const wakeables = [0, 1].map(() => ({
        // oxlint-disable-next-line unicorn/no-thenable -- exercises synchronous custom thenable notifications
        then(resolve: () => void, reject: () => void) {
          callbacks.push(settlement === "fulfillment" ? resolve : reject);
        },
      }));
      let remaining = 2;
      const seen: Array<string | undefined> = [];
      function Component() {
        seen.push(storage.getStore());
        if (remaining > 0) throw wakeables[2 - remaining];
        return createElement("span", null, storage.getStore());
      }
      const result = storage.run("request-A", () =>
        render(createElement("main", null, createElement(Component))),
      );
      const output = readStream(result.stream);
      // Let each render attach its listener before another request settles it.
      for (let retry = 0; retry < 2; retry += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(callbacks.length).toBeGreaterThan(0);
        storage.run("request-B", () => {
          remaining -= 1;
          callbacks.splice(0).forEach((callback) => callback());
        });
      }
      await result.allReady;
      expect(await output).toContain("request-A");
      expect(seen).toEqual(["request-A", "request-A", "request-A"]);
    },
  );
}
