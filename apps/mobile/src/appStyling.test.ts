import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Every file of the app sets its text through the shared `Text` (components/Text.tsx) and its
 * corners from Core's radius tokens (`RADIUS`, `fullRadius`, `largeCoverRadius`) (#1688,
 * DESIGN.md › Typography and Foundation contracts). The areas' own tests (home/handStyling,
 * library/sharedStyling, nowPlaying/sharedTextAndTokens, settings/settingsAreaStyle) hold their
 * icons and motion too; this one reaches every file, the shared components included.
 */
const SRC = dirname(fileURLToPath(import.meta.url));

type Rule = { readonly name: string; readonly pattern: RegExp; readonly text: boolean };

const RULES: readonly Rule[] = [
  {
    name: "imports React Native's Text (use components/Text)",
    pattern: /import\s*\{[^}]*\bText\b(?!Input)[^}]*\}\s*from\s*"react-native"|\bAnimated\.Text\b/,
    text: true,
  },
  {
    name: "sets a text size or weight class (use Text's variant and weight)",
    pattern:
      /(?<![\w-])(?:text-(?:index|large-title|title[123]|body|subheadline|footnote|caption|catalog|spine|\[[^\]]*\])|font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black))(?![\w-])/,
    text: true,
  },
  {
    name: "sets a font size or weight in a style",
    pattern: /\bfont(?:Size|Weight)\s*:/,
    text: true,
  },
  {
    name: "sets a literal radius (use RADIUS, fullRadius or largeCoverRadius)",
    pattern:
      /\b\w*[rR]adius\s*[:=]\s*\{?\s*\d|(?<![\w-])rounded(?:-[trblse]{1,2})?-(?:xs|sm|md|lg|xl|2xl|3xl|\[[^\]]*\])|(?<![\w-])rounded(?:-[trblse]{1,2})?(?=["'`])/,
    text: false,
  },
];

/** Files kept out whole, each with its reason. */
const KEPT_FILES: readonly { readonly path: RegExp; readonly why: string }[] = [
  { path: /^components\/(Text\.tsx|textVariants\.ts)$/, why: "the text component itself" },
  { path: /^canvas\//, why: "the design canvas's web harness, not drawn in the app" },
  {
    path: /^share\/(SongCard|LyricCardArtwork)\.tsx$/,
    why: "share images are pictures: their words are sized to the picture, not the type scale",
  },
];

/** Lines that keep a literal on purpose, each with its reason. */
const KEPT_LINES: readonly {
  readonly file: string;
  readonly line: RegExp;
  readonly why: string;
}[] = [
  {
    file: "components/TextButton.tsx",
    line: /from "react-native"/,
    why: "its label takes a role from textStyle, as Text does, and its colour from the button",
  },
  {
    file: "components/IconButton.tsx",
    line: /from "react-native"/,
    why: "its caption takes a role from textStyle, as Text does, and its colour from the button",
  },
  {
    file: "catalog/ArtistImage.tsx",
    line: /./,
    why: "an empty artist circle's initial is drawn to the circle's size, as part of the picture",
  },
  {
    file: "catalog/ExplicitBadge.tsx",
    line: /./,
    why: "the explicit badge's E is drawn to the badge, as part of the picture",
  },
  {
    file: "components/LargeTitleScreen.tsx",
    line: /LARGE_TITLE = \{ fontSize|fontSize: LARGE_TITLE\.fontSize/,
    why: "the large title's size in dp, read to place Home's waves; the title is a variant",
  },
  {
    file: "nowPlaying/LyricsPinch.tsx",
    line: /fontSize/,
    why: "lyric lines follow the pinch, scaled from their role's size",
  },
  {
    file: "nowPlaying/GeniusAbout.tsx",
    line: /rounded-2xl bg-surface/,
    why: "#1691 takes the boxed card away",
  },
  {
    file: "nowPlaying/GeniusAnnotations.tsx",
    line: /rounded-2xl bg-surface/,
    why: "#1691 takes the boxed card away",
  },
];

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")
      ? [path]
      : [];
  });

/**
 * Recap's experience voice (DESIGN.md › Recap experience voice: bold type in `on-recap` ink)
 * has weights and display sizes no `Text` variant has. A text element inked `text-on-recap`
 * keeps its classes, and a file drawing one keeps React Native's Text for it, as
 * settings/settingsAreaStyle.test.ts allows.
 */
const inRecapVoice = (source: string, at: number, rule: Rule): boolean => {
  if (!rule.text || !source.includes("text-on-recap")) return false;
  if (rule === RULES[0]) return true;
  const tag = source.slice(source.lastIndexOf("<", at), source.indexOf(">", at));
  return tag.includes("text-on-recap");
};

const isComment = (line: string): boolean => /^\s*(\*|\/\/|\/\*)/.test(line);

/** Every place in [path]'s [source] a rule rejects, as `file:line rule: text`. */
const offences = (path: string, source: string): string[] => {
  if (KEPT_FILES.some((kept) => kept.path.test(path))) return [];
  const lines = source.split("\n");
  const found: string[] = [];
  for (const rule of RULES) {
    for (const match of source.matchAll(new RegExp(rule.pattern.source, "g"))) {
      const number = source.slice(0, match.index).split("\n").length;
      const line = lines[number - 1] ?? "";
      if (isComment(line) || inRecapVoice(source, match.index, rule)) continue;
      if (KEPT_LINES.some((kept) => kept.file === path && kept.line.test(line))) continue;
      found.push(`${path}:${number} ${rule.name}: ${line.trim().slice(0, 80)}`);
    }
  }
  return [...new Set(found)];
};

test("no file in the app sets text by hand or a literal radius", () => {
  const files = sources(SRC);
  assert.ok(files.length > 300, "the app's files are found");
  const found = files.flatMap((file) =>
    offences(relative(SRC, file).replaceAll("\\", "/"), readFileSync(file, "utf8")),
  );
  if (found.length > 0) assert.fail(`Set by hand:\n${found.join("\n")}`);
});

test("the guard sees what it rejects", () => {
  const caught = (source: string) => offences("components/Example.tsx", source).length;
  assert.equal(caught('import { Text, View } from "react-native";'), 1);
  assert.equal(caught('import { TextInput, View } from "react-native";'), 0);
  assert.equal(caught('<Text className="font-sans text-body text-secondary">'), 1);
  assert.equal(caught('<View className="items-center text-center">'), 0);
  assert.equal(caught("style={{ fontSize: 22 }}"), 1);
  assert.equal(caught('<View className="rounded-xl bg-surface" />'), 1);
  assert.equal(caught('<View className="rounded" />'), 1);
  assert.equal(caught('<View className="rounded-full bg-surface" />'), 0);
  assert.equal(caught("{ borderRadius: 24 }"), 1);
  assert.equal(caught("<Artwork radius={12} />"), 1);
  assert.equal(caught("<Artwork radius={RADIUS.tile} />"), 0);
  assert.equal(caught("{ borderRadius: fullRadius(48) }"), 0);
  assert.equal(caught(" * a rounded square, drawn by hand"), 0);
  const recap = '<Text className="font-sans text-title1 font-bold text-on-recap">';
  assert.equal(caught(recap), 0);
  assert.equal(caught('<Text className="font-sans text-title1 font-bold">'), 1);
});
