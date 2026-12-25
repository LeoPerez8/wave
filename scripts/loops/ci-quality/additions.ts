// Whether a change to a test file only adds tests: what the CI quality loop may put in a PR.
import { ts } from "./bugs.ts";

type Node = {
  readonly kind: number;
  readonly text: string;
  readonly statements: readonly Node[];
  readonly expression: Node;
  readonly name?: Node;
  readonly propertyName?: Node;
  readonly left: Node;
  readonly operatorToken: Node;
  readonly moduleSpecifier: Node;
  readonly importClause?: {
    readonly isTypeOnly: boolean;
    readonly name?: Node;
    readonly namedBindings?: Node & { readonly elements?: readonly Node[] };
  };
  readonly getText: () => string;
};

const TESTS = new Set(["test", "it", "describe", "suite"]);
/** What keeps a test from running or from failing. */
const LOOSENS = new Set(["skip", "todo", "only", "expectFailure", "skipIf", "runIf"]);
const SILENCED = /@ts-(?:ignore|expect-error|nocheck)|(?:oxlint|eslint)-disable/g;
const MARKER = /^\/\/ ci: \w+/gm;

const read = (source: string) => {
  const { statements } = ts.createSourceFile("a.ts", source, ts.ScriptTarget.Latest, true) as Node;
  const imports = statements.filter((node) => ts.isImportDeclaration(node));
  return {
    /** Each name an import gives the file. */
    imported: new Set(
      imports.flatMap(({ importClause: clause, moduleSpecifier }) => {
        const bindings = clause?.namedBindings;
        const names = [
          ...(clause?.name === undefined ? [] : [`default ${clause.name.text}`]),
          ...(bindings?.elements?.map((one) => one.getText().replace(/^type\s+/, "")) ??
            (bindings === undefined ? [] : [bindings.getText()])),
        ];
        return (names.length === 0 ? ["nothing"] : names).map(
          (name) => `${name} from ${moduleSpecifier.text}`,
        );
      }),
    ),
    rest: statements.filter((node) => !ts.isImportDeclaration(node)),
  };
};

const countOf = (source: string, pattern: RegExp): number => [...source.matchAll(pattern)].length;

const isTestCall = (node: Node): boolean =>
  ts.isExpressionStatement(node) &&
  ts.isCallExpression(node.expression) &&
  ts.isIdentifier(node.expression.expression) &&
  TESTS.has(node.expression.expression.text);

const isDeclaration = (node: Node): boolean =>
  ts.isVariableStatement(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  ts.isInterfaceDeclaration(node);

/** What in [node] could loosen a test. */
const loosening = (node: Node): string[] => {
  const found: string[] = [];
  const visit = (at: Node): void => {
    const named =
      ts.isPropertyAccessExpression(at) ||
      ts.isPropertyAssignment(at) ||
      ts.isShorthandPropertyAssignment(at)
        ? (at.name?.text ?? "")
        : "";
    if (LOOSENS.has(named)) found.push(`uses "${named}"`);
    if (
      ts.isPropertyAccessExpression(at) &&
      /^process\.(?:exit|exitCode|abort)$/.test(at.getText())
    )
      found.push(`uses ${at.getText()}`);
    if (
      ts.isBinaryExpression(at) &&
      at.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /^assert\b/.test(at.left.getText())
    )
      found.push("replaces an assertion");
    ts.forEachChild(at, visit);
  };
  visit(node);
  return found;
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
  for (const name of old.imported)
    if (!now.imported.has(name)) refused.push(`no longer imports ${name}`);
  for (const name of now.imported)
    if (!old.imported.has(name) && name.startsWith("nothing from"))
      refused.push(`imports ${name}: what that does would reach the other tests`);
  let next = 0;
  let tests = 0;
  for (const node of now.rest) {
    if (node.getText() === old.rest[next]?.getText()) {
      next += 1;
      continue;
    }
    const [first = ""] = node.getText().split("\n");
    refused.push(...loosening(node).map((why) => `${first} ${why}`));
    if (isTestCall(node)) tests += 1;
    else if (!isDeclaration(node))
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
