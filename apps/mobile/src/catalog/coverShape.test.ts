/// <reference types="node" />
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..");

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

const files = new Map(
  sources(root).map((path) => [
    relative(root, path).replaceAll("\\", "/"),
    readFileSync(path, "utf8"),
  ]),
);

const read = (path: string): string => {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} exists`);
  return text;
};

/** The props of each `<Name …/>` in [text], braces balanced so arrow functions don't end it early. */
const elements = (text: string, name: string): string[] => {
  const found: string[] = [];
  const open = new RegExp(`<${name}[\\s/>]`, "g");
  for (const match of text.matchAll(open)) {
    let depth = 0;
    let end = match.index + match[0].length;
    for (; end < text.length; end++) {
      const char = text[end];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (depth === 0 && char === ">") break;
    }
    found.push(text.slice(match.index, end + 1));
  }
  return found;
};

/** A cover's corner drawn from Core's radius tokens: a role, a large cover's proportion, or the mini player's concentric corner. */
const TOKEN = /\bradius=\{(RADIUS\.\w+|largeCoverRadius\([^}]*\)|radius|ART_RADIUS)\}/;

/** Covers whose corner isn't a Library cover's role, each with its reason. */
const EXEMPT: Record<string, string> = {
  "catalog/Mosaic.tsx": "A mosaic's four cells are square; the mosaic clips them to its corner.",
  "stats/RecapStories.tsx": "Recap draws its own corner (DESIGN.md, Recap), not a Library cover's.",
};

const COVERS = ["Artwork", "Mosaic", "StackedMosaic", "SongCover"];

describe("cover shape", () => {
  test("every cover takes its corner from the radius tokens", () => {
    const square: string[] = [];
    for (const [path, text] of files) {
      if (path in EXEMPT) continue;
      for (const name of COVERS)
        for (const element of elements(text, name))
          if (!TOKEN.test(element)) square.push(`${path}: ${element.replace(/\s+/g, " ")}`);
    }
    assert.deepEqual(square, []);
  });

  test("large heads round in proportion to their side", () => {
    for (const path of [
      "catalog/AlbumBackCover.tsx",
      "catalog/PlaylistHead.tsx",
      "ytmusic/YtSongList.tsx",
      "recognize/RecognizeCard.tsx",
    ])
      assert.match(read(path), /largeCoverRadius\(/, path);
  });

  test("Now Playing's artwork rounds in proportion, and its paused step-back scales the corner with it", () => {
    const player = read("nowPlaying/PlayerView.tsx");
    assert.match(player, /corner = useCoverCorner\(size\)/);
    // Its own at rest; on the way, between the thumbnail's and it (#3267).
    assert.match(read("nowPlaying/playerMorph.tsx"), /own = largeCoverRadius\(size\)/);
    assert.match(player, /overflow: "hidden"/);
  });

  test("row covers take the row corner, a playlist row's mosaic the badge corner", () => {
    assert.match(
      read("songs/SongRow.tsx"),
      /<Artwork[^>]*\suri=\{props\.artworkUri\}\s+size=\{cover\}\s+radius=\{RADIUS\.row\}/,
    );
    assert.match(read("catalog/PlaylistEntry.tsx"), /<Mosaic[^>]*radius=\{RADIUS\.badge\}/);
    assert.match(read("catalog/cards/PlaylistCard.tsx"), /radius=\{RADIUS\.badge\}/);
  });

  test("a Library playlist and a YT Music playlist draw the one Playlist page and head", () => {
    for (const page of ["app/library/yt-playlist/[id].tsx", "app/library/playlist/[id].tsx"])
      assert.match(read(page), /<PlaylistPage\b/, `${page} draws the Playlist page`);
    for (const head of ["library/libraryPlaylistPage.tsx", "ytmusic/YtPlaylistHead.tsx"])
      assert.match(read(head), /<PlaylistHead\b/, head);
  });

  test("the YT Music artist page draws its covers with the Library artist page's album card", () => {
    for (const page of ["app/library/yt-artist/[id].tsx", "app/library/artist/[id].tsx"])
      assert.match(read(page), /<ArtistPage\b/, `${page} draws the Artist page`);
    assert.match(read("catalog/ArtistPage.tsx"), /<ArtistTabsList\b/);
    const list = read("library/ArtistTabsList.tsx");
    for (const card of ["LibraryAlbumCard", "YtReleaseCard"])
      assert.match(list, new RegExp(`<${card}\\b`));
    assert.doesNotMatch(list, /AlbumTile|YtReleaseTile/);
  });
});
