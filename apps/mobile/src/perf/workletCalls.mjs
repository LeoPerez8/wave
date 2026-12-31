/** Desktop-only source guard machinery; never imported by the app. */
import { createRequire } from "node:module";
import { posix } from "node:path";

const require = createRequire(import.meta.url);
/** The classic compiler API, as `sourceAudit.mjs` takes it. */
const ts = createRequire(require.resolve("react-doctor"))("typescript");

const GESTURES = /^use(?:Tap|Pan|Pinch|Rotation|Fling|LongPress|Native|Manual|Hover)Gesture$/;
/** The arguments the Worklets plugin turns into worklets by itself, by the call's name. */
const AUTO = {
  useFrameCallback: [0],
  useAnimatedStyle: [0],
  useAnimatedProps: [0],
  createAnimatedPropAdapter: [0],
  useDerivedValue: [0],
  useAnimatedScrollHandler: [0],
  useAnimatedReaction: [0, 1],
  withTiming: [2, 3],
  withSpring: [2, 3],
  withDecay: [1],
  withRepeat: [3],
  runOnUI: [0],
  scheduleOnUI: [0],
  runOnUISync: [0],
  runOnUIAsync: [0],
};
/** The packages whose functions the UI thread can call. */
const ON_UI = new Set([
  "react-native-gesture-handler",
  "react-native-reanimated",
  "react-native-worklets",
]);
/** What takes a function back to the JS thread. */
const TO_JS = new Set(["scheduleOnRN", "runOnJS"]);
/** Where a path without its extension leads on Android, as Metro looks. */
const ENDINGS = [
  ".android.ts",
  ".android.tsx",
  ".native.ts",
  ".native.tsx",
  ".ts",
  ".tsx",
  "/index.ts",
  "/index.tsx",
];

const bare = (node) => {
  let at = node;
  while (
    at !== undefined &&
    (ts.isParenthesizedExpression(at) ||
      ts.isAsExpression(at) ||
      ts.isSatisfiesExpression(at) ||
      ts.isNonNullExpression(at))
  )
    at = at.expression;
  return at;
};

const calledName = (call) => {
  const callee = bare(call.expression);
  return ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : undefined;
};

const hasDirective = (statements) => {
  for (const statement of statements ?? []) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === "worklet") return true;
  }
  return false;
};

/** Whether [value], as `declared` gives it, is the code of what was declared. */
const isCode = (value) => typeof value === "object" && "kind" in value;

const bindingHas = (name, wanted) =>
  ts.isIdentifier(name)
    ? name.text === wanted
    : name.elements.some(
        (element) => !ts.isOmittedExpression(element) && bindingHas(element.name, wanted),
      );

export const workletCalls = (files) => {
  const parsed = new Map();
  const sourceOf = (file) => {
    let source = parsed.get(file);
    if (source === undefined) {
      source = ts.createSourceFile(
        file,
        files[file],
        ts.ScriptTarget.Latest,
        true,
        file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      parsed.set(file, source);
    }
    return source;
  };
  const fileOf = (from, specifier) => {
    const path = specifier.startsWith(".")
      ? posix.join(posix.dirname(from), specifier)
      : specifier.startsWith("@/")
        ? specifier.slice(2)
        : specifier === "@wave/core"
          ? "@wave/core/index"
          : specifier;
    const stem = path.replace(/\.tsx?$/, "");
    const ending = ENDINGS.find((end) => Object.hasOwn(files, stem + end));
    return ending === undefined ? undefined : stem + ending;
  };

  /** What [file] exports as [name]: the declaration, wherever a barrel took it from. */
  const exported = (file, name, seen = new Set()) => {
    if (file === undefined || seen.has(`${file}#${name}`)) return undefined;
    seen.add(`${file}#${name}`);
    const source = sourceOf(file);
    for (const statement of source.statements) {
      if (!ts.isExportDeclaration(statement)) continue;
      const from = statement.moduleSpecifier && fileOf(file, statement.moduleSpecifier.text);
      const clause = statement.exportClause;
      if (clause === undefined) {
        const found = exported(from, name, seen);
        if (found !== undefined) return found;
      } else if (ts.isNamedExports(clause)) {
        const element = clause.elements.find((each) => each.name.text === name);
        if (element === undefined) continue;
        const original = (element.propertyName ?? element.name).text;
        return statement.moduleSpecifier === undefined
          ? declared(source, original)
          : exported(from, original, seen);
      }
    }
    return declared(source, name);
  };

  /**
   * What the statements of [scope] declare as [name]: a value, the file a namespace is of, the
   * package it is `outside` in, or "unknown" for one not followed.
   */
  const declared = (scope, name) => {
    for (const statement of scope.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body)
        return statement;
      if (ts.isVariableStatement(statement))
        for (const { name: binding, initializer } of statement.declarationList.declarations)
          if (bindingHas(binding, name))
            return ts.isIdentifier(binding) && initializer !== undefined ? initializer : "unknown";
      if (ts.isImportDeclaration(statement) && statement.importClause !== undefined) {
        const { namedBindings, name: whole } = statement.importClause;
        const from = fileOf(scope.fileName, statement.moduleSpecifier.text);
        const outside = { outside: statement.moduleSpecifier.text };
        if (whole?.text === name) return from === undefined ? outside : "unknown";
        if (namedBindings === undefined) continue;
        if (ts.isNamespaceImport(namedBindings)) {
          if (namedBindings.name.text === name)
            return from === undefined ? outside : { namespace: from };
          continue;
        }
        const element = namedBindings.elements.find((each) => each.name.text === name);
        if (element !== undefined)
          return from === undefined
            ? outside
            : (exported(from, (element.propertyName ?? element.name).text) ?? "unknown");
      }
    }
    return undefined;
  };

  /** What [identifier] names where it stands. */
  const resolved = (identifier) => {
    for (let scope = identifier.parent; scope !== undefined; scope = scope.parent) {
      if (
        ts.isFunctionLike(scope) &&
        scope.parameters.some((p) => bindingHas(p.name, identifier.text))
      )
        return "unknown";
      if (
        (ts.isForOfStatement(scope) || ts.isForInStatement(scope) || ts.isForStatement(scope)) &&
        scope.initializer !== undefined &&
        ts.isVariableDeclarationList(scope.initializer) &&
        scope.initializer.declarations.some(({ name }) => bindingHas(name, identifier.text))
      )
        return "unknown";
      if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
        const found = declared(scope, identifier.text);
        if (found !== undefined) return found;
      }
    }
    return "unknown";
  };

  /** The functions [value] may be: through a name, a choice between two and `useCallback`. */
  const functionsOf = (value, depth = 0) => {
    if (!isCode(value) || depth > 8) return [];
    const node = ts.isFunctionDeclaration(value) ? value : bare(value);
    if (ts.isFunctionLike(node)) return [node];
    if (ts.isIdentifier(node)) return functionsOf(resolved(node), depth + 1);
    if (ts.isPropertyAccessExpression(node)) return functionsOf(memberOf(node), depth + 1);
    if (ts.isConditionalExpression(node))
      return [node.whenTrue, node.whenFalse].flatMap((each) => functionsOf(each, depth + 1));
    if (ts.isCallExpression(node) && calledName(node) === "useCallback")
      return functionsOf(node.arguments[0], depth + 1);
    return [];
  };

  /** What `object.name` holds, for a namespace or an object written out. */
  const memberOf = (access) => {
    const from = bare(access.expression);
    if (!ts.isIdentifier(from)) return undefined;
    let value = resolved(from);
    if (value?.namespace !== undefined) return exported(value.namespace, access.name.text);
    if (!isCode(value)) return undefined;
    value = bare(value);
    if (!ts.isObjectLiteralExpression(value)) return undefined;
    const property = value.properties.find(
      (each) => each.name !== undefined && each.name.getText() === access.name.text,
    );
    if (property === undefined) return undefined;
    if (ts.isMethodDeclaration(property)) return property;
    if (ts.isShorthandPropertyAssignment(property)) return resolved(property.name);
    return ts.isPropertyAssignment(property) ? property.initializer : undefined;
  };

  /** The functions of a file the plugin makes worklets, as it is handed them. */
  const automatic = new Map();
  const automaticIn = (source) => {
    let found = automatic.get(source);
    if (found !== undefined) return found;
    found = new Set();
    automatic.set(source, found);
    const take = (argument) => {
      const node = argument && bare(argument);
      if (node === undefined) return;
      if (ts.isIdentifier(node)) {
        const value = resolved(node);
        if (!isCode(value) || value.getSourceFile() !== source) return;
        if (ts.isObjectLiteralExpression(bare(value))) take(value);
        else if (ts.isFunctionLike(bare(value))) found.add(bare(value));
      } else if (ts.isObjectLiteralExpression(node)) {
        const onJs = node.properties.some(
          (each) =>
            ts.isPropertyAssignment(each) &&
            /^(?:runOnJS|disableReanimated)$/.test(each.name.getText()) &&
            each.initializer.kind === ts.SyntaxKind.TrueKeyword,
        );
        if (onJs) return;
        for (const each of node.properties)
          if (ts.isMethodDeclaration(each)) found.add(each);
          else if (ts.isPropertyAssignment(each) && !ts.isObjectLiteralExpression(each.initializer))
            take(each.initializer);
      } else if (ts.isFunctionLike(node)) found.add(node);
    };
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const name = calledName(node);
        const taken = name !== undefined && (GESTURES.test(name) ? [0] : AUTO[name]);
        for (const at of (Array.isArray(taken) && taken) || []) take(node.arguments[at]);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  };

  const isWorklet = (fn) => {
    for (let at = fn; at !== undefined; at = at.parent) {
      if (ts.isSourceFile(at)) return hasDirective(at.statements);
      // What a worklet makes runs where it does.
      if (
        ts.isFunctionLike(at) &&
        ((at.body !== undefined && hasDirective(at.body.statements)) ||
          automaticIn(at.getSourceFile()).has(at))
      )
        return true;
    }
    return false;
  };

  const found = new Set();
  const report = (node) => {
    if (functionsOf(node).some((fn) => !isWorklet(fn)))
      found.add(`${node.getSourceFile().fileName}: ${node.getText()}`);
  };
  const isOutside = (callee) => {
    const from = ts.isPropertyAccessExpression(callee) ? bare(callee.expression) : callee;
    const value = ts.isIdentifier(from) ? resolved(from) : undefined;
    return value?.outside !== undefined && !ON_UI.has(value.outside);
  };
  const walk = (node) => {
    if (ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node)) {
      const callee = bare(node.expression);
      if (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)) {
        report(callee);
        if (isOutside(callee)) found.add(`${node.getSourceFile().fileName}: ${callee.getText()}`);
      }
      if (TO_JS.has(calledName(node))) {
        node.arguments.slice(1).forEach(walk);
        return;
      }
      for (const argument of node.arguments) if (ts.isIdentifier(argument)) report(argument);
    }
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.initializer))
      report(node.initializer);
    if (ts.isShorthandPropertyAssignment(node)) report(node.name);
    ts.forEachChild(node, walk);
  };
  for (const [file, text] of Object.entries(files)) {
    if (!/["']worklet["']|useAnimated|useDerived|Gesture|\bwith[A-Z]|OnUI/.test(text)) continue;
    const roots = (node) => {
      if (ts.isFunctionLike(node) && node.body !== undefined && isWorklet(node)) walk(node.body);
      else ts.forEachChild(node, roots);
    };
    roots(sourceOf(file));
  }
  return [...found].sort();
};
