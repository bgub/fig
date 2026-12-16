import { Rolldown } from "tsdown";
import { expect, it } from "vitest";
import { compactFields } from "../private-fields.ts";

async function compile(source: string, fileName = "entry.js") {
  const bundle = await Rolldown.rolldown({
    input: "fixture",
    plugins: [
      { name: "fixture", resolveId: () => "fixture", load: () => source },
      compactFields(),
    ],
  });
  try {
    const { output } = await bundle.generate({
      entryFileNames: fileName,
      sourcemap: true,
    });
    return output[0];
  } finally {
    await bundle.close();
  }
}

it("uses the same private fields across chunks without changing public keys or literals", async () => {
  const writer = await compile(`
    export function write(renderLanes, props) {
      return { renderLanes, props, label: "renderLanes" };
    }
  `);
  const reader = await compile(`
    export function read(root) {
      const {renderLanes} = root;
      return [renderLanes, root?.renderLanes, root.props.title, root.label];
    }
  `);
  const load = (code: string) =>
    import(
      /* @vite-ignore */ "data:text/javascript," + encodeURIComponent(code)
    );
  const { write } = await load(writer.code);
  const { read } = await load(reader.code);
  const root = write(32, { title: "hello" });
  expect(root).not.toHaveProperty("renderLanes");
  expect(read(root)).toEqual([32, 32, "hello", "renderLanes"]);
  expect(writer.map?.sources[0]).toMatch(/fixture$/);
});

it("rejects an ambiguous private name instead of breaking computed access", async () => {
  await expect(
    compile('export const read = root => root["renderLanes"]'),
  ).rejects.toThrow("Reserved reconciler field");
});

it("rejects a private field that would change a public declaration", async () => {
  await expect(
    compile("export const config = {renderLanes: 1}", "fixture.d.ts"),
  ).rejects.toThrow("Reserved reconciler field");
});
