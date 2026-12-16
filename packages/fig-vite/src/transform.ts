import * as babel from "@babel/core";
import type { InputOptions, NodePath, PluginObject } from "@babel/core";
import presetTypescript from "@babel/preset-typescript";

interface FunctionRecord {
  fnPath: NodePath;
  isComponent: boolean;
  isCustomHook: boolean;
  name: string;
}

interface SignatureResult {
  forceReset: boolean;
  signature: string;
}

// Babel visitor: find top-level component declarations (PascalCase functions),
// then inject calls to the Fig refresh runtime + a self-accepting HMR boundary.
// Emits register/setSignature directly (no react-refresh global protocol).
function figRefreshBabelPlugin(moduleId: string): PluginObject {
  const t = babel.types;
  const template = babel.template;

  return {
    name: "fig-refresh",
    visitor: {
      Program: {
        exit(path) {
          const functions = new Map<string, FunctionRecord>();

          for (const statement of path.get("body")) {
            const declaration =
              statement.isExportNamedDeclaration() ||
              statement.isExportDefaultDeclaration()
                ? statement.get("declaration")
                : statement;
            if (
              declaration.isFunctionDeclaration() ||
              declaration.isVariableDeclaration()
            ) {
              collectFunction(declaration, functions);
            }
          }

          const components = [...functions.values()].filter(
            (record) => record.isComponent,
          );
          if (components.length === 0) return;

          const canSelfAccept = exportsOnlyComponents(path.node, functions);
          const signatures = components.map((component) =>
            signatureFor(component, [component.name]),
          );

          path.node.body.unshift(
            template.statement.ast(
              canSelfAccept
                ? `import { register as __figReg, setSignature as __figSig, enqueueRefresh as __figRefresh } from "virtual:fig-refresh";`
                : `import { register as __figReg, setSignature as __figSig } from "virtual:fig-refresh";`,
            ),
          );

          const tail = [];
          for (let i = 0; i < components.length; i++) {
            const component = components[i];
            const { forceReset, signature } = signatures[i];
            tail.push(
              template.statement.ast(
                `__figReg(${component.name}, ${JSON.stringify(
                  `${moduleId}#${component.name}`,
                )});`,
              ),
            );
            tail.push(
              template.statement.ast(
                forceReset
                  ? `__figSig(${component.name}, ${JSON.stringify(
                      signature,
                    )}, true);`
                  : `__figSig(${component.name}, ${JSON.stringify(
                      signature,
                    )});`,
              ),
            );
          }
          if (canSelfAccept) {
            tail.push(
              template.statement.ast(
                `if (import.meta.hot) { import.meta.hot.accept(); __figRefresh(); }`,
              ),
            );
          }
          path.node.body.push(...(tail as never[]));

          function collectFunction(
            declaration:
              | NodePath<babel.types.FunctionDeclaration>
              | NodePath<babel.types.VariableDeclaration>,
            into: Map<string, FunctionRecord>,
          ): void {
            if (declaration.isFunctionDeclaration()) {
              const id = declaration.node.id;
              if (id != null) {
                const isComponent = isComponentName(id.name);
                const isCustomHook = isCustomHookName(id.name);
                if (isComponent || isCustomHook) {
                  into.set(id.name, {
                    fnPath: declaration,
                    isComponent,
                    isCustomHook,
                    name: id.name,
                  });
                }
              }
              return;
            }

            for (const declarator of declaration.get("declarations")) {
              const id = declarator.node.id;
              const init = declarator.node.init;
              if (
                t.isIdentifier(id) &&
                init != null &&
                (t.isArrowFunctionExpression(init) ||
                  t.isFunctionExpression(init))
              ) {
                const isComponent = isComponentName(id.name);
                const isCustomHook = isCustomHookName(id.name);
                if (!isComponent && !isCustomHook) continue;
                into.set(id.name, {
                  fnPath: declarator.get("init") as NodePath,
                  isComponent,
                  isCustomHook,
                  name: id.name,
                });
              }
            }
          }

          function signatureFor(
            record: FunctionRecord,
            stack: string[],
          ): SignatureResult {
            const hookNames: string[] = [];
            let forceReset = false;

            record.fnPath.traverse({
              CallExpression(call) {
                if (call.getFunctionParent()?.node !== record.fnPath.node) {
                  return;
                }

                const callee = call.node.callee;
                const hookName = hookCallName(callee);
                if (hookName === null) {
                  return;
                }

                hookNames.push(hookName);
                const hookRecord = functions.get(hookName);
                if (hookRecord?.isCustomHook !== true) {
                  if (!isBuiltinFigHookName(hookName)) forceReset = true;
                  return;
                }

                if (stack.includes(hookName)) {
                  forceReset = true;
                  return;
                }

                const nested = signatureFor(hookRecord, [...stack, hookName]);
                forceReset = forceReset || nested.forceReset;
                if (nested.signature !== "") {
                  hookNames.push(
                    ...nested.signature.split("\n").map((line) => `>${line}`),
                  );
                }
              },
            });

            return { forceReset, signature: hookNames.join("\n") };
          }

          function hookCallName(
            callee:
              | babel.types.Expression
              | babel.types.Import
              | babel.types.Super
              | babel.types.V8IntrinsicIdentifier,
          ): string | null {
            if (t.isIdentifier(callee)) {
              return isCustomHookName(callee.name) ? callee.name : null;
            }
            if (
              t.isMemberExpression(callee) &&
              !callee.computed &&
              t.isIdentifier(callee.property) &&
              isCustomHookName(callee.property.name)
            ) {
              return callee.property.name;
            }
            return null;
          }

          function exportsOnlyComponents(
            program: babel.types.Program,
            records: Map<string, FunctionRecord>,
          ): boolean {
            for (const statement of program.body) {
              if (t.isExportNamedDeclaration(statement)) {
                if (statement.exportKind === "type") continue;
                if (statement.declaration != null) {
                  if (
                    !declarationExportsOnlyComponents(
                      statement.declaration,
                      records,
                    )
                  ) {
                    return false;
                  }
                  continue;
                }

                if (statement.source != null) {
                  for (const specifier of statement.specifiers) {
                    if (
                      "exportKind" in specifier &&
                      specifier.exportKind === "type"
                    ) {
                      continue;
                    }
                    return false;
                  }
                  continue;
                }

                for (const specifier of statement.specifiers) {
                  if (!t.isExportSpecifier(specifier)) return false;
                  if (specifier.exportKind === "type") continue;
                  if (records.get(specifier.local.name)?.isComponent !== true) {
                    return false;
                  }
                }
                continue;
              }

              if (t.isExportDefaultDeclaration(statement)) {
                const declaration = statement.declaration;
                if (t.isFunctionDeclaration(declaration)) {
                  const id = declaration.id;
                  if (id == null || !isComponentName(id.name)) return false;
                  continue;
                }
                if (
                  t.isIdentifier(declaration) &&
                  records.get(declaration.name)?.isComponent === true
                ) {
                  continue;
                }
                return false;
              }

              if (t.isExportAllDeclaration(statement)) return false;
            }

            return true;
          }

          function declarationExportsOnlyComponents(
            declaration: babel.types.Declaration,
            records: Map<string, FunctionRecord>,
          ): boolean {
            if (t.isFunctionDeclaration(declaration)) {
              const id = declaration.id;
              return id != null && records.get(id.name)?.isComponent === true;
            }

            if (!t.isVariableDeclaration(declaration)) return false;

            for (const declarator of declaration.declarations) {
              if (!t.isIdentifier(declarator.id)) return false;
              if (records.get(declarator.id.name)?.isComponent !== true) {
                return false;
              }
            }
            return true;
          }
        },
      },
    },
  };
}

function isComponentName(name: string): boolean {
  const first = name[0];
  return first !== undefined && first >= "A" && first <= "Z";
}

function isCustomHookName(name: string): boolean {
  return /^use[A-Z]/.test(name);
}

function isBuiltinFigHookName(name: string): boolean {
  return (
    name === "useActionState" ||
    name === "useBeforeLayout" ||
    name === "useBeforePaint" ||
    name === "useCallback" ||
    name === "useSyncExternalStore" ||
    name === "useId" ||
    name === "useDeferredValue" ||
    name === "useMemo" ||
    name === "useOptimistic" ||
    name === "useReactive" ||
    name === "useStableEvent" ||
    name === "useState" ||
    name === "useTransition"
  );
}

// Transform a single module. Returns null when it has no components (so the
// caller leaves it for the regular pipeline).
export async function transformModule(code: string, id: string) {
  const result = await babel.transformAsync(code, {
    ...transformOptions(id),
    plugins: [figRefreshBabelPlugin(id) as babel.PluginItem],
  });

  if (result?.code == null || !result.code.includes("virtual:fig-refresh")) {
    return null;
  }
  return { code: result.code, map: mutableSourceMap(result.map) };
}

function mutableSourceMap(map: babel.FileResult["map"]) {
  if (map === null) return undefined;
  return {
    ...map,
    ignoreList: map.ignoreList ? [...map.ignoreList] : undefined,
    names: [...map.names],
    sources: [...map.sources],
    sourcesContent:
      map.sourcesContent === undefined ? undefined : [...map.sourcesContent],
  };
}

function transformOptions(id: string): InputOptions {
  return {
    babelrc: false,
    configFile: false,
    filename: id,
    sourceMaps: true,
    presets: [
      [
        presetTypescript,
        {
          ignoreExtensions: true,
          onlyRemoveTypeImports: true,
        },
      ],
    ],
    parserOpts: { plugins: id.endsWith("x") ? ["jsx"] : [] },
  };
}
