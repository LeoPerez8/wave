// The small bugs the CI quality loop can put in a TypeScript file, one at a time.
import { createRequire } from "node:module";
// The locked react-doctor dependency supplies the classic compiler API, as in client-imports.ts.
const require = createRequire(import.meta.url);
export const ts = createRequire(require.resolve("react-doctor"))("typescript");

export const KINDS = [
  "flipped comparison",
  "off by one",
  "removed condition",
  "swapped branch",
  "wrong arithmetic",
  "wrong constant",
  "missing fallback",
  "skipped step",
] as const;
export type Kind = (typeof KINDS)[number];

export type Bug = {
  readonly file: string;
  readonly kind: Kind;
  readonly line: number;
  /** The bug puts [text] in place of the source from [start] to [end]. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** The code of the lines it changes, before and after, on one line. */
  readonly before: string;
  readonly after: string;
  /** Which this is of the file's bugs that read the same, from 1. */
  readonly nth: number;
};

type AstNode = {
  readonly kind: number;
  readonly text: string;
  readonly end: number;
  readonly name: AstNode;
  readonly left: AstNode;
  readonly right: AstNode;
  readonly operatorToken: AstNode;
  readonly expression: AstNode;
  readonly elseStatement?: AstNode;
  readonly condition: AstNode;
  readonly getStart: () => number;
  readonly getText: () => string;
};

const FLIPPED: Readonly<Record<string, string>> = {
  "===": "!==",
  "!==": "===",
  "==": "!=",
  "!=": "==",
  "<": ">=",
  ">=": "<",
  ">": "<=",
  "<=": ">",
};
const OFF_BY_ONE: Readonly<Record<string, string>> = { "<": "<=", "<=": "<", ">": ">=", ">=": ">" };
const ARITHMETIC: Readonly<Record<string, string>> = { "+": "-", "-": "+", "*": "/", "/": "*" };

const isText = (node: AstNode): boolean =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateExpression(node) ||
  (ts.isParenthesizedExpression(node) && isText(node.expression)) ||
  (ts.isBinaryExpression(node) && (isText(node.left) || isText(node.right)));

/**
 * What names [bug] for good: its line changes with any edit above it, its code doesn't. The number
 * at the end keeps one name from being the start of another.
 */
export const ideaOf = ({ file, kind, before, after, nth }: Bug): string =>
  `${file}, ${kind}: ${before} → ${after} [${nth}]`;

/** [source] with [bug] in it. */
export const inject = (source: string, { start, end, text }: Bug): string =>
  source.slice(0, start) + text + source.slice(end);

/**
 * Every bug that can go in [source]. Types and console output are left alone, and so is
 * windowsHide: only a person could see the window.
 */
export const findBugs = (file: string, source: string): Bug[] => {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const bugs: Bug[] = [];
  const alike = new Map<string, number>();
  const linesAt = (text: string, start: number, end: number): string => {
    const from = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
    const to = text.indexOf("\n", end);
    return text
      .slice(from, to === -1 ? undefined : to)
      .trim()
      .replace(/\s*\n\s*/g, " ");
  };
  const add = (kind: Kind, start: number, end: number, text: string): void => {
    const before = linesAt(source, start, end);
    const changed = source.slice(0, start) + text + source.slice(end);
    const after = linesAt(changed, start, start + text.length);
    const reads = [kind, before, after].join("\0");
    const nth = (alike.get(reads) ?? 0) + 1;
    alike.set(reads, nth);
    const line = source.slice(0, start).split("\n").length;
    bugs.push({ file, kind, start, end, text, line, before, after, nth });
  };
  const negate = (node: AstNode): void =>
    add("swapped branch", node.getStart(), node.end, `!(${node.getText()})`);

  const binary = ({ left, right, operatorToken: token }: AstNode): void => {
    const operator = token.getText();
    const replace = (kind: Kind, by: string | undefined): void => {
      if (by !== undefined) add(kind, token.getStart(), token.end, by);
    };
    replace("flipped comparison", FLIPPED[operator]);
    replace("off by one", OFF_BY_ONE[operator]);
    if (operator === "&&" || operator === "||") add("removed condition", left.end, right.end, "");
    if (operator === "??") add("missing fallback", left.end, right.end, "");
    if ((operator === "+" || operator === "-") && right.getText() === "1")
      add("off by one", left.end, right.end, "");
    if (!isText(left) && !isText(right)) replace("wrong arithmetic", ARITHMETIC[operator]);
  };

  const visit = (node: AstNode): void => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
      return;
    if (ts.isPropertyAssignment(node) && node.name.text === "windowsHide") return;
    if (ts.isExpressionStatement(node)) {
      const { expression } = node;
      const call = ts.isAwaitExpression(expression) ? expression.expression : expression;
      if (ts.isCallExpression(call)) {
        const called = call.expression.getText();
        if (called.startsWith("console.")) return;
        if (called !== "super") add("skipped step", node.getStart(), node.end, ";");
      }
    } else if (ts.isBinaryExpression(node)) binary(node);
    else if (ts.isIfStatement(node)) {
      const { expression } = node;
      if (node.elseStatement !== undefined) negate(expression);
      else add("removed condition", expression.getStart(), expression.end, "true");
    } else if (ts.isConditionalExpression(node)) negate(node.condition);
    else if (node.kind === ts.SyntaxKind.TrueKeyword)
      add("wrong constant", node.getStart(), node.end, "false");
    else if (node.kind === ts.SyntaxKind.FalseKeyword)
      add("wrong constant", node.getStart(), node.end, "true");
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return bugs;
};
