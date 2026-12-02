import { expect, it } from "vitest";
import { attachThenableRetry, type Thenable } from "./thenables.ts";

it("wakes once asynchronously without adopting a custom thenable's value", async () => {
  const pending = new Promise<never>(() => {});
  const thenable: Thenable = {
    // oxlint-disable-next-line unicorn/no-thenable -- deliberately exercises repeated synchronous notifications
    then(resolve, reject) {
      resolve?.(pending);
      reject?.(new Error("ignored second settlement"));
      resolve?.("ignored third settlement");
      return pending;
    },
  };
  let retries = 0;
  attachThenableRetry(thenable, () => {
    retries += 1;
  });
  expect(retries).toBe(0);
  await Promise.resolve();
  expect(retries).toBe(1);
  await Promise.resolve();
  expect(retries).toBe(1);
});
