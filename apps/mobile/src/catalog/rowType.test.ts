import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Every song, album, artist, playlist and genre row sets its title in Subheadline 500 over
 * Footnote (DESIGN.md › The One Row Type Rule, #2850, #2883). A list that sets its own is caught by
 * what such a row looks like: a line of Body cut at one line. What isn't one of those rows is
 * listed here with its reason.
 */
const SRC = fileURLToPath(new URL("..", import.meta.url));

const NOT_LIST_ROWS: Readonly<Record<string, string>> = {
  "catalog/PlayShuffle.tsx": "a button's caption",
  "home/DjCard.tsx": "the DJ card's one-line action button label",
  "catalog/SwipeableRow.tsx": "a swipe action's caption",
  "catalog/cards/CardParts.tsx": "a tile's caption; the same title in a row is Subheadline",
  "collaboration/InvitePreviewScreen.tsx": "the invite's own status line",
  "collaboration/PersonLine.tsx": "a person in a collaboration",
  "components/CompactTitle.tsx": "a page's title beside Back",
  "library/ArtistAwards.tsx": "an award",
  "library/PlaylistSheets.tsx": "a sheet's heading: what is being added",
  "nowPlaying/MiniCopies.tsx": "the mini player's two lines, drawn again as it grows (#3267)",
  "nowPlaying/RelatedCarousel.tsx": "a section's heading",
  "nowPlaying/TrackHeader.tsx": "Now Playing's track header, which keeps its type (#2850)",
  "overlay/CardHeading.tsx": "a menu's heading",
  "overlay/ToastHost.tsx": "a toast's action",
  "playback/MiniPlayer.tsx": "the mini player, which keeps its type (#2850)",
  "search/ArtistCompletion.tsx": "the search field's own text, completed",
  "settings/DownloadsList.tsx": "a download group's heading",
  "settings/LookMenu.tsx": "a menu's heading",
  "settings/LookPreviewBar.tsx": "the previewed look's name",
  "settings/LooksSettingsSection.tsx": "a section's heading",
  "settings/SpotifySettingsSection.tsx": "a Settings row",
  "settings/ThemeSettingsSection.tsx": "a Settings row",
  "settings/WaveAccountSettingsSection.tsx": "a Settings row",
  "settings/YtMusicSettingsSection.tsx": "a Settings row",
  "songs/SongList.tsx": "a disc's heading",
};

/** Each `<Text …>` tag of [source], its braces balanced: a `>` inside one ends no tag. */
const textTags = (source: string): string[] =>
  [...source.matchAll(/<Text\b/g)].map(({ index }) => {
    let depth = 0;
    let end = index;
    for (; end < source.length && (depth > 0 || source[end] !== ">"); end++)
      depth += source[end] === "{" ? 1 : source[end] === "}" ? -1 : 0;
    return source.slice(index, end);
  });

/** Whether [source] draws a `Text` in Body, always or in some case, held to one line. */
const drawsBodyRow = (source: string): boolean =>
  textTags(source).some(
    (tag) =>
      /\bvariant=(?:"body"|\{[^}]*"body"[^}]*\})/.test(tag) && /\bnumberOfLines=\{1\}/.test(tag),
  );

test("no list sets its rows in Body (#2883)", () => {
  const found = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) => drawsBodyRow(readFileSync(join(SRC, file), "utf8")))
    .map((file) => file.replaceAll("\\", "/"))
    .sort();
  // A file listed that no longer draws one comes off the list.
  assert.deepEqual(found, Object.keys(NOT_LIST_ROWS).sort());
});
