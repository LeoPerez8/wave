import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";

/**
 * Now Playing, the overlay host and its cards, playback, DJ, Recognize and sharing draw their
 * text through `Text` and take their radii, icon sizes, strokes, durations and springs from
 * Core's tokens (#1686; apps/mobile/DESIGN.md › Typography and Foundation contracts).
 */
const SRC = join(import.meta.dirname, "..");
const AREA = ["nowPlaying", "overlay", "playback", "dj", "recognize", "share"];
const ROUTES = ["app/dj.tsx"];

/**
 * The share images are pictures: their words are sized to the picture (a unit of its width),
 * not to the type scale, and must not grow with the phone's font size.
 */
const PICTURES = new Set(["share/SongCard.tsx", "share/LyricCardArtwork.tsx"]);

/**
 * Lines that keep a literal on purpose, each with its reason. Decorative art keeps its own
 * glyph size (DESIGN.md › Icons), and a component's own type-role prop names a role.
 */
const KEPT: readonly { file: string; line: RegExp; why: string }[] = [
  {
    file: "nowPlaying/PlayerView.tsx",
    line: /<IconMusic size=\{size \/ 4\}/,
    why: "the missing cover's placeholder art scales with the cover",
  },
  {
    file: "dj/DjSelection.tsx",
    line: /<IconX size=\{CELL \* 1\.5\}/,
    why: "the selection badge's cross is drawn to its 20dp badge",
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
  {
    file: "overlay/MenuRow.tsx",
    line: /<EntryLine .*size="text-footnote"/,
    why: "EntryLine's own prop names the Footnote role",
  },
];

const files = (): { path: string; code: string }[] => {
  const found: string[] = ROUTES.map((route) => join(SRC, route));
  for (const dir of AREA)
    for (const entry of readdirSync(join(SRC, dir), { recursive: true }))
      if (/\.tsx?$/.test(String(entry)) && !String(entry).endsWith(".test.ts"))
        found.push(join(SRC, dir, String(entry)));
  return found.map((path) => ({
    path: relative(SRC, path).replaceAll("\\", "/"),
    code: readFileSync(path, "utf8"),
  }));
};

/** Each line matching [pattern], as `file:line: text`. */
const offending = (pattern: RegExp, skip: (path: string) => boolean = () => false) =>
  files()
    .filter(({ path }) => !skip(path))
    .flatMap(({ path, code }) =>
      code
        .split("\n")
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => pattern.test(line))
        .filter(({ line }) => !KEPT.some((kept) => kept.file === path && kept.line.test(line)))
        .map(({ line, index }) => `${path}:${index + 1}: ${line.trim()}`),
    );

describe("text in Now Playing, menus, DJ, Recognize and sharing", () => {
  test("is drawn by the shared Text, never React Native's own", () => {
    const natives = files()
      .filter(({ path }) => !PICTURES.has(path))
      .filter(
        ({ code }) =>
          /import\s*\{[^}]*\bText\b(?!Input)[^}]*\}\s*from\s*"react-native"/.test(code) ||
          /\bAnimated\.Text\b/.test(code),
      )
      .map(({ path }) => path);
    assert.deepEqual(natives, []);
  });

  test("never sets its size, weight or colour by hand", () => {
    const sizes =
      /["'`{ ](text-(index|large-title|title[123]|body|subheadline|footnote|caption|catalog|spine|\[)|font-(light|normal|medium|semibold|bold))\b/;
    assert.deepEqual(
      offending(sizes, (path) => PICTURES.has(path)),
      [],
    );
  });
});

describe("tokens in Now Playing, menus, DJ, Recognize and sharing", () => {
  test("radii come from Core's corners, not literals or Tailwind's", () => {
    assert.deepEqual(
      offending(
        /Radius[=:]\s*\{?\s*\d|Radius[=:]\s*\{?[^,}]*\/\s*2\b|\brounded-(sm|md|lg|xl|2xl|3xl|\[)/,
        (path) => PICTURES.has(path),
      ),
      [],
    );
  });

  test("icon sizes and strokes come from Core's ICON", () => {
    assert.deepEqual(
      offending(/\b(iconSize|strokeWidth)=\{\d|<Icon\w*\b[^>]*\bsize=\{\d/, (path) =>
        PICTURES.has(path),
      ),
      [],
    );
  });

  test("durations and springs are Core's named motion", () => {
    const literalMs = new Set(
      files().flatMap(({ code }) =>
        [...code.matchAll(/^const ([A-Z_]+_MS) = [\d_]+;/gm)].map((match) => match[1]),
      ),
    );
    const named = [...literalMs].join("|") || "$^";
    assert.deepEqual(
      offending(
        new RegExp(`(?:duration|fillMotionMs): ([1-9]|(${named})\\b)|\\b(damping|stiffness): \\d`),
      ),
      [],
    );
  });
});
