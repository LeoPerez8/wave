/**
 * Desktop tests only; never imported by the app. Finds the store reads the React Compiler
 * freezes: a call with no arguments, or only literal ones, has nothing to key a memo on, so
 * `online()` or `state("albums")` in a component's render keeps its first answer until something
 * else in the same memo changes (#2638, #2641).
 */
import { compilerPlugins, presetRequire } from "./reactCompilerBuilds.ts";

interface Node {
  readonly type: string;
  readonly loc?: {
    readonly start: { readonly index: number };
    readonly end: { readonly index: number };
  } | null;
  readonly [key: string]: unknown;
}

const babel = presetRequire("@babel/core") as {
  readonly parseSync: (code: string, options: Record<string, unknown>) => Node;
  readonly transformFromAstSync: (
    ast: Node,
    code: string,
    options: Record<string, unknown>,
  ) => { readonly ast: Node };
};

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).type === "string";

const childrenOf = (node: Node): Node[] =>
  Object.values(node).flatMap((value) => (Array.isArray(value) ? value : [value]).filter(isNode));

const isFunction = (node: Node): boolean =>
  /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod)$/.test(
    node.type,
  );
const isCall = (node: Node): boolean => /^(?:Optional)?CallExpression$/.test(node.type);
const isMember = (node: Node): boolean => /^(?:Optional)?MemberExpression$/.test(node.type);

const nameOf = (node: unknown): string | undefined =>
  isNode(node) && node.type === "Identifier" ? (node.name as string) : undefined;

/** The names a module's top level holds: its imports and its own declarations. */
const moduleNames = (program: Node): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const statement of program.body as Node[]) {
    const declared = isNode(statement.declaration) ? statement.declaration : statement;
    for (const part of [
      declared,
      ...((declared.specifiers ?? []) as Node[]),
      ...((declared.declarations ?? []) as Node[]),
    ]) {
      const name = nameOf(part.local) ?? nameOf(part.id);
      if (name !== undefined) names.add(name);
    }
  }
  return names;
};

/** The name a chain of members and calls starts from: `store` in `store.get().rows`. */
const rootOf = (node: Node): string | undefined => {
  let at = node;
  while (isCall(at) || isMember(at)) at = (isCall(at) ? at.callee : at.object) as Node;
  return nameOf(at);
};

/** What [call] calls by its own name: `get` in `store.get()`. */
const calledName = (call: Node): string => {
  const callee = call.callee as Node;
  return nameOf(isMember(callee) ? callee.property : callee) ?? "";
};

/** Whether [call] is a hook's, which the compiler never memoizes. */
const isHookCall = (call: Node): boolean => /^use[A-Z]/.test(calledName(call));

/**
 * Whether [call] is given nothing a memo could follow: no arguments, or only strings. A method of
 * another call's answer (`rows().includes("a")`) with strings is left to that call.
 */
const hasFixedArguments = (call: Node): boolean => {
  const given = call.arguments as Node[];
  if (given.length === 0) return true;
  let at = call.callee as Node;
  while (isMember(at)) at = at.object as Node;
  return !isCall(at) && given.every((argument) => argument.type === "StringLiteral");
};

/** Source with a call that could be such a read; the rest isn't parsed. */
const MAY_READ = /\(\s*[)"']/;

interface Read {
  readonly owner: string;
  readonly call: Node;
}

/**
 * The calls with fixed arguments of something at the module's top level that a component or hook
 * makes as it renders. One in a callback isn't the render's, and one in `useMemo` is kept on
 * purpose.
 */
const renderReads = (program: Node): readonly Read[] => {
  const names = moduleNames(program);
  const reads: Read[] = [];
  const visit = (node: Node, owner: string | undefined, assigned: string | undefined): void => {
    let inside = owner;
    if (isFunction(node)) {
      const name = nameOf(node.id) ?? assigned;
      inside = name !== undefined && /^(?:use)?[A-Z]/.test(name) ? name : undefined;
    }
    if (inside !== undefined && isCall(node) && hasFixedArguments(node) && !isHookCall(node)) {
      const root = rootOf(node);
      if (root !== undefined && names.has(root)) reads.push({ owner: inside, call: node });
    }
    // A component keeps its name through `memo(…)` and `forwardRef(…)`.
    const name =
      node.type === "VariableDeclarator"
        ? nameOf(node.id)
        : isCall(node) && !isHookCall(node)
          ? assigned
          : undefined;
    for (const child of childrenOf(node)) visit(child, inside, name);
  };
  visit(program, undefined, undefined);
  return reads;
};

/** Whether [node] tests the compiler's memo slots: `$[0] !== songs`, or the first render's sentinel. */
const testsMemo = (node: Node): boolean =>
  (isMember(node) &&
    node.computed === true &&
    (nameOf(node.object)?.startsWith("$") ?? false) &&
    (node.property as Node).type === "NumericLiteral") ||
  (!isFunction(node) && childrenOf(node).some(testsMemo));

/** The calls with fixed arguments the compiled [program] makes only when a memo is made again. */
const memoizedCalls = (program: Node): readonly Node[] => {
  const calls: Node[] = [];
  const visit = (node: Node, memoized: boolean): void => {
    if (memoized && isCall(node) && hasFixedArguments(node)) calls.push(node);
    const memo = node.type === "IfStatement" && testsMemo(node.test as Node);
    for (const child of childrenOf(node))
      visit(child, !isFunction(child) && (memoized || (memo && child === node.consequent)));
  };
  visit(program, false);
  return calls;
};

/**
 * Whether the [compiled] call is the source's [read]. The compiler keeps where a call was, or, for
 * one under `&&` or `?:`, where that whole expression was.
 */
const isSameCall = (compiled: Node, read: Node): boolean =>
  calledName(compiled) === calledName(read) &&
  compiled.loc != null &&
  compiled.loc.start.index <= read.loc!.start.index &&
  compiled.loc.end.index >= read.loc!.end.index;

/**
 * Every read with fixed arguments the React Compiler memoizes in a component's or hook's render, as
 * `file#owner: call`. Only files with such a read are compiled, which keeps this to seconds.
 */
export const frozenReads = (files: Readonly<Record<string, string>>): string[] =>
  Object.entries(files).flatMap(([filename, source]) => {
    if (!MAY_READ.test(source)) return [];
    const options = { filename, babelrc: false, configFile: false };
    const plugins = compilerPlugins(filename, "none");
    const parsed = babel.parseSync(source, { ...options, plugins: plugins.slice(0, 1) });
    const reads = renderReads(parsed.program as Node);
    if (reads.length === 0) return [];
    const compiled = babel.transformFromAstSync(parsed, source, {
      ...options,
      plugins,
      ast: true,
      code: false,
    });
    const memoized = memoizedCalls(compiled.ast.program as Node);
    return reads
      .filter(({ call }) => memoized.some((compiled) => isSameCall(compiled, call)))
      .map(
        ({ owner, call }) =>
          `${filename}#${owner}: ${source.slice(call.loc!.start.index, call.loc!.end.index)}`,
      );
  });
