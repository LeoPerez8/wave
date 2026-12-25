// Whether a change to a test file only adds tests: what the CI quality loop may put in a PR. New
// code may use what decides a test (assert, node:test, process) only in the ways listed here, so a
// new way around them is refused rather than missed. prove.ts also checks that every test there
// was still passes.
import { ts } from "./bugs.ts";

type Node = {
  readonly kind: number;
  readonly text: string;
  readonly parent: Node;
  readonly statements: readonly Node[];
  readonly expression: Node;
  readonly arguments: readonly Node[];
  readonly parameters: readonly Node[];
  readonly properties: readonly Node[];
  readonly type?: Node;
  readonly name?: Node;
  readonly propertyName?: Node;
  readonly isTypeOnly?: boolean;
  readonly moduleSpecifier: Node;
  readonly importClause?: {
    readonly isTypeOnly: boolean;
    readonly name?: Node;
    readonly namedBindings?: Node & { readonly elements?: readonly Node[] };
  };
  readonly getText: () => string;
};

const TESTS = new Set(["test", "it", "describe", "suite", "default"]);
const HOOKS = new Set(["before", "beforeEach", "after", "afterEach"]);
/** What keeps a test from running or from failing. */
const LOOSENS = new Set(["skip", "todo", "only", "runOnly", "expectFailure"]);
const SAFE_OF_PROCESS = new Set(
  "arch argv cpuUsage cwd env execPath hrtime memoryUsage pid platform version versions".split(" "),
);
/** Modules that lead to assert, the runner or the process by another name. */
const LEADS_AROUND = /^(?:node:)?(?:process|module|vm|inspector|worker_threads)(?:\/|$)/;
const DECIDES = /^(?:node:)?(?:assert|test)(?:\/|$)/;
const SILENCED = /@ts-(?:ignore|expect-error|nocheck)|(?:oxlint|eslint)-disable/g;
const MARKER = /^\/\/ ci: \w+/gm;

type Import = {
  readonly from: string;
  /** "nothing" for a bare import, "default", "*" or the name the module gives it. */
  readonly imported: string;
  readonly local: string;
  readonly isType: boolean;
};

const importsOf = ({ importClause: clause, moduleSpecifier: { text: from } }: Node): Import[] => {
  if (clause === undefined) return [{ from, imported: "nothing", local: "", isType: false }];
  const { isTypeOnly, name, namedBindings: bindings } = clause;
  const one = (imported: string, local: string, isType = isTypeOnly): Import => ({
    from,
    imported,
    local,
    isType,
  });
  return [
    ...(name === undefined ? [] : [one("default", name.text)]),
    ...(bindings?.elements?.map((element) =>
      one(
        element.propertyName?.text ?? element.name!.text,
        element.name!.text,
        isTypeOnly || element.isTypeOnly === true,
      ),
    ) ?? (bindings === undefined ? [] : [one("*", bindings.name!.text)])),
  ];
};

const keyOf = ({ from, imported, local, isType }: Import): string =>
  `${isType ? "type " : ""}${imported}${local === imported || local === "" ? "" : ` as ${local}`} from ${from}`;

const read = (source: string) => {
  const { statements } = ts.createSourceFile("a.ts", source, ts.ScriptTarget.Latest, true) as Node;
  return {
    imports: new Map(
      statements
        .filter((node) => ts.isImportDeclaration(node))
        .flatMap(importsOf)
        .map((one) => [keyOf(one), one]),
    ),
    rest: statements.filter((node) => !ts.isImportDeclaration(node)),
  };
};

const countOf = (source: string, pattern: RegExp): number => [...source.matchAll(pattern)].length;

/** What node:test gives, by its name here. */
const runnerOf = (imports: Iterable<Import>): Map<string, string> =>
  new Map(
    [...imports]
      .filter(({ from, isType }) => !isType && /^(?:node:)?test(?:\/|$)/.test(from))
      .map(({ imported, local }) => [local, imported]),
  );

const isTestCall = (node: Node, runner: ReadonlyMap<string, string>): boolean =>
  ts.isExpressionStatement(node) &&
  ts.isCallExpression(node.expression) &&
  TESTS.has(runner.get(node.expression.expression.text) ?? "");

const isDeclaration = (node: Node): boolean =>
  ts.isVariableStatement(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  ts.isInterfaceDeclaration(node);

const isFunction = (node: Node): boolean =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

const walk = (node: Node, visit: (at: Node) => void): void => {
  visit(node);
  ts.forEachChild(node, (child: Node) => walk(child, visit));
};

/** Whether [at] stands for a value, and isn't the name of a property or only in a type. */
const isReference = (at: Node): boolean => {
  if (!ts.isIdentifier(at)) return false;
  const { parent } = at;
  if (
    (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) &&
    parent.name === at
  )
    return false;
  for (let up = parent; up !== undefined && !ts.isStatement(up); up = up.parent)
    if (ts.isTypeNode(up) && !ts.isExpressionWithTypeArguments(up)) return false;
  return true;
};

/** The property read from [at], or null when it is used in any other way. */
const propertyOf = (at: Node): string | null =>
  ts.isPropertyAccessExpression(at.parent) && at.parent.expression === at
    ? at.parent.name!.text
    : null;

/** Whether [at] is only called, itself or something in it: `a()`, `a.b()`, `a.b.c()`. */
const isOnlyCalled = (at: Node): boolean => {
  let whole = at;
  while (propertyOf(whole) !== null) whole = whole.parent;
  return ts.isCallExpression(whole.parent) && whole.parent.expression === whole;
};

const isInDescribe = (at: Node, runner: ReadonlyMap<string, string>): boolean => {
  for (let up = at.parent; up !== undefined; up = up.parent)
    if (
      isFunction(up) &&
      ts.isCallExpression(up.parent) &&
      /^(?:describe|suite)$/.test(runner.get(up.parent.expression.text) ?? "")
    )
      return true;
  return false;
};

/** What in [node] could loosen a test: this one, or those there were. */
const loosening = (node: Node, imports: readonly Import[]): string[] => {
  const runner = runnerOf(imports);
  const asserts = new Set(
    imports.flatMap(({ from, isType, local }) =>
      !isType && DECIDES.test(from) && !runner.has(local) ? [local] : [],
    ),
  );
  const startsTest = (call: Node): boolean =>
    ts.isCallExpression(call) &&
    (TESTS.has(runner.get(call.expression.text) ?? "") ||
      (ts.isPropertyAccessExpression(call.expression) &&
        call.expression.name!.text === "test" &&
        contexts.has(call.expression.expression.text)));
  /** The names a test's own context goes by. */
  const contexts = new Set<string>();
  const found: string[] = [];
  walk(node, (at) => {
    if (!isFunction(at) && !ts.isFunctionDeclaration(at)) return;
    for (const parameter of at.parameters) {
      const isContext =
        /\b(?:Test|Suite)Context\b/.test(parameter.type?.getText() ?? "") ||
        (parameter === at.parameters[0] && startsTest(at.parent));
      if (!isContext) continue;
      if (ts.isIdentifier(parameter.name)) contexts.add(parameter.name!.text);
      else found.push("takes the test's context apart");
    }
  });

  const why = (at: Node): string | null => {
    const name = at.text;
    const property = propertyOf(at);
    const used = property === null ? name : `${name}.${property}`;
    if (asserts.has(name)) return isOnlyCalled(at) ? null : `uses ${name} other than to assert`;
    const given = runner.get(name);
    if (given !== undefined) {
      const isHook = HOOKS.has(property ?? given);
      const isPlain = property === null && TESTS.has(given);
      return isOnlyCalled(at) && (isPlain || (isHook && isInDescribe(at, runner)))
        ? null
        : `uses ${used}`;
    }
    if (contexts.has(name)) {
      if (property !== null) return LOOSENS.has(property) ? `uses ${used}` : null;
      const { parent } = at;
      return ts.isParameter(parent) || ts.isCallExpression(parent)
        ? null
        : `uses ${name} other than as the test's context`;
    }
    if (name === "process")
      return property !== null && SAFE_OF_PROCESS.has(property) ? null : `uses ${used}`;
    if (name === "globalThis" || name === "global") {
      const { parent } = at;
      // t.mock.method(globalThis, "fetch"), which ends with the test.
      const mocked =
        ts.isCallExpression(parent) && /^\w+\.mock\.\w+$/.test(parent.expression.getText())
          ? parent.arguments[1]?.text
          : undefined;
      const reached = property ?? mocked ?? "process";
      return reached === "process" ? `uses ${used}` : null;
    }
    return name === "eval" || name === "Function" || name === "require" ? `uses ${name}` : null;
  };

  walk(node, (at) => {
    if (isReference(at)) {
      const said = why(at);
      if (said !== null) found.push(said);
    }
    // A function's constructor runs any text as code.
    if (ts.isPropertyAccessExpression(at) && at.name!.text === "constructor")
      found.push("uses a constructor property");
    if (!ts.isCallExpression(at)) return;
    if (at.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [module] = at.arguments;
      const from = module !== undefined && ts.isStringLiteralLike(module) ? module.text : null;
      if (from === null || DECIDES.test(from) || LEADS_AROUND.test(from))
        found.push(`imports ${from ?? "a module it doesn't name"}`);
    }
    if (!startsTest(at)) return;
    const [, ...others] = at.arguments;
    for (const one of others)
      if (ts.isObjectLiteralExpression(one)) {
        for (const option of one.properties)
          if (option.name?.text === undefined || LOOSENS.has(option.name.text))
            found.push(`uses the option ${option.getText()}`);
      } else if (one !== others.at(-1)) found.push(`uses the options ${one.getText()}`);
  });
  return found;
};

/** The names [node], a declaration, gives the whole file. */
const declaredBy = (node: Node): string[] => {
  if (!ts.isVariableStatement(node)) return node.name === undefined ? [] : [node.name.text];
  const names: string[] = [];
  walk(node, (at) => {
    if (isFunction(at)) return;
    if ((ts.isVariableDeclaration(at) || ts.isBindingElement(at)) && ts.isIdentifier(at.name))
      names.push(at.name!.text);
  });
  return names;
};

/**
 * What stops the change of a test file from [before] (null for a new file) to [after] from being
 * only new tests, and how many it adds. Every statement there was has to stay as it is, in order; a
 * new one is a test, or something a test uses.
 */
export const readAdditions = (
  before: string | null,
  after: string,
): { readonly refused: readonly string[]; readonly tests: number } => {
  const old = read(before ?? "");
  const now = read(after);
  const refused: string[] = [];
  const usedBefore = new Set<string>();
  const ownNames = new Set<string>();
  for (const node of old.rest)
    walk(node, (at) => {
      if (isReference(at)) usedBefore.add(at.text);
      if (ts.isParameter(at) || ts.isVariableDeclaration(at) || ts.isBindingElement(at))
        ownNames.add(at.name!.text);
    });
  const takesName = (name: string): void => {
    if (usedBefore.has(name) && !ownNames.has(name))
      refused.push(`gives ${name}, which the tests there were use, a new meaning`);
  };
  for (const name of old.imports.keys())
    if (!now.imports.has(name)) refused.push(`no longer imports ${name}`);
  for (const [name, one] of now.imports) {
    if (old.imports.has(name)) continue;
    if (one.imported === "nothing")
      refused.push(`imports ${name}: what that does would reach the other tests`);
    if (LEADS_AROUND.test(one.from) && !one.isType) refused.push(`imports ${name}`);
    takesName(one.local);
  }
  const imports = [...now.imports.values()];
  const runner = runnerOf(imports);
  let next = 0;
  let tests = 0;
  for (const node of now.rest) {
    if (node.getText() === old.rest[next]?.getText()) {
      next += 1;
      continue;
    }
    const [first = ""] = node.getText().split("\n");
    refused.push(...loosening(node, imports).map((why) => `${first} ${why}`));
    if (isTestCall(node, runner)) tests += 1;
    else if (isDeclaration(node)) declaredBy(node).forEach(takesName);
    else
      refused.push(`${first} is neither a test nor a declaration, so it could change other tests`);
  }
  const gone = old.rest[next];
  if (gone !== undefined)
    refused.push(`changes or removes what was there: ${gone.getText().split("\n")[0]}`);
  if (countOf(after, SILENCED) > countOf(before ?? "", SILENCED))
    refused.push("silences a type or lint error");
  const markers = (source: string): string => [...source.matchAll(MARKER)].join();
  if (markers(after) !== markers(before ?? "")) refused.push('changes a "// ci:" line');
  return { refused, tests };
};
