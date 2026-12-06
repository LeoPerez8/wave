// Generate synchronous stand-in methods from the native wrappers. Run canvas:native-methods after changing them.
const { readFileSync, readdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const ts = createRequire(require.resolve("react-doctor"))("typescript");
const root = path.resolve(__dirname, "../..");
const files = [
  ...readdirSync(path.join(root, "src/native"))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => `src/native/${file}`),
  "src/glass/waveGlass.ts",
];
const syncMethods = () => {
  const sync = [];
  for (const file of files) {
    const tree = ts.createSourceFile(
      file,
      readFileSync(path.join(root, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const node of tree.statements) {
      if (
        !ts.isClassDeclaration(node) ||
        !node.name ||
        !node.name.text.startsWith("Wave") ||
        !node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
      )
        continue;
      const moduleName = node.name.text.replace(/Module$/, "");
      for (const method of node.members) {
        if (!ts.isMethodDeclaration(method) || !method.type || !ts.isIdentifier(method.name))
          continue;
        if (!method.type.getText(tree).startsWith("Promise<"))
          sync.push(`${moduleName}.${method.name.text}`);
      }
    }
  }
  return sync.sort();
};

module.exports = { syncMethods };

if (require.main === module)
  writeFileSync(
    path.join(root, "src/canvas/syncMethods.json"),
    JSON.stringify(syncMethods(), null, 2) + "\n",
  );
