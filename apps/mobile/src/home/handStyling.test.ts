/// <reference types="node" />
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Home, Search, the chrome, selection and the tab routes set text through `Text` and take
 * radii, icon sizes, strokes and durations from the tokens (#1685). The text and radius rules
 * hold app-wide too (`src/appStyling.test.ts`, #1688).
 */
const src = fileURLToPath(new URL("..", import.meta.url));
const AREA = ["home", "search", "chrome", "selection", "app/(tabs)"];

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith(".tsx") ? [path] : [];
  });

const files = AREA.flatMap((dir) => sources(join(src, dir)));

/** Each rule: what a line may not hold, and why. */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/import \{[^}]*\bText\b[^}]*\} from "react-native"/, "React Native's Text"],
  [
    /\btext-(foreground|secondary|tertiary|accent|caption|footnote|subheadline|body|title[123]|large-title|catalog)\b/,
    "a hand-set text size or colour",
  ],
  [/\bfont-(light|normal|medium|semibold|bold)\b/, "a hand-set weight"],
  [/\b(borderRadius|cornerRadius|radius)[:=]\s*\{?\s*[\d.]+/, "a literal radius"],
  [/\brounded(-\w+)?\b/, "a radius class"],
  [/\b(strokeWidth|stroke)=\{[\d.]+\}/, "a literal stroke"],
  [/<Icon\w*\s[^>]*size=\{\d+\}/, "a literal icon size"],
  [/\bduration[:(]\s*\d+/, "a literal duration"],
  [/\bdamping:\s*\d+/, "a local spring"],
];

test("Home, Search, chrome and selection set no text, radius, icon or motion by hand", () => {
  assert.ok(files.length > 20, "the area's files are found");
  const found: string[] = [];
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      for (const [rule, what] of RULES)
        if (rule.test(line)) found.push(`${file.slice(src.length)}:${index + 1} ${what}`);
    });
  }
  assert.deepEqual(found, []);
});
