import { describe, expect, it } from "vitest";
import { transformModule } from "./transform.ts";

describe("@bgub/fig-vite transform", () => {
  it("injects registration, signature, and a validating HMR boundary for a component", async () => {
    const source = `import { useState } from "@bgub/fig";
export function Counter() {
  const [n, setN] = useState(0);
  return <div>{n}</div>;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    const code = out!.code;

    expect(code).toContain("virtual:fig-refresh");
    expect(code).toContain("__figReg(Counter,");
    expect(code).toContain("/app/Counter.tsx#Counter");
    // hook signature captures hook name and destructured binding
    expect(code).toContain('__figSig(Counter, "useState{[n,setN]}")');
    // validating self-accepting HMR boundary
    expect(code).toContain("import.meta.hot.accept(");
    expect(code).toContain('__figBoundary(nextModule, ["Counter"])');
    expect(code).toContain("import.meta.hot.invalidate(");
    expect(code).toContain("__figRefresh()");
  });

  it("handles arrow-function components", async () => {
    const source = `import { useState } from "@bgub/fig";
export const Panel = () => {
  const [open, setOpen] = useState(false);
  return <section>{open ? "y" : "n"}</section>;
};`;

    const out = await transformModule(source, "/app/Panel.tsx");
    expect(out?.code).toContain("__figReg(Panel,");
    expect(out?.code).toContain('__figSig(Panel, "useState{[open,setOpen]}")');
  });

  it("handles anonymous default-exported components", async () => {
    const arrowSource = `import { useState } from "@bgub/fig";
export default () => {
  const [n, setN] = useState(0);
  return <div>{n}</div>;
};`;
    const arrowOut = await transformModule(arrowSource, "/app/Page.tsx");
    expect(arrowOut).not.toBeNull();
    expect(arrowOut!.code).toContain('"/app/Page.tsx#default"');
    expect(arrowOut!.code).toContain('"useState{[n,setN]}"');
    expect(arrowOut!.code).toContain('__figBoundary(nextModule, ["default"])');

    const fnSource = `export default function () {
  return <main />;
}`;
    const fnOut = await transformModule(fnSource, "/app/Layout.tsx");
    expect(fnOut).not.toBeNull();
    // Preserves function hoisting by naming the declaration in place.
    expect(fnOut!.code).toMatch(/export default function _figDefault\d*\(\)/);
    expect(fnOut!.code).toContain('"/app/Layout.tsx#default"');
    expect(fnOut!.code).toContain('__figBoundary(nextModule, ["default"])');

    // Non-component anonymous default functions (no direct JSX, no hooks) stay untouched.
    const utilSource = `export default (x: number) => x + 1;`;
    expect(await transformModule(utilSource, "/app/math.ts")).toBeNull();

    // Factories whose nested callbacks return JSX must not be treated as components.
    const factorySource = `export default () => ({ render: () => <div /> });`;
    expect(await transformModule(factorySource, "/app/factory.tsx")).toBeNull();
  });

  it("includes top-level custom hook internals in component signatures", async () => {
    const source = `import { useMemo, useState } from "@bgub/fig";
function useCounter() {
  useState(0);
  useMemo(() => 1, []);
}
export function Counter() {
  useCounter();
  return <button />;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    const code = out!.code;

    expect(code).toContain("__figReg(Counter,");
    expect(code).not.toContain("__figReg(useCounter,");
    expect(code).toContain(
      '__figSig(Counter, "useCounter\\n>useState\\n>useMemo")',
    );
  });

  it("includes namespace hook calls in component signatures", async () => {
    const source = `import * as Fig from "@bgub/fig";
export function Counter() {
  const [n, setN] = Fig.useState(0);
  Fig.useMemo(() => n, [n]);
  Fig.useOptimistic(n);
  return <button>{n}</button>;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    expect(out!.code).toContain(
      '__figSig(Counter, "useState{[n,setN]}\\nuseMemo\\nuseOptimistic")',
    );
  });

  it("distinguishes reordered or renamed hook bindings in signatures", async () => {
    const v1 = `import { useState } from "@bgub/fig";
export function Form() {
  const [count, setCount] = useState(0);
  const [name, setName] = useState("");
  return <div>{count}{name}</div>;
}`;
    const v2 = `import { useState } from "@bgub/fig";
export function Form() {
  const [name, setName] = useState("");
  const [count, setCount] = useState(0);
  return <div>{count}{name}</div>;
}`;

    const out1 = await transformModule(v1, "/app/Form.tsx");
    const out2 = await transformModule(v2, "/app/Form.tsx");
    expect(out1!.code).toContain(
      '__figSig(Form, "useState{[count,setCount]}\\nuseState{[name,setName]}")',
    );
    expect(out2!.code).toContain(
      '__figSig(Form, "useState{[name,setName]}\\nuseState{[count,setCount]}")',
    );

    // Renaming non-stateful memo/callback bindings keeps the same signature.
    const memo1 = `import { useCallback, useMemo, useState } from "@bgub/fig";
export function Card() {
  const [n] = useState(0);
  const label = useMemo(() => String(n), [n]);
  const click = useCallback(() => n, [n]);
  return <button>{label}</button>;
}`;
    const memo2 = `import { useCallback, useMemo, useState } from "@bgub/fig";
export function Card() {
  const [n] = useState(0);
  const title = useMemo(() => String(n), [n]);
  const handleClick = useCallback(() => n, [n]);
  return <button>{title}</button>;
}`;
    const m1 = await transformModule(memo1, "/app/Card.tsx");
    const m2 = await transformModule(memo2, "/app/Card.tsx");
    expect(m1!.code).toContain(
      '__figSig(Card, "useState{[n]}\\nuseMemo\\nuseCallback")',
    );
    expect(m2!.code).toContain(
      '__figSig(Card, "useState{[n]}\\nuseMemo\\nuseCallback")',
    );
  });

  it("tracks imported custom hooks at runtime via getCustomHooks", async () => {
    const source = `import { useThing } from "./hooks";
export function Counter() {
  useThing();
  return <button />;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    expect(out!.code).toContain(
      '__figSig(Counter, "useThing", false, () => [useThing])',
    );
  });

  it("force-resets non-module-scoped dynamic hook calls", async () => {
    const source = `export function Counter(props: { api: { useThing: () => void } }) {
  props.api.useThing();
  return <button />;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    expect(out!.code).toContain('__figSig(Counter, "useThing", true)');
    expect(out!.code).not.toContain("() => [props");
  });

  it("does not confuse member-expression custom hooks with local hooks", async () => {
    const source = `import * as External from "./hooks";
import { useState } from "@bgub/fig";
function useLocal() {
  useState(0);
}
export function Counter() {
  External.useLocal();
  return <button />;
}`;

    const out = await transformModule(source, "/app/Counter.tsx");
    expect(out).not.toBeNull();
    expect(out!.code).toContain(
      '__figSig(Counter, "useLocal", false, () => [External.useLocal])',
    );
  });

  it("emits signatures for custom-hook-only modules without self-accepting", async () => {
    const source = `import { useState } from "@bgub/fig";
export function useCounter() {
  const [n, setN] = useState(0);
  return [n, setN] as const;
}`;

    const out = await transformModule(source, "/app/useCounter.ts");
    expect(out).not.toBeNull();
    expect(out!.code).toContain(
      'import { setSignature as __figSig } from "virtual:fig-refresh";',
    );
    expect(out!.code).toContain('__figSig(useCounter, "useState{[n,setN]}")');
    expect(out!.code).not.toContain("__figReg");
    expect(out!.code).not.toContain("import.meta.hot");
  });

  it("does not self-accept modules that export non-component values", async () => {
    const source = `export const answer = 42;
export function Counter() {
  return <div />;
}`;

    const out = await transformModule(source, "/app/mixed.tsx");
    expect(out).not.toBeNull();
    expect(out?.code).toContain("__figReg(Counter,");
    expect(out?.code).not.toContain("import.meta.hot.accept");
    expect(out?.code).not.toContain("__figRefresh()");
  });

  it("does not self-accept zero-export entry modules", async () => {
    const source = `import { createRoot } from "@bgub/fig-dom";
function App() {
  return <div />;
}
createRoot(document.getElementById("root")!).render(<App />);`;

    const out = await transformModule(source, "/app/main.tsx");
    expect(out).not.toBeNull();
    expect(out?.code).toContain("__figReg(App,");
    expect(out?.code).not.toContain("import.meta.hot.accept");
    expect(out?.code).not.toContain("__figRefresh()");
  });

  it("strips TypeScript types while preserving JSX", async () => {
    const source = `export type { External } from "./types";
type Props = { label: string };
export { type Props };
export function Badge(props: Props) {
  return <span>{props.label}</span>;
}`;

    const out = await transformModule(source, "/app/Badge.tsx");
    expect(out?.code).not.toContain("type Props");
    expect(out?.code).toContain("<span>");
    expect(out?.code).toContain("__figReg(Badge,");
    expect(out?.code).toContain('__figBoundary(nextModule, ["Badge"])');
  });

  it("parses files containing standard decorators", async () => {
    const source = `@sealed
class Helper {}
export function Panel() {
  return <div />;
}`;

    const out = await transformModule(source, "/app/Panel.tsx");
    expect(out).not.toBeNull();
    expect(out!.code).toContain("__figReg(Panel,");
  });

  it("returns null for modules with no components", async () => {
    const source = `export const value = 42;
export function helper() {
  return value + 1;
}`;
    expect(await transformModule(source, "/app/util.ts")).toBeNull();

    // Mentioning the virtual module id in a comment/string must not trigger a transform.
    const commentSource = `// mentions virtual:fig-refresh
export const value: number = 42;`;
    expect(await transformModule(commentSource, "/app/comment.ts")).toBeNull();
  });
});
