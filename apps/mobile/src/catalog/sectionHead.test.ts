/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { headActionSlop, SECTION_HEAD, titleHeadHeight } from "./sectionHead.ts";

const src = join(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(src, path), "utf8");

test("a label head is the 40dp lead-in, its 16dp catalog line and the 8dp gap", () => {
  assert.equal(SECTION_HEAD, 40 + 16 + 8);
});

test("a title head is the 40dp lead-in, Title 3's 26dp line and the 12dp gap", () => {
  assert.equal(titleHeadHeight(1), 40 + 26 + 12);
});

test("a title head's line grows with the font, its lead-in and gap don't", () => {
  assert.equal(titleHeadHeight(1.5), 40 + 39 + 12);
  assert.equal(titleHeadHeight(2), 40 + 52 + 12);
});

test("below font scale 1 a title head keeps its full line", () => {
  assert.equal(titleHeadHeight(0.85), titleHeadHeight(1));
});

test("an artist page's section heads are titles, not catalog lines", () => {
  for (const path of [
    "library/ArtistTabsList.tsx",
    "library/ArtistAbout.tsx",
    "library/ArtistShows.tsx",
    "stats/ArtistStatsBlock.tsx",
  ]) {
    const text = read(path);
    assert.match(text, /<TitleHead /, `${path} heads its sections with TitleHead`);
    assert.doesNotMatch(text, /<SectionHead /, `${path} has no catalog-line section head`);
  }
});

test("both artist pages size a section slot by the title head at the font scale", () => {
  for (const path of ["app/library/artist/[id].tsx", "app/library/yt-artist/[id].tsx"])
    assert.match(read(path), /<ArtistPage\b/, `${path} draws the Artist page`);
  assert.match(read("catalog/ArtistPage.tsx"), /<ArtistTabsList\b/);
  assert.match(
    read("library/ArtistTabsList.tsx"),
    /artistSlotSize\(\s*item\.type,\s*titleHeadHeight\(fontScale\)/,
  );
});

test("a label head is a TalkBack heading 8dp over its group", () => {
  const head = read("catalog/CatalogLine.tsx").split("export function SectionHead")[1] ?? "";
  assert.match(head, /paddingBottom: CELL \}/, "8dp under the line");
  assert.match(head, /<CatalogLine header>/, "a heading to TalkBack");
});

test("an action beside a head reaches a 48dp target through slop over its label's line", () => {
  const footnote = headActionSlop(18, 1);
  assert.equal(18 + footnote.top + footnote.bottom, 48);
  const body = headActionSlop(22, 1);
  assert.equal(22 + body.top + body.bottom, 48);
});

test("the slop follows the label's line at the font scale", () => {
  for (const scale of [0.85, 1, 1.15, 1.3]) {
    const { top, bottom } = headActionSlop(18, scale);
    assert.ok(Math.floor(18 * scale) + top + bottom >= 48, `scale ${scale}`);
  }
  assert.equal(headActionSlop(18, 3).top, 0, "a line taller than the target needs no slop");
});

test("an artist's shows head wraps in the page header instead of truncating", () => {
  assert.match(read("library/ArtistShows.tsx"), /<TitleHead [^>]*wraps/);
  const head = read("catalog/TitleHead.tsx");
  assert.match(head, /numberOfLines=\{wraps \? undefined : 1\}/);
});
