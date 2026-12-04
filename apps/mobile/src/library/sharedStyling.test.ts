/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * The Library area (catalog, songs, library, YT Music and the Library routes) draws its text
 * through the shared `Text` and its shapes, glyphs and motion from Core's tokens (DESIGN.md ›
 * Typography and Foundation contracts). Stats has its own area.
 */
const src = fileURLToPath(new URL("..", import.meta.url));
const AREA = [
  "catalog",
  "songs",
  "library",
  "ytmusic",
  "app/library",
  "app/(tabs)/library.tsx",
] as const;
const OTHER_AREAS = ["app/library/stats"];

const files = (path: string): string[] => {
  const full = join(src, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((name) => files(join(path, name)));
};

const areaFiles = AREA.flatMap(files)
  .map((full) => relative(src, full).replaceAll("\\", "/"))
  .filter((path) => path.endsWith(".tsx") && !OTHER_AREAS.some((o) => path.startsWith(o)));

/**
 * Letters drawn to their shape's size as part of a picture, not in a type role: an empty artist
 * circle's initial and the explicit badge's E.
 */
const PICTURE_LETTERS = ["catalog/ArtistImage.tsx", "catalog/ExplicitBadge.tsx"];

/** Boxed content cards, left for #1691 to take off the ground rather than to round by token. */
const BOXED_CARDS = /className="rounded-2xl bg-surface"/;

const offences = (pattern: RegExp, skip: readonly string[] = [], allowed?: RegExp): string[] =>
  areaFiles
    .filter((path) => !skip.includes(path))
    .flatMap((path) =>
      readFileSync(join(src, path), "utf8")
        .split("\n")
        .flatMap((line, index) =>
          pattern.test(line) && !(allowed?.test(line) ?? false)
            ? [`${path}:${index + 1}: ${line.trim()}`]
            : [],
        ),
    );

test("no text in the Library area is React Native's own, styled by hand", () => {
  const raw = areaFiles.filter(
    (path) =>
      !PICTURE_LETTERS.includes(path) &&
      /import \{[^}]*\bText\b[^}]*\} from "react-native"/.test(
        readFileSync(join(src, path), "utf8"),
      ),
  );
  assert.deepEqual(raw, []);
});

test("no hand-set text size, weight or colour class in the Library area", () => {
  assert.deepEqual(
    offences(
      /\b(font-(light|normal|medium|semibold|bold)|text-(index|large-title|title[123]|body|subheadline|footnote|caption|catalog|spine)|fontSize:|fontWeight:)\b/,
      PICTURE_LETTERS,
    ),
    [],
  );
});

test("no literal radius, stroke or icon size in the Library area", () => {
  assert.deepEqual(
    offences(
      /[rR]adius: \d|\brounded-(sm|md|lg|xl|2xl|3xl|\[)|strokeWidth=\{\d|\bsize=\{\d+\}/,
      [],
      BOXED_CARDS,
    ),
    [],
  );
});
