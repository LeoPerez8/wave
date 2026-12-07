// dexdump -l xml <release.apk> > dex.xml && node scripts/ci/work-database.ts dex.xml
// Check the compiled artifact: an unminified classpath test misses R8 removing this constructor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Each `<tag …>body</tag>` in `xml`, as [attributes, body]. Plain index scans: a lazy regex over
 * dexdump's whole document (tens of MB) overflows V8's stack on Node 24 and kills the process.
 */
const elements = (xml: string, tag: string): [string, string][] => {
  const found: [string, string][] = [];
  const open = `<${tag}`;
  const close = `</${tag}>`;
  for (let start = xml.indexOf(open); start !== -1; start = xml.indexOf(open, start + 1)) {
    const next = xml[start + open.length];
    if (next !== " " && next !== ">" && next !== "\n" && next !== "\t") continue;
    const tagEnd = xml.indexOf(">", start);
    const end = xml.indexOf(close, tagEnd);
    if (tagEnd === -1 || end === -1) break;
    found.push([xml.slice(start + open.length, tagEnd), xml.slice(tagEnd + 1, end)]);
    start = end;
  }
  return found;
};

/** Room 2.5 (via WorkManager) uses Class.newInstance() before Application.onCreate. */
export const checkWorkDatabase = (xml: string): void => {
  const classes = elements(xml, "package")
    .filter(([attributes]) => /\bname="androidx\.work\.impl"/.test(attributes))
    .flatMap(([, body]) => elements(body, "class"));
  const implementation = classes.find(([attributes]) =>
    /\bname="WorkDatabase_Impl"/.test(attributes),
  );
  assert.ok(implementation, "Release APK is missing androidx.work.impl.WorkDatabase_Impl");
  const [attributes, body] = implementation;
  assert.match(attributes, /\bvisibility="public"/, "WorkDatabase_Impl must be public");
  assert.match(attributes, /\babstract="false"/, "WorkDatabase_Impl must be concrete");
  const constructors = elements(body, "constructor");
  assert.ok(
    constructors.some(
      ([constructorAttributes, parameters]) =>
        /\bvisibility="public"/.test(constructorAttributes) &&
        /\bstatic="false"/.test(constructorAttributes) &&
        !/<parameter\b/.test(parameters),
    ),
    "Release APK is missing WorkDatabase_Impl's public no-argument constructor; Room startup will crash",
  );
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  checkWorkDatabase(readFileSync(process.argv[2] ?? 0, "utf8"));
  console.log("WorkDatabase_Impl has the public no-argument constructor Room loads at startup.");
}
