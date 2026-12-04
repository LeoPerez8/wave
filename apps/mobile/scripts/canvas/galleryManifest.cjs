const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { dirname } = require("node:path");
const { createRequire } = require("node:module");
// The locked react-doctor dependency supplies the classic compiler API, as in nativeMethods.cjs.
const ts = createRequire(require.resolve("react-doctor"))("typescript");
const {
  canvasDevice,
  canvasParams,
  canvasScenarios,
} = require("../../../../packages/core/src/canvas.ts");

/** Read metadata without importing the registry's React Native modules or running its openers. */
const writeGalleryManifest = ({ registry, destination }) => {
  const source = ts.createSourceFile(
    registry,
    readFileSync(registry, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  if (source.parseDiagnostics.length > 0)
    throw new Error(`Syntax error in ${registry}; cannot generate the gallery.`);
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === "CANVAS_SCENARIOS");
  const entries = declaration?.initializer;
  if (!entries || !ts.isArrayLiteralExpression(entries))
    throw new Error("CANVAS_SCENARIOS must be an array literal for the gallery.");
  const scenarios = entries.elements.map((entry) => {
    if (!ts.isObjectLiteralExpression(entry))
      throw new Error("A gallery scenario must be an object literal.");
    const field = (name) => {
      const property = entry.properties.find(
        (property) => ts.isPropertyAssignment(property) && property.name.getText(source) === name,
      );
      if (
        !property ||
        !ts.isPropertyAssignment(property) ||
        !ts.isStringLiteral(property.initializer)
      )
        throw new Error(`A gallery scenario needs a literal ${name}.`);
      return property.initializer.text;
    };
    return { name: field("name"), route: field("route"), shows: field("shows") };
  });
  const validated = canvasScenarios(scenarios);
  if (!validated.ok)
    throw new Error(`Invalid gallery scenarios: ${JSON.stringify(validated.errors)}`);
  const defaults = canvasParams("");
  if (!defaults.ok) throw new Error("Invalid canvas defaults.");
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(
    destination,
    `${JSON.stringify(
      {
        scenarios,
        devices: { s24plus: canvasDevice("s24plus"), xiaomi: canvasDevice("xiaomi") },
        defaults: defaults.params,
      },
      null,
      2,
    )}\n`,
  );
};

module.exports = { writeGalleryManifest };
