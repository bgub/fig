import * as babel from "@babel/core";
import type { InputOptions, NodePath, PluginObject } from "@babel/core";
import presetTypescript from "@babel/preset-typescript";

const t = babel.types;
const buildHmrBoundary = babel.template.statement(
  `if (import.meta.hot) {
  import.meta.hot.accept((nextModule) => {
    if (!nextModule) return;
    if (!__figBoundary(nextModule, %%exports%%)) {
      import.meta.hot.invalidate("Fig Fast Refresh: exports changed or include non-components");
      return;
    }
    __figRefresh();
  });
}`,
  { syntacticPlaceholders: true },
);

type FunctionKind = "component" | "hook";

interface FunctionRecord {
  fnPath: NodePath;
  kind: FunctionKind;
  name: string;
  registrationName: string;
}

interface SignatureResult {
  customHooks: babel.types.Expression[];
  forceReset: boolean;
  signature: string;
}

interface HookCallInfo {
  isMember: boolean;
  name: string;
}

type Callee = babel.types.CallExpression["callee"];

const STATEFUL_HOOKS = new Set([
  "useActionState",
  "useDeferredValue",
  "useOptimistic",
  "useState",
]);

const BUILTIN_HOOKS = new Set([
  "useActionState",
  "useBeforeLayout",
  "useBeforePaint",
  "useCallback",
  "useDeferredValue",
  "useId",
  "useMemo",
  "useOptimistic",
  "useReactive",
  "useStableEvent",
  "useState",
  "useSyncExternalStore",
  "useTransition",
]);

// Babel visitor: find top-level component and custom-hook declarations, then
// inject Fig refresh registration/signatures + a validating self-accepting HMR
// boundary for component-only modules.
// Emits register/setSignature directly (no react-refresh global protocol).
function figRefreshBabelPlugin(
  moduleId: string,
  onTransform: () => void,
): PluginObject {
  return {
    name: "fig-refresh",
    visitor: {
      Program: {
        exit(path) {
          const functions = collectTopLevelFunctions(path);
          const components: FunctionRecord[] = [];
          const customHooks: FunctionRecord[] = [];
          for (const record of functions.values()) {
            if (record.kind === "component") components.push(record);
            else customHooks.push(record);
          }
          if (components.length === 0 && customHooks.length === 0) return;

          onTransform();

          const exportedNames =
            components.length > 0
              ? collectExportedComponentNames(path.node, functions)
              : null;
          const canSelfAccept = exportedNames !== null;

          path.node.body.unshift(
            runtimeImportStatement(components.length > 0, canSelfAccept),
          );

          const tail: babel.types.Statement[] = [];
          for (const hook of customHooks) {
            tail.push(
              signatureStatement(
                hook.name,
                signatureFor(hook, functions, path.scope, [hook.name]),
              ),
            );
          }
          for (const component of components) {
            tail.push(
              registerStatement(
                component.name,
                `${moduleId}#${component.registrationName}`,
              ),
              signatureStatement(
                component.name,
                signatureFor(component, functions, path.scope, [
                  component.name,
                ]),
              ),
            );
          }
          if (canSelfAccept) {
            tail.push(hmrBoundaryStatement(exportedNames));
          }
          path.node.body.push(...tail);
        },
      },
    },
  };
}

function collectTopLevelFunctions(
  programPath: NodePath<babel.types.Program>,
): Map<string, FunctionRecord> {
  const functions = new Map<string, FunctionRecord>();

  const recordFunction = (name: string, fnPath: NodePath): void => {
    const kind = functionKind(name);
    if (kind !== null) {
      functions.set(name, { fnPath, kind, name, registrationName: name });
    }
  };

  for (const statement of programPath.get("body")) {
    if (statement.isExportDefaultDeclaration()) {
      const declaration = statement.get("declaration");
      const anonymousInit = anonymousDefaultInit(declaration);
      if (anonymousInit !== null) {
        if (looksLikeAnonymousComponent(declaration)) {
          const id = programPath.scope.generateUidIdentifier("figDefault");
          const [varDecl] = statement.replaceWithMultiple([
            t.variableDeclaration("const", [
              t.variableDeclarator(id, anonymousInit),
            ]),
            t.exportDefaultDeclaration(t.identifier(id.name)),
          ]);
          const initPath = (
            varDecl as NodePath<babel.types.VariableDeclaration>
          )
            .get("declarations")[0]
            .get("init") as NodePath;
          functions.set(id.name, {
            fnPath: initPath,
            kind: "component",
            name: id.name,
            registrationName: "default",
          });
        }
        continue;
      }
      if (declaration.isFunctionDeclaration() && declaration.node.id != null) {
        recordFunction(declaration.node.id.name, declaration);
      }
      continue;
    }

    const declaration = statement.isExportNamedDeclaration()
      ? statement.get("declaration")
      : statement;
    if (declaration.isFunctionDeclaration() && declaration.node.id != null) {
      recordFunction(declaration.node.id.name, declaration);
    } else if (declaration.isVariableDeclaration()) {
      for (const declarator of declaration.get("declarations")) {
        const id = declarator.node.id;
        const init = declarator.node.init;
        if (
          t.isIdentifier(id) &&
          (t.isArrowFunctionExpression(init) || t.isFunctionExpression(init))
        ) {
          recordFunction(id.name, declarator.get("init") as NodePath);
        }
      }
    }
  }

  return functions;
}

function anonymousDefaultInit(
  path: NodePath,
): babel.types.ArrowFunctionExpression | babel.types.FunctionExpression | null {
  if (path.isArrowFunctionExpression()) return path.node;
  if (path.isFunctionExpression()) {
    return path.node.id == null ? path.node : null;
  }
  if (path.isFunctionDeclaration() && path.node.id == null) {
    return t.functionExpression(
      null,
      path.node.params,
      path.node.body,
      path.node.generator,
      path.node.async,
    );
  }
  return null;
}

function looksLikeAnonymousComponent(fnPath: NodePath): boolean {
  let found = false;
  fnPath.traverse({
    "JSXElement|JSXFragment"(jsxPath) {
      if (jsxPath.getFunctionParent()?.node !== fnPath.node) return;
      found = true;
      jsxPath.stop();
    },
    CallExpression(call) {
      if (call.getFunctionParent()?.node !== fnPath.node) return;
      if (hookCallInfo(call.node.callee) !== null) {
        found = true;
        call.stop();
      }
    },
  });
  return found;
}

function signatureFor(
  record: FunctionRecord,
  functions: Map<string, FunctionRecord>,
  programScope: NodePath["scope"],
  stack: string[],
): SignatureResult {
  const hookNames: string[] = [];
  const customHooks: babel.types.Expression[] = [];
  let forceReset = false;

  record.fnPath.traverse({
    CallExpression(call) {
      if (call.getFunctionParent()?.node !== record.fnPath.node) return;

      const callee = call.node.callee;
      const info = hookCallInfo(callee);
      if (info === null) return;

      const key = STATEFUL_HOOKS.has(info.name) ? bindingKey(call) : null;
      hookNames.push(key === null ? info.name : `${info.name}{${key}}`);

      const hookRecord = info.isMember ? undefined : functions.get(info.name);
      if (hookRecord?.kind !== "hook") {
        if (!BUILTIN_HOOKS.has(info.name)) {
          if (isModuleScopedCallee(callee, call.scope, programScope)) {
            customHooks.push(t.cloneNode(callee, true));
          } else {
            forceReset = true;
          }
        }
        return;
      }

      if (stack.includes(info.name)) {
        forceReset = true;
        return;
      }

      const nested = signatureFor(hookRecord, functions, programScope, [
        ...stack,
        info.name,
      ]);
      forceReset = forceReset || nested.forceReset;
      customHooks.push(...nested.customHooks);
      if (nested.signature !== "") {
        hookNames.push(
          ...nested.signature.split("\n").map((line) => `>${line}`),
        );
      }
    },
  });

  return { customHooks, forceReset, signature: hookNames.join("\n") };
}

function isModuleScopedCallee(
  callee: Callee,
  callScope: NodePath["scope"],
  programScope: NodePath["scope"],
): callee is babel.types.Expression {
  let cursor: babel.types.Node = callee;
  while (t.isMemberExpression(cursor)) {
    if (cursor.computed || !t.isIdentifier(cursor.property)) return false;
    cursor = cursor.object;
  }
  if (!t.isIdentifier(cursor)) return false;
  const programBinding = programScope.getOwnBinding(cursor.name);
  return (
    programBinding !== undefined &&
    callScope.getBinding(cursor.name) === programBinding
  );
}

function hookCallInfo(callee: Callee): HookCallInfo | null {
  if (t.isIdentifier(callee)) {
    return isCustomHookName(callee.name)
      ? { isMember: false, name: callee.name }
      : null;
  }
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.property) &&
    isCustomHookName(callee.property.name)
  ) {
    return { isMember: true, name: callee.property.name };
  }
  return null;
}

function bindingKey(call: NodePath<babel.types.CallExpression>): string | null {
  const parent = call.parent;
  if (t.isVariableDeclarator(parent) && parent.init === call.node) {
    return serializePattern(parent.id);
  }
  if (t.isAssignmentExpression(parent) && parent.right === call.node) {
    return serializePattern(parent.left);
  }
  return null;
}

function serializePattern(node: babel.types.Node | null): string | null {
  if (node === null) return null;
  if (t.isIdentifier(node)) return node.name;
  if (t.isArrayPattern(node)) {
    return `[${node.elements.map((el) => serializePattern(el) ?? "").join(",")}]`;
  }
  if (t.isObjectPattern(node)) {
    const parts = node.properties.map((prop) => {
      if (t.isRestElement(prop)) {
        return `...${serializePattern(prop.argument) ?? ""}`;
      }
      const key = t.isIdentifier(prop.key)
        ? prop.key.name
        : t.isStringLiteral(prop.key)
          ? prop.key.value
          : "";
      const value = serializePattern(prop.value) ?? "";
      return key === value ? key : `${key}:${value}`;
    });
    return `{${parts.join(",")}}`;
  }
  if (t.isRestElement(node)) {
    return `...${serializePattern(node.argument) ?? ""}`;
  }
  if (t.isAssignmentPattern(node)) return serializePattern(node.left);
  return null;
}

function collectExportedComponentNames(
  program: babel.types.Program,
  records: Map<string, FunctionRecord>,
): string[] | null {
  const exportedNames: string[] = [];
  const isRegisteredComponent = (name: string): boolean =>
    records.get(name)?.kind === "component";

  for (const statement of program.body) {
    if (t.isExportNamedDeclaration(statement)) {
      if (statement.source != null) return null;
      if (statement.declaration != null) {
        const decl = statement.declaration;
        if (t.isFunctionDeclaration(decl)) {
          if (decl.id == null || !isRegisteredComponent(decl.id.name)) {
            return null;
          }
          exportedNames.push(decl.id.name);
        } else if (t.isVariableDeclaration(decl)) {
          for (const declarator of decl.declarations) {
            if (
              !t.isIdentifier(declarator.id) ||
              !isRegisteredComponent(declarator.id.name)
            ) {
              return null;
            }
            exportedNames.push(declarator.id.name);
          }
        } else {
          return null;
        }
        continue;
      }

      for (const specifier of statement.specifiers) {
        if (!t.isExportSpecifier(specifier)) return null;
        if (!isRegisteredComponent(specifier.local.name)) return null;
        exportedNames.push(
          t.isIdentifier(specifier.exported)
            ? specifier.exported.name
            : specifier.exported.value,
        );
      }
      continue;
    }

    if (t.isExportDefaultDeclaration(statement)) {
      const decl = statement.declaration;
      const name = t.isFunctionDeclaration(decl)
        ? decl.id?.name
        : t.isIdentifier(decl)
          ? decl.name
          : undefined;
      if (name === undefined || !isRegisteredComponent(name)) return null;
      exportedNames.push("default");
      continue;
    }

    if (t.isExportAllDeclaration(statement)) return null;
  }

  return exportedNames.length > 0 ? exportedNames : null;
}

function runtimeImportStatement(
  hasComponents: boolean,
  canSelfAccept: boolean,
): babel.types.Statement {
  const bindings: Array<[string, string]> = !hasComponents
    ? [["setSignature", "__figSig"]]
    : canSelfAccept
      ? [
          ["register", "__figReg"],
          ["setSignature", "__figSig"],
          ["enqueueRefresh", "__figRefresh"],
          ["isRefreshBoundary", "__figBoundary"],
        ]
      : [
          ["register", "__figReg"],
          ["setSignature", "__figSig"],
        ];
  return t.importDeclaration(
    bindings.map(([imported, local]) =>
      t.importSpecifier(t.identifier(local), t.identifier(imported)),
    ),
    t.stringLiteral("virtual:fig-refresh"),
  );
}

function registerStatement(name: string, id: string): babel.types.Statement {
  return t.expressionStatement(
    t.callExpression(t.identifier("__figReg"), [
      t.identifier(name),
      t.stringLiteral(id),
    ]),
  );
}

function signatureStatement(
  name: string,
  result: SignatureResult,
): babel.types.Statement {
  const args: babel.types.Expression[] = [
    t.identifier(name),
    t.stringLiteral(result.signature),
  ];
  if (result.forceReset) {
    args.push(t.booleanLiteral(true));
  } else if (result.customHooks.length > 0) {
    args.push(
      t.booleanLiteral(false),
      t.arrowFunctionExpression([], t.arrayExpression(result.customHooks)),
    );
  }
  return t.expressionStatement(
    t.callExpression(t.identifier("__figSig"), args),
  );
}

function hmrBoundaryStatement(exportedNames: string[]): babel.types.Statement {
  return buildHmrBoundary({
    exports: t.arrayExpression(
      exportedNames.map((name) => t.stringLiteral(name)),
    ),
  });
}

function functionKind(name: string): FunctionKind | null {
  const first = name[0];
  if (first !== undefined && first >= "A" && first <= "Z") return "component";
  return isCustomHookName(name) ? "hook" : null;
}

function isCustomHookName(name: string): boolean {
  return /^use[A-Z]/.test(name);
}

// Transform a single module. Returns null when it has no components or custom
// hooks (so the caller leaves it for the regular pipeline).
export async function transformModule(
  code: string,
  filename: string,
  moduleId = filename,
) {
  let didTransform = false;
  const result = await babel.transformAsync(code, {
    ...transformOptions(filename),
    plugins: [
      figRefreshBabelPlugin(moduleId, () => {
        didTransform = true;
      }) as babel.PluginItem,
    ],
  });

  if (!didTransform || result?.code == null) {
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

function transformOptions(filename: string): InputOptions {
  return {
    babelrc: false,
    configFile: false,
    filename,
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
    parserOpts: {
      plugins: filename.endsWith("x") ? ["jsx", "decorators"] : ["decorators"],
    },
  };
}
