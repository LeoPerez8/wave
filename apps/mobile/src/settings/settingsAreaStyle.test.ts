import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Settings, Stats, Recap, sync, updates and the remaining routes (#1687) set text through
 * `Text` (its variant, weight and tone) and take radii, icon sizes, strokes, durations and
 * springs from Core's tokens (DESIGN.md › Typography and Foundation contracts).
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

const AREA = [
  "settings",
  "stats",
  "sync",
  "updates",
  "log",
  "dev",
  "app/settings",
  "app/recap",
  "app/library/stats",
  "app/dev",
  "app/access.tsx",
  "app/music-folders.tsx",
  "app/_layout.tsx",
  "app/+native-intent.tsx",
];

const TEXT_CLASS =
  /(?<![\w-])(?:text-(?:index|large-title|title1|title2|title3|body|subheadline|footnote|caption|catalog|spine|foreground|secondary|tertiary|accent|highlight|destructive|on-accent|on-recap)|font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|sans))(?![\w-])/;

/** What sets text or a token by hand, each with the rule it breaks. */
type Rule = {
  readonly name: string;
  readonly pattern: RegExp;
  /** A text rule, which Recap's own voice is spared until #1692 sets it. */
  readonly text?: true;
};

const RULES: readonly Rule[] = [
  {
    name: "imports React Native's Text (use components/Text)",
    pattern: /import\s*\{[^}]*\bText\b(?!Input)[^}]*\}\s*from\s*"react-native"/,
    text: true,
  },
  { name: "sets a text size, weight or colour class", pattern: TEXT_CLASS, text: true },
  {
    name: "sets a font size or weight in a style",
    pattern: /\bfont(?:Size|Weight)\s*:/,
    text: true,
  },
  {
    name: "sets a literal radius (use RADIUS or fullRadius)",
    pattern:
      /\b(?:border(?:Top|Bottom)?(?:Left|Right|Start|End)?Radius|radius)\s*[:=]\s*\{?\s*(?:\d|CELL\b)|(?<![\w-])rounded(?:-[trblse]{1,2})?(?:-(?:xs|sm|md|lg|xl|2xl|3xl|\[[^\]]*\]))(?=["'`\s])|(?<![\w-])rounded(?:-[trblse]{1,2})?(?=["'`])/,
  },
  {
    name: "sets a literal icon size or stroke (use ICON)",
    pattern: /<Icon\w+[^>]*?\b(?:size|strokeWidth)=\{\s*(?:\d|CELL\b)/,
  },
  {
    name: "sets a literal duration or spring (use MOTION_MS or SPRINGS)",
    pattern: /\bduration\s*[:(]\s*\d|\b(?:damping|stiffness)\s*:\s*\d/,
  },
];

const sources = (path: string): string[] => {
  const full = join(SRC, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((name) => sources(join(path, name)));
};

/**
 * Recap's experience voice (DESIGN.md › Recap experience voice: bold type in `on-recap` ink)
 * has weights and display sizes no `Text` variant has yet; #1692 sets them. Until then a text
 * element inked `text-on-recap` keeps its classes, and a file drawing one keeps React Native's
 * Text for it.
 */
const inRecapVoice = (source: string, at: number, rule: Rule): boolean => {
  if (rule.text !== true || !source.includes("text-on-recap")) return false;
  if (rule.pattern === RULES[0]?.pattern) return true;
  const tag = source.slice(source.lastIndexOf("<", at), source.indexOf(">", at));
  return tag.includes("text-on-recap");
};

const areaFiles = () =>
  AREA.flatMap(sources).filter(
    (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith(".d.ts"),
  );

test("no text or token in the settings area is set by hand", () => {
  const found: string[] = [];
  for (const file of areaFiles()) {
    const text = readFileSync(file, "utf8");
    for (const rule of RULES) {
      const { name, pattern } = rule;
      const global = new RegExp(pattern.source, "g");
      for (const match of text.matchAll(global)) {
        if (inRecapVoice(text, match.index, rule)) continue;
        const line = text.slice(0, match.index).split("\n").length;
        found.push(`${relative(SRC, file)}:${line} ${name}: ${match[0].slice(0, 60)}`);
      }
    }
  }
  if (found.length > 0) assert.fail(`Set by hand:\n${found.join("\n")}`);
});

test("the guard sees what it rejects", () => {
  const hits = (source: string) => RULES.filter(({ pattern }) => pattern.test(source)).length;
  assert.equal(hits('import { Text, View } from "react-native";'), 1);
  assert.equal(hits('import { TextInput } from "react-native";'), 0);
  assert.equal(hits('<Text className="font-sans text-body text-secondary">'), 1);
  assert.equal(hits('<View className="items-center text-center">'), 0);
  assert.equal(hits("style={{ fontSize: 96 }}"), 1);
  assert.equal(hits('<View className="rounded-xl bg-surface" />'), 1);
  assert.equal(hits('<View className="rounded-full bg-surface" />'), 0);
  assert.equal(hits("<Artwork radius={12} />"), 1);
  assert.equal(hits("<Artwork radius={RADIUS.recap} />"), 0);
  assert.equal(hits("<IconX size={24} color={ink} />"), 1);
  assert.equal(hits("<IconX size={ICON.button.size} color={ink} />"), 0);
  assert.equal(hits("FadeIn.duration(150)"), 1);
  assert.equal(hits("withTiming(1, { duration: MOTION_MS.tap })"), 0);
  assert.equal(hits("{ damping: 20, stiffness: 200 }"), 1);
  const recap = '<Text className="font-sans text-title1 font-bold text-on-recap">';
  assert.equal(inRecapVoice(recap, recap.indexOf("font-bold"), RULES[1]!), true);
  const plain = '<Text className="font-sans text-title1 font-bold">';
  assert.equal(inRecapVoice(plain, plain.indexOf("font-bold"), RULES[1]!), false);
});
