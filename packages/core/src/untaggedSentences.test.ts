import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "./index.ts";

// Every sentence of the Portuguese catalogue that takes a name either translates an untagged
// song's artist or album, or is listed here as naming something else (#2739). A new sentence
// that is neither fails until its author picks one.

/** Arguments that are an artist or an album in any sentence. */
const TAGS = new Set(["artist", "album", "credit", "byline"]);
/** Arguments that are a name of some kind: the sentence is in one of the two lists below. */
const NAMES = new Set(["name", "names", "title", "seed", "guest", "value0", "value1"]);

/** Sentences whose such argument is an artist or an album, or may be. */
const TRANSLATED = new Set([
  "discover.andOthers.names",
  "discover.mixTitle.name",
  "dj.artistTile.name",
  "dj.removeFromSelection.name",
  "home.djCard.selection.names",
  "library.albumLabel.title",
  "library.artistLabel.name",
  "library.coverOf.title",
  "library.followArtist.name",
  "library.followState.name",
  "library.goTo.name",
  "library.viewCover.title",
  "playbackText.completeWithValue.name",
  "playbackText.nowPlayingValueValue.value1",
  "playbackText.playingFromName.name",
  "playbackText.removeValueFromRecentSearches.value0",
  "smartRules.listed.names",
]);
/**
 * The rest, by group or sentence: a playlist, a person, a Look, a folder, a genre, a count, a
 * song's own title, or a queue's seed (`magicSeedTitle` translates it, knowing its kind).
 */
const AS_WRITTEN = [
  "arrangement",
  "collaboration",
  "collaborativeMenu",
  "collaborativePage",
  "desktopLayout",
  "desktopLibrary",
  "desktopOutput",
  "discover.pageOf",
  "discover.saved",
  "discover.startMagicQueue.title",
  "dj.personTile",
  "fixSongs",
  "home.djCard.jam",
  "home.otherOrbits",
  "imports",
  "library.oneFolder",
  "library.playlistLabel",
  "library.snapshotSongNotFound",
  "library.songLabel.title",
  "library.sortLabel",
  "library.storage.share",
  "libraryHealth",
  "looks",
  "madeForYou.takenOut",
  "newReleases.playSection",
  "party",
  "playbackText.addValueToQueue",
  "playbackText.explicitNotAdded",
  "playbackText.explicitNotPlayed",
  "playbackText.explicitSkipped",
  "playbackText.favoriteValue",
  "playbackText.fromOrbits",
  "playbackText.fromSong",
  "playbackText.geniusLyricsResult.title",
  "playbackText.jamPlaylistName",
  "playbackText.magicQueueFrom",
  "playbackText.magicQueueJam",
  "playbackText.magicQueueOrbit",
  "playbackText.magicQueuePlaylistName",
  "playbackText.magicRefineLines.song",
  "playbackText.magicSearchLines.song",
  "playbackText.noSongsFoundLikeValue",
  "playbackText.nothingInYourLibraryMatchesValue",
  "playbackText.nowPlayingValueValue.value0",
  "playbackText.pageValueOfValue",
  "playbackText.pauseValue",
  "playbackText.playValue",
  "playbackText.queueSaved",
  "playbackText.relatedFrom",
  "playbackText.removeValueFromFavorites",
  "playbackText.removeValueFromUpNext",
  "playbackText.selectUpToValueLines",
  "playbackText.showAllValue",
  "playbackText.skipped",
  "playbackText.theBestValueOfValueKeepTypingToNarrowThemDown",
  "playbackText.theseLyricsAreAlreadyInValue",
  "playbackText.upNextFrom",
  "playbackText.valueOfValue",
  "playlists",
  "settings",
  "share",
  "songDeletion",
  "stats.genre.monthsShare",
  "stats.genreBarLabel",
];

type Sentence = (...args: unknown[]) => string;

const sentencesOf = (group: object, path = ""): [string, Sentence][] =>
  Object.entries(group).flatMap(([key, value]): [string, Sentence][] => {
    const at = path === "" ? key : `${path}.${key}`;
    if (typeof value === "function") return [[at, value as Sentence]];
    return typeof value === "object" && value !== null ? sentencesOf(value as object, at) : [];
  });
/** A sentence's argument names, which stripping the types leaves in its source. */
const argumentsOf = (sentence: Sentence): string[] =>
  (/^\(([^)]*)\)/.exec(sentence.toString())?.[1] ?? "")
    .split(",")
    .map((name) => name.trim().split(/[\s=]/)[0]!)
    .filter((name) => name !== "");
const LINE = { kind: "listening", minutes: 3, song: { title: "Song", credit: "Band" } };
const given = (name: string, value: string): unknown =>
  name === "names" ? [value] : name === "problems" ? [] : name === "line" ? LINE : value;

const named = sentencesOf(catalogueOf("pt-BR", "desktop")).flatMap(([path, sentence]) => {
  const names = argumentsOf(sentence);
  return names.flatMap((name, at) => {
    const says = (value: string) =>
      sentence(
        ...names.map((other, i) =>
          i === at ? given(name, value) : other === "more" ? 0 : given(other, "x"),
        ),
      );
    return TAGS.has(name) || NAMES.has(name) ? [{ path: `${path}.${name}`, name, says }] : [];
  });
});
const asWritten = (path: string): boolean =>
  AS_WRITTEN.some((listed) => path === listed || path.startsWith(`${listed}.`));

test("every sentence that takes a name says which kind it is", () => {
  assert.ok(named.length > 100);
  assert.deepEqual(
    named
      .filter(({ name, path }) => NAMES.has(name) && TRANSLATED.has(path) === asWritten(path))
      .map(({ path }) => path),
    [],
  );
});

test("a sentence translates an untagged song's artist or album, and nothing longer", () => {
  const translated = named.filter(({ name, path }) => TAGS.has(name) || TRANSLATED.has(path));
  assert.ok(translated.length > 30);
  for (const { path, says } of translated) {
    const line = `${says(UNKNOWN_ARTIST)} ${says(UNKNOWN_ALBUM)}`;
    assert.match(line, /Artista desconhecido|Álbum desconhecido/, path);
    assert.ok(says("Unknown Album Live").includes("Unknown Album Live"), path);
  }
});

test("a sentence leaves a playlist's, a person's or a song's own name as written", () => {
  for (const { path, name, says } of named)
    if (NAMES.has(name) && asWritten(path)) {
      assert.ok(says(UNKNOWN_ALBUM).includes(UNKNOWN_ALBUM), path);
      assert.ok(says(UNKNOWN_ARTIST).includes(UNKNOWN_ARTIST), path);
    }
});

test("another orbit's line names an untagged song's artist in Portuguese", () => {
  const { line, lineLabel } = catalogueOf("pt-BR").home.otherOrbits;
  for (const kind of ["listening", "listened"]) {
    const heard = { ...LINE, kind, song: { ...LINE.song, credit: UNKNOWN_ARTIST } } as never;
    assert.match(line(heard), /Artista desconhecido/);
    assert.match(lineLabel("Marina", heard), /Artista desconhecido/);
  }
});
