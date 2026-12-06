import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askedVersions,
  isLyricPhraseQuery,
  isOriginalTrack,
  namedTopSource,
  queryNamesTitle,
  songVersionsOf,
  splitCoversAndRemixes,
  topNamedSong,
  type NamedSong,
} from "./index.ts";

const song = (title: string, ...artists: string[]): NamedSong => ({ title, artists });
const titles = (songs: readonly NamedSong[]): string[] =>
  songs.map((each) => `${each.title} / ${each.artists.join(", ")}`);

test("an original track carries no version note", () => {
  assert.equal(isOriginalTrack(song("Skyfall", "Adele")), true);
  assert.equal(isOriginalTrack(song("Skyfall - Remastered 2012", "Adele")), true);
  assert.equal(isOriginalTrack(song("Skyfall (Official Video)", "Adele")), true);
  assert.equal(isOriginalTrack(song("Love Is Blind (feat. Someone)", "Eve")), true);
  // Version words that are part of the title itself aren't notes.
  assert.equal(isOriginalTrack(song("Live and Let Die", "Wings")), true);
  assert.equal(isOriginalTrack(song("Cover Me Up", "Jason Isbell")), true);
  assert.equal(isOriginalTrack(song("Lyrics", "Someone")), true);
});

test("a title's notes and its artists mark covers and remixes", () => {
  assert.deepEqual(songVersionsOf(song("Skyfall (Official Lyric Video)", "Adele")), ["lyricVideo"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Lyrics)", "7clouds")), ["lyricVideo"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Karaoke Version)", "Sing King")), ["karaoke"]);
  assert.deepEqual(songVersionsOf(song("Skyfall", "Sing King Karaoke")), ["karaoke"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Instrumental)", "Adele")), ["instrumental"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Slowed + Reverb)", "Adele")), [
    "slowed",
    "reverb",
  ]);
  assert.deepEqual(songVersionsOf(song("Skyfall slowed", "Adele")), ["slowed"]);
  assert.deepEqual(songVersionsOf(song("Skyfall - Sped Up", "Adele")), ["spedUp"]);
  assert.deepEqual(songVersionsOf(song("Skyfall", "Nightcore Kitty")), ["nightcore"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (8D Audio)", "8D Tunes")), ["8d"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Remix)", "DJ X")), ["remix"]);
  assert.deepEqual(songVersionsOf(song("Skyfall - Live at the Royal Albert Hall", "Adele")), [
    "live",
  ]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Ao Vivo)", "Adele")), ["live"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (Adele Cover)", "Boyce Avenue")), ["cover"]);
  assert.deepEqual(songVersionsOf(song("Skyfall (In the Style of Adele)", "Ameritz")), ["cover"]);
});

test("a query names a song by its whole title, alone or with its artist", () => {
  assert.equal(queryNamesTitle("love is blind", song("Love Is Blind", "Eve")), true);
  assert.equal(queryNamesTitle("skyfall", song("Skyfall (Official Lyric Video)", "Adele")), true);
  assert.equal(queryNamesTitle("skyfall adele", song("Skyfall", "Adele")), true);
  assert.equal(queryNamesTitle("adele skyfall", song("Skyfall", "Adele")), true);
  assert.equal(queryNamesTitle("skyfall slowed", song("Skyfall (Slowed)", "Adele")), true);
  assert.equal(queryNamesTitle("skyfall adele slowed", song("Skyfall", "Adele")), true);
  assert.equal(queryNamesTitle("love is blind cover", song("Love Is Blind", "Eve")), true);
  // Another artist's song with that title, part of a title, or the artist alone don't.
  assert.equal(queryNamesTitle("skyfall adele", song("Skyfall", "Boyce Avenue")), false);
  assert.equal(queryNamesTitle("love is", song("Love Is Blind", "Eve")), false);
  assert.equal(queryNamesTitle("adele", song("Skyfall", "Adele")), false);
});

test("skyfall adele: Adele's original beats her lyric video and others' covers", () => {
  const found = [
    song("Skyfall (Official Lyric Video)", "Adele"),
    song("Skyfall", "Boyce Avenue"),
    song("Skyfall (Karaoke Version)", "Adele"),
    song("Skyfall", "Adele"),
  ];
  assert.deepEqual(
    topNamedSong("skyfall adele", found, (each) => each),
    song("Skyfall", "Adele"),
  );
});

test("a query asking for a version gets that version", () => {
  const found = [
    song("Skyfall", "Adele"),
    song("Skyfall (Slowed + Reverb)", "Adele"),
    song("Skyfall (Karaoke Version)", "Sing King"),
  ];
  const top = (query: string) => topNamedSong(query, found, (each) => each)?.title;
  assert.equal(top("skyfall slowed"), "Skyfall (Slowed + Reverb)");
  assert.equal(top("skyfall karaoke"), "Skyfall (Karaoke Version)");
  assert.equal(top("skyfall"), "Skyfall");
  // Version words that are the title's own ask for nothing.
  const wings = [song("Live and Let Die (Live)", "Wings"), song("Live and Let Die", "Wings")];
  assert.equal(topNamedSong("live and let die", wings, (each) => each)?.title, "Live and Let Die");
});

test("with no artist in the query, the first original with the title wins", () => {
  const found = [
    song("Love Is Blind (Lyrics)", "Eve"),
    song("Love Is Blind", "Eve"),
    song("Love Is Blind", "Janis Ian"),
  ];
  assert.deepEqual(
    topNamedSong("love is blind", found, (each) => each),
    song("Love Is Blind", "Eve"),
  );
  // With no original, the first song the query names.
  assert.deepEqual(
    topNamedSong("love is blind", found.slice(0, 1), (each) => each),
    song("Love Is Blind (Lyrics)", "Eve"),
  );
  assert.equal(
    topNamedSong("love", found, (each) => each),
    null,
  );
});

test("love is blind cover: another artist's recording, or one marked as a cover", () => {
  const found = [song("Love Is Blind", "Eve"), song("Love Is Blind (Cover)", "Someone")];
  assert.equal(
    topNamedSong("love is blind cover", found, (each) => each)?.title,
    "Love Is Blind (Cover)",
  );
});

test("the Library's named song is the top result before YouTube Music's", () => {
  const original = song("Skyfall", "Adele");
  const lyricVideo = song("Skyfall (Official Lyric Video)", "Adele");
  assert.equal(namedTopSource("skyfall adele", original, original), "library");
  assert.equal(namedTopSource("skyfall adele", null, original), "online");
  // The Library's version loses to YouTube Music's original, unless the query asks for it.
  assert.equal(namedTopSource("skyfall adele", lyricVideo, original), "online");
  assert.equal(namedTopSource("skyfall adele lyrics", lyricVideo, original), "library");
  assert.equal(namedTopSource("skyfall adele", lyricVideo, null), "library");
  assert.equal(namedTopSource("rolling in the deep", original, original), null);
  // An artist or album on top names no song.
  assert.equal(namedTopSource("adele", null, null), null);
});

test("covers and remixes split from the originals, keeping their order", () => {
  const found = [
    song("Skyfall (Official Lyric Video)", "Adele"),
    song("Skyfall", "Adele"),
    song("Skyfall", "Boyce Avenue"),
    song("Rolling in the Deep", "Adele"),
    song("Skyfall (Remix)", "DJ X"),
  ];
  const { originals, coversAndRemixes } = splitCoversAndRemixes(
    "skyfall adele",
    found,
    (each) => each,
  );
  assert.deepEqual(titles(originals), ["Skyfall / Adele", "Rolling in the Deep / Adele"]);
  assert.deepEqual(titles(coversAndRemixes), [
    "Skyfall (Official Lyric Video) / Adele",
    "Skyfall / Boyce Avenue",
    "Skyfall (Remix) / DJ X",
  ]);
  // With no artist in the query, songs that share a title are each an original.
  const loose = splitCoversAndRemixes("skyfall", found, (each) => each);
  assert.deepEqual(titles(loose.originals), [
    "Skyfall / Adele",
    "Skyfall / Boyce Avenue",
    "Rolling in the Deep / Adele",
  ]);
});

test("a query that is a song's title isn't a lyric phrase", () => {
  assert.equal(isLyricPhraseQuery("love is blind", true), false);
  assert.equal(isLyricPhraseQuery("love is blind", false), true);
});

test("a query's version words after the whole title ask for that version", () => {
  const rick = song("Never Gonna Give You Up", "Rick Astley");
  assert.deepEqual([...askedVersions("never gonna give you up sped up", rick)], ["spedUp"]);
  const oasis = song("Live Forever", "Oasis");
  assert.deepEqual([...askedVersions("live forever live", oasis)], ["live"]);
  assert.deepEqual([...askedVersions("live forever", oasis)], []);
  const found = [rick, song("Never Gonna Give You Up (Sped Up)", "Rick Astley")];
  assert.equal(
    topNamedSong("never gonna give you up sped up", found, (each) => each)?.title,
    "Never Gonna Give You Up (Sped Up)",
  );
  const live = [oasis, song("Live Forever (Live)", "Oasis")];
  assert.equal(
    topNamedSong("live forever live", live, (each) => each)?.title,
    "Live Forever (Live)",
  );
  assert.equal(topNamedSong("live forever", live, (each) => each)?.title, "Live Forever");
});

test("version words that name a song or an artist mark no version", () => {
  assert.equal(isOriginalTrack(song("Karaoke", "Drake")), true);
  assert.equal(isOriginalTrack(song("Remix to Ignition", "R. Kelly")), true);
  assert.equal(isOriginalTrack(song("Instrumental", "Someone")), true);
  assert.equal(isOriginalTrack(song("Stop That Train", "Lyrics Born")), true);
  assert.equal(isOriginalTrack(song("Because of You", "The Cover Girls")), true);
  // A note or a clear marker in an artist's name still does.
  assert.deepEqual(songVersionsOf(song("Karaoke (Karaoke Version)", "Sing King")), ["karaoke"]);
  assert.deepEqual(songVersionsOf(song("Remix to Ignition (Remix)", "DJ X")), ["remix"]);
  assert.deepEqual(songVersionsOf(song("Stop That Train (Live)", "Lyrics Born")), ["live"]);
  assert.deepEqual(songVersionsOf(song("Skyfall Slowed Reverb", "Adele")), ["slowed", "reverb"]);
});
