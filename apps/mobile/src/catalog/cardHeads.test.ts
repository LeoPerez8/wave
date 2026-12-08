import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The label heads of cards and sheets (#1960, DESIGN.md › Reading order, › Labels on cards):
// each is a TalkBack heading that sits 8dp over its group, and a card's later group sits 40dp
// under the one before.

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Each card's head, as its source names it. */
const HEADS: readonly (readonly [string, RegExp])[] = [
  [
    "library/SongSortButton.tsx",
    /<CatalogLine header className="mb-2">\s*\{strings\.library\.sortBy\}/,
  ],
  [
    "library/importPlaylistLink.tsx",
    /<CatalogLine header className="mb-2">\s*\{strings\.imports\.import\}/,
  ],
  [
    "library/importPlaylistLink.tsx",
    /<CatalogLine header className="mb-2">\s*\{strings\.imports\.importFromLink\}/,
  ],
  ["library/importPlaylistLink.tsx", /<CatalogLine header className="mb-2">\s*\{link\.service/],
  ["share/sharePlaylist.tsx", /<CatalogLine header className="mb-2">\s*\{strings\.share\.share\}/],
  [
    "library/ReleaseDateSheet.tsx",
    /<CatalogLine header className="mb-2">\s*\{text\.releaseDateTitle\}/,
  ],
  ["library/SongEdits.tsx", /<CatalogLine header className="mb-2">\s*\{labels\.editSong\}/],
  ["library/SongNotFoundCard.tsx", /<CatalogLine header className="mb-2">\s*\{card\.heading\}/],
  [
    "library/ArtistChoice.tsx",
    /<CatalogLine header className="mb-2">\s*\{strings\.library\.goToArtist\}/,
  ],
  [
    "library/PlaylistPickerSearch.tsx",
    /<CatalogLine header className="flex-1">\s*\{strings\.playlists\.addToPlaylist\}/,
  ],
  ["library/PlaylistSheets.tsx", /<CatalogLine header className="mb-2">\s*\{request\.title\}/],
  ["overlay/titleChoices.tsx", /<CatalogLine header>\{group\.heading\}/],
  [
    "recognize/RecognizeCard.tsx",
    /<CatalogLine header className="mb-2">\s*\{strings\.playbackText\.recognizeSong\}/,
  ],
  ["collaboration/collaborativePlaylists.tsx", /<CatalogLine header>\{t\.invite\}/],
  [
    "collaboration/collaborativePlaylists.tsx",
    /<CatalogLine header className="mb-2">\s*\{t\.members\}/,
  ],
  ["settings/PublishSheet.tsx", /<CatalogLine header className="mb-2">\s*\{offer\.heading\}/],
  ["settings/LookNameSheet.tsx", /<CatalogLine header className="mb-2">\s*\{request\.heading\}/],
  ["components/ArrangementEditor.tsx", /<CatalogLine header>\{hiddenHeading\}/],
];

test("every card and sheet head is a heading to TalkBack, 8dp over its group", () => {
  for (const [path, head] of HEADS) assert.match(read(path), head, path);
});

test("the link card's head comes from the catalogue", () => {
  assert.doesNotMatch(read("library/importPlaylistLink.tsx"), />Import from a link</);
});

test("a card's later group heads sit 40dp under the group before and 8dp over their own", () => {
  // A card that runs up mirrors its groups, so the head's gaps swap to keep it on its own group.
  assert.match(
    read("overlay/titleChoices.tsx"),
    /flow === "up"\s*\?\s*\{ paddingTop: CELL, paddingBottom: GROUP_GAP \}\s*:\s*\{ paddingTop: GROUP_GAP, paddingBottom: CELL \}/,
  );
  assert.match(
    read("components/ArrangementEditor.tsx"),
    /marginTop: empty \? 0 : SECTION_GAP, paddingBottom: CELL/,
  );
});
