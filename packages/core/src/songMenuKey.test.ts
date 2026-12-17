import assert from "node:assert/strict";
import { test } from "node:test";

import {
  favoritesDownloadable,
  itemActions,
  menuMissingSound,
  songMenuKey,
  ytSongMenu,
  ytSongMenuKey,
  type ActionItem,
  type ActionSubject,
  type StreamedArtistLink,
  type YtDownloadStatus,
  type YtSongActionOptions,
} from "./index.ts";

const actions = (subject: ActionSubject): string =>
  itemActions(subject)
    .map((entry) => entry.action)
    .join(",");

/** Every combination of [choices]' values, one object each. */
const combos = <T extends Record<string, readonly unknown[]>>(
  choices: T,
): { [K in keyof T]: T[K][number] }[] =>
  Object.entries(choices).reduce<Record<string, unknown>[]>(
    (all, [key, values]) => all.flatMap((one) => values.map((value) => ({ ...one, [key]: value }))),
    [{}],
  ) as { [K in keyof T]: T[K][number] }[];

/** Asserts that subjects sharing a key always plan the same actions, and returns the keys seen. */
const keysPlanAlike = <S>(
  subjects: readonly S[],
  key: (s: S) => string | null,
  plan: (s: S) => string,
) => {
  const planned = new Map<string, string>();
  for (const subject of subjects) {
    const k = key(subject);
    assert.notEqual(k, null);
    const shown = plan(subject);
    const before = planned.get(k!);
    if (before === undefined) planned.set(k!, shown);
    else assert.equal(shown, before, `key ${k} planned two menus`);
  }
  return planned;
};

const download = (kind: YtDownloadStatus["kind"] | null): YtDownloadStatus | null =>
  kind === null
    ? null
    : ({ kind, received: 0, total: null, error: null } as unknown as YtDownloadStatus);

test("one song's menu key plans alike wherever it repeats, and a playlist's songs share a few", () => {
  const items = combos({
    albumId: [undefined, 4, 9],
    artistIds: [undefined, [3], [3, 8]],
    favorite: [false, true],
    disliked: [false, true],
    inPlaylist: [false, true],
    missing: [false, true],
    download: [null, "queued", "failed"] as const,
    fixable: [false, true],
    needsSound: [false, true],
    source: ["file", "streamed", "unsearched"] as const,
  }).map(({ source, download: kind, ...fields }): ActionItem => ({
    ...fields,
    download: download(kind),
    ...(source === "file" ? {} : { streamed: true, artistNames: ["Kate Bush"] }),
    ...(source === "unsearched" ? { unsearched: true } : {}),
  }));
  const subjects = combos({
    item: items,
    here: ["/library/playlist/4", "/library/album/9", "/library/artist/3"],
    onlineLookups: [false, true],
    missingSound: [false, true],
    ytMusic: [false, true],
    selectable: [false, true],
  }).map(({ item, ...rest }): ActionSubject => ({
    kind: "track",
    items: [item],
    surface: "menu",
    ...rest,
    streamedArtists: {
      enabled: true,
      libraryArtist: (name: string) => (name === "Kate Bush" ? { id: 3, name } : null),
    } as unknown as ActionSubject["streamedArtists"],
  }));
  const planned = keysPlanAlike(subjects, songMenuKey, actions);
  // Far fewer plans than songs: an album or artist matters only where it leads.
  assert.ok(planned.size < subjects.length / 20, `${planned.size} keys`);
  const onPlaylist = (albumId: number, artist: number): ActionSubject => ({
    kind: "track",
    items: [{ albumId, artistIds: [artist], inPlaylist: true }],
    surface: "menu",
    selectable: true,
    here: "/library/playlist/4",
  });
  assert.equal(songMenuKey(onPlaylist(1, 2)), songMenuKey(onPlaylist(500, 77)));
  // Only one song's menu has a key: a selection or another kind plans on its own.
  assert.equal(songMenuKey({ ...onPlaylist(1, 2), surface: "selection" }), null);
  assert.equal(songMenuKey({ kind: "album", items: [{}], here: "/" }), null);
  assert.equal(songMenuKey({ ...onPlaylist(1, 2), items: [{ albumId: 1 }, { albumId: 1 }] }), null);
});

test("a streamed song's menu key plans alike wherever it repeats", () => {
  const link = (kind: "open" | "choose" | "here" | null) =>
    kind === null
      ? undefined
      : ({ kind, target: { kind: "yt", name: "Kate Bush" } } as unknown as StreamedArtistLink<{
          id: number;
        }>);
  const cases = combos({
    artists: [null, "open", "choose", "here"] as const,
    favorite: [undefined, false, true],
    disliked: [undefined, false, true],
    inPlaylist: [false, true],
    album: [null, "", "MPREb_a", "MPREb_b"],
    ytAlbumHere: [null, "MPREb_a"],
    ytMusic: [false, true],
    selectable: [false, true],
    playing: [false, true],
    missingSound: [false, true],
    download: [null, "queued", "failed", "done"] as const,
    inLibrary: [false, true],
  });
  type Case = (typeof cases)[number];
  const options = (c: Case): YtSongActionOptions => ({
    favorite: c.favorite,
    disliked: c.disliked,
    inPlaylist: c.inPlaylist,
    album: c.album,
    ytAlbumHere: c.ytAlbumHere,
    ytMusic: c.ytMusic,
    selectable: c.selectable,
    playing: c.playing,
    missingSound: c.missingSound,
  });
  const planned = keysPlanAlike(
    cases,
    (c) => ytSongMenuKey(link(c.artists), options(c), download(c.download), c.inLibrary),
    (c) =>
      ytSongMenu(link(c.artists), options(c), download(c.download), c.inLibrary)
        .map((entry) => entry.action)
        .join(","),
  );
  assert.ok(planned.size < cases.length / 4, `${planned.size} keys`);
});

test("a list's song menus offer Fix Song for missing sound as the React menu reads it", () => {
  // One batched read for the whole list: what lacks sound, by Library song and by video.
  const gaps = { ids: new Set([1]), videos: new Set(["lacking"]) };
  const library = (id: number) => ({ kind: "library", id }) as const;
  const stream = (videoId: string) => ({ kind: "stream", videoId }) as const;
  // The React menu reads it only with lookups on, never for an unsearched entry.
  assert.equal(menuMissingSound(library(1), gaps, true), true);
  assert.equal(menuMissingSound(library(2), gaps, true), false);
  assert.equal(menuMissingSound(library(1), gaps, false), false);
  assert.equal(menuMissingSound(stream("lacking"), gaps, true), true);
  assert.equal(menuMissingSound(stream("heard"), gaps, true), false);
  assert.equal(menuMissingSound(stream("lacking"), gaps, false), false);
  assert.equal(menuMissingSound({ kind: "unsearched" }, gaps, true), false);
  // A Library file with all its tags: the plan its key shares has Fix Song only lacking sound.
  const song = (id: number): ActionSubject => ({
    kind: "track",
    items: [{ albumId: 4, artistIds: [3], inPlaylist: true }],
    surface: "menu",
    selectable: true,
    onlineLookups: true,
    missingSound: menuMissingSound(library(id), gaps, true),
    here: "/library/playlist/4",
  });
  const files =
    "playNext,addToQueue,magicQueue,addToPlaylist,favorite,dislike,removeFromPlaylist,goToAlbum,goToArtist";
  assert.equal(actions(song(1)), `${files},fixSong,releaseDate,share,select,delete`);
  assert.equal(actions(song(2)), `${files},releaseDate,share,select,delete`);
  assert.notEqual(songMenuKey(song(1)), songMenuKey(song(2)));
  // A streamed entry's, from `ytSongMenu`, likewise.
  const streamed = (videoId: string) =>
    ytSongMenu(
      undefined,
      {
        inPlaylist: true,
        selectable: true,
        missingSound: menuMissingSound(stream(videoId), gaps, true),
      },
      null,
      false,
    )
      .map((entry) => entry.action)
      .join(",");
  assert.equal(
    streamed("lacking"),
    "playNext,addToQueue,addToPlaylist,removeFromPlaylist,fixSong,releaseDate,share,select,download",
  );
  assert.equal(
    streamed("heard"),
    "playNext,addToQueue,addToPlaylist,removeFromPlaylist,releaseDate,share,select,download",
  );
});

test("Favorites has something to download while a favorite lacks its file", () => {
  const song = {
    videoId: "v",
    title: "t",
    artists: [],
    album: null,
    durationMs: null,
    artworkUrl: null,
    explicit: false,
  };
  assert.equal(favoritesDownloadable([]), false);
  assert.equal(
    favoritesDownloadable([{ source: "library", track: { id: 1, path: "/a.m4a" } }]),
    false,
  );
  assert.equal(favoritesDownloadable([{ source: "library", track: { id: 1, path: null } }]), true);
  assert.equal(favoritesDownloadable([{ source: "stream", song }]), true);
  assert.equal(
    favoritesDownloadable([
      { source: "unavailable", song: { ...song, reason: "notFound" } },
    ] as never),
    false,
  );
});
