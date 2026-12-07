// Nothing an agent runs shows a window or plays a sound (#1927). Scans the scripts, tests and
// tools in the repo (not the apps' own code, whose windows are the product) for a child process
// started without `windowsHide`, a `Start-Process` without `-WindowStyle Hidden`, a `cmd /c start`
// without `/b`, a browser launched with `headless: false`, and an emulator booted with a window
// or with sound it doesn't mute.
//   node scripts/ci/silent-processes.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
// The locked react-doctor dependency supplies the classic compiler API, as in client-imports.ts.
const require = createRequire(import.meta.url);
const ts = createRequire(require.resolve("react-doctor"))("typescript");

type AstNode = {
  readonly kind: number;
  readonly text: string;
  readonly name?: AstNode;
  readonly propertyName?: AstNode;
  readonly expression: AstNode;
  readonly arguments: readonly AstNode[];
  readonly moduleSpecifier?: AstNode;
  readonly importClause?: AstNode & { readonly namedBindings?: AstNode };
  readonly elements: readonly AstNode[];
  readonly initializer?: AstNode;
  readonly getStart: () => number;
  readonly getText: () => string;
};

/** The child_process functions that start a program, each of which takes `windowsHide`. */
const STARTERS = new Set([
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
]);

const CHILD_PROCESS = new Set(["node:child_process", "child_process"]);

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const SHELL = /\.(?:sh|bash|ps1|psm1|cmd|bat)$/;

/**
 * Whether [path] is something an agent runs: scripts, tests, benches and tools. The apps' and
 * packages' own sources are the product; a window the desktop app opens is its job.
 */
export const agentRuns = (path: string): boolean => {
  if (!CODE.test(path) && !SHELL.test(path)) return false;
  if (/(?:^|\/)node_modules\//.test(path)) return false;
  const product = /^(?:apps|packages)\/[^/]+\/(?:src|modules|native|android|ios)\//.test(path);
  const test = /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path);
  return !product || test;
};

const lineOf = (source: string, index: number): number => source.slice(0, index).split("\n").length;

/** `Start-Process` without `-WindowStyle Hidden` and `cmd /c start` without `/b`, in [text]. */
const shellFindings = (text: string): { index: number; message: string }[] => {
  const found: { index: number; message: string }[] = [];
  for (const match of text.matchAll(/\bStart-Process\b[^\n;|]*/g))
    if (!/-WindowStyle\s+['"]?Hidden\b/i.test(match[0]))
      found.push({ index: match.index, message: "Start-Process without -WindowStyle Hidden" });
  for (const match of text.matchAll(/\bcmd(?:\.exe)?\s+\/c\s+start\b[^\n;|&]*/gi))
    if (!/\s\/b\b/i.test(match[0]))
      found.push({ index: match.index, message: "cmd /c start without /b" });
  return found;
};

/**
 * An emulator booted with `-avd` must have no window, and either no audio or the mixer mute
 * (scripts/perf/mute-emulators.ps1) that weakEmulator.ts runs.
 */
const emulatorFindings = (source: string): { index: number; message: string }[] => {
  const boot = /(?:["'`]|\s)-avd\b/.exec(source);
  if (boot === null) return [];
  const missing = [
    /-no-window\b/.test(source) ? null : "-no-window",
    /-no-audio\b/.test(source) || /mute-emulators\.ps1/.test(source)
      ? null
      : "-no-audio or the mixer mute",
  ].filter((flag) => flag !== null);
  return missing.length === 0
    ? []
    : [{ index: boot.index, message: `emulator boot without ${missing.join(" and ")}` }];
};

/** Shell commands a JS or TS [tree] spells in its strings; its comments only talk about them. */
const stringFindings = (tree: AstNode): { index: number; message: string }[] => {
  const found: { index: number; message: string }[] = [];
  const visit = (node: AstNode): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
      for (const { index, message } of shellFindings(node.getText()))
        found.push({ index: node.getStart() + index, message });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
};

/** Calls of a child_process starter in a JS or TS [tree] whose text doesn't set windowsHide. */
const spawnFindings = (tree: AstNode): { index: number; message: string }[] => {
  const direct = new Set<string>(); // local names bound to a starter
  const namespaces = new Set<string>(); // local names bound to the module itself
  const isChildProcess = (node: AstNode | undefined): boolean =>
    node !== undefined && ts.isStringLiteral(node) && CHILD_PROCESS.has(node.text);
  const isRequireOfChildProcess = (node: AstNode | undefined): boolean =>
    node !== undefined &&
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "require" &&
    isChildProcess(node.arguments[0]);
  const collect = (node: AstNode): void => {
    if (ts.isImportDeclaration(node) && isChildProcess(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && ts.isNamespaceImport(bindings) && bindings.name)
        namespaces.add(bindings.name.text);
      if (bindings !== undefined && ts.isNamedImports(bindings))
        for (const element of bindings.elements) {
          const imported = (element.propertyName ?? element.name)?.text ?? "";
          if (STARTERS.has(imported) && element.name) direct.add(element.name.text);
        }
      if (node.importClause?.name) namespaces.add(node.importClause.name.text);
    }
    if (ts.isVariableDeclaration(node) && node.name && node.initializer) {
      const init = node.initializer;
      if (isRequireOfChildProcess(init)) {
        if (ts.isIdentifier(node.name)) namespaces.add(node.name.text);
        else if (ts.isObjectBindingPattern(node.name))
          for (const element of node.name.elements) {
            const imported = (element.propertyName ?? element.name)?.text ?? "";
            if (STARTERS.has(imported) && element.name) direct.add(element.name.text);
          }
      }
      // const run = promisify(execFile): run starts a program too.
      if (
        ts.isIdentifier(node.name) &&
        ts.isCallExpression(init) &&
        /(?:^|\.)promisify$/.test(init.expression.getText()) &&
        init.arguments[0] !== undefined &&
        ts.isIdentifier(init.arguments[0]) &&
        direct.has(init.arguments[0].text)
      )
        direct.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(tree);
  if (direct.size === 0 && namespaces.size === 0) return [];

  const found: { index: number; message: string }[] = [];
  const visit = (node: AstNode): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? direct.has(callee.text)
          ? callee.text
          : null
        : ts.isPropertyAccessExpression(callee) &&
            ts.isIdentifier(callee.expression) &&
            namespaces.has(callee.expression.text) &&
            callee.name !== undefined &&
            STARTERS.has(callee.name.text)
          ? callee.name.text
          : null;
      if (name !== null && !/\bwindowsHide\b/.test(node.getText()))
        found.push({ index: node.getStart(), message: `${name} without windowsHide` });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
};

/** A browser launched with a window: Playwright's browsers are headless unless told otherwise. */
const headedFindings = (tree: AstNode): { index: number; message: string }[] => {
  const found: { index: number; message: string }[] = [];
  const visit = (node: AstNode): void => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name?.text === "headless" &&
      node.initializer?.kind === ts.SyntaxKind.FalseKeyword
    )
      found.push({ index: node.getStart(), message: "browser launched with headless: false" });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
};

/** What in [path]'s [source] would show a window or play a sound, as `path:line: what`. */
export const findShownProcesses = (path: string, source: string): string[] => {
  if (!agentRuns(path)) return [];
  const tree = CODE.test(path)
    ? ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
    : null;
  const found = [
    ...(tree === null
      ? // A shell script's comments say what it does; only its commands run.
        shellFindings(source.replace(/^[ \t]*#.*$/gm, (comment) => " ".repeat(comment.length)))
      : [...spawnFindings(tree), ...stringFindings(tree), ...headedFindings(tree)]),
    ...emulatorFindings(source),
  ];
  return found
    .toSorted((a, b) => a.index - b.index)
    .map(({ index, message }) => `${path}:${lineOf(source, index)}: ${message}`);
};

/** This guard's own tests, whose fixtures are the forms it flags. */
const FIXTURES = "scripts/ci/silent-processes.test.ts";

/** Every finding in the repository at [root], in the files git tracks or would add. */
export const checkSilentProcesses = (root: string): string[] =>
  execFileSync(
    "git",
    ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", windowsHide: true },
  )
    .split("\0")
    .filter((path) => path !== "" && path !== FIXTURES && agentRuns(path))
    .flatMap((path) => {
      let source: string;
      try {
        source = readFileSync(join(root, path), "utf8");
      } catch {
        return []; // deleted in the working tree
      }
      return /child_process|Start-Process|\/c\s+start\b|-avd\b|headless/i.test(source)
        ? findShownProcesses(path, source)
        : [];
    });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = checkSilentProcesses(fileURLToPath(new URL("../..", import.meta.url)));
  if (found.length > 0) {
    console.error(
      `${found.join("\n")}\n\nAn agent runs these: start each process hidden and silent ` +
        "(windowsHide: true, -WindowStyle Hidden, start /b, emulators -no-window -no-audio).",
    );
    process.exitCode = 1;
  }
}
