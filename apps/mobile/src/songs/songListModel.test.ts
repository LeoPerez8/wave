import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo } from "react";
import { act, create } from "react-test-renderer";
import type { SongListRowSource } from "@wave/core";
import {
  createSongListModel,
  songRowPresentation,
  type SongRowPresentation,
} from "./songListModel.ts";
import { librarySongEntry, SINGLE_KIND_SONG_CARD, songsListEntry } from "./songListSources.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const sources: SongListRowSource[] = [1, 2, 3].map((id) => ({
  kind: "librarySummary",
  song: {
    id,
    title: `Song ${id}`,
    artist: "Artist",
    durationMs: 180000,
    explicit: "clean",
    hasFile: true,
  },
}));

test("a playing change renders only the old and new song; a star renders one song", () => {
  const model = createSongListModel();
  const renders = new Map<string, number>();
  const Row = memo((props: SongRowPresentation) => {
    renders.set(props.rowKey, (renders.get(props.rowKey) ?? 0) + 1);
    return null;
  });
  const list = (playing: number, starred: number | null) =>
    createElement(
      "list",
      null,
      ...sources.map((source, index) => {
        const props = model.row(source, {
          playing: index + 1 === playing,
          starred: index + 1 === starred,
        });
        return createElement(Row, { ...props, key: props.rowKey });
      }),
    );
  let root: ReturnType<typeof create>;
  act(() => {
    root = create(list(1, null));
  });
  renders.clear();
  act(() => root.update(list(2, null)));
  assert.deepEqual([...renders.keys()].toSorted(), ["1", "2"]);
  renders.clear();
  act(() => root.update(list(2, 3)));
  assert.deepEqual([...renders.keys()], ["3"]);
  act(() => root.unmount());
});

test("equivalent row inputs reuse their presentation, including unchanged download statuses", () => {
  const model = createSongListModel();
  const source = sources[0]!;
  const before = model.row(source, {
    playing: true,
    leading: { kind: "cover" },
    download: { kind: "queued" },
  });
  const after = model.row(
    { ...source },
    { playing: true, leading: { kind: "cover" }, download: { kind: "queued" } },
  );
  assert.equal(after, before);
});

test("paging keeps the song key as a loading slot becomes a song; shape determines recycling", () => {
  const model = createSongListModel();
  const loading = { kind: "loading", key: "1" } as const;
  assert.deepEqual(model.shape(loading), { recycleType: "loadingRow", oneLine: false });
  assert.equal(model.row(loading).rowKey, "1");
  assert.deepEqual(model.shape(sources[0]!), { recycleType: "librarySong", oneLine: false });
  assert.equal(model.row(sources[0]!).rowKey, "1");
  const disc = { kind: "discHeader", key: "disc-2", label: "Disc 2" } as const;
  assert.deepEqual(model.shape(disc), { recycleType: "discHeader", oneLine: false });
  assert.equal(model.row(disc).rowKey, "disc-2");
  const source = {
    kind: "ytMusic" as const,
    song: {
      videoId: "v",
      title: "Song",
      artists: ["Artist"],
      album: null,
      durationMs: null,
      artworkUrl: null,
      explicit: false,
    },
  };
  assert.deepEqual(model.shape(source), { recycleType: "ytSong", oneLine: false });
  assert.equal(model.row(source).rowKey, "yt:v");
  assert.equal(model.row({ ...source, occurrence: 1 }).rowKey, "yt:v:occurrence:1");
  assert.equal(model.row({ ...source, key: "persisted-entry" }).rowKey, "persisted-entry");
});

test("checking a song or advancing its missing download changes only that row's primitive props", () => {
  const model = createSongListModel();
  const missing: SongListRowSource = {
    kind: "missing",
    song: { id: 9, title: "Missing", artist: "Artist", durationMs: 180000, explicit: "explicit" },
  };
  const first = model.row(sources[0]!, { selection: "unchecked" });
  const queued = model.row(missing, { selection: "unchecked", download: { kind: "queued" } });
  const checked = model.row(missing, { selection: "checked", download: { kind: "queued" } });
  assert.equal(model.row(sources[0]!, { selection: "unchecked" }), first);
  assert.equal(checked.checked, true);
  assert.equal(checked.accessibilityRole, "checkbox");
  assert.equal(checked.accessibilityLabel, queued.accessibilityLabel);
  const progress = model.row(missing, {
    selection: "checked",
    download: { kind: "downloading", received: 25, total: 100 },
  });
  assert.equal(progress.progress, 0.25);
  assert.equal(progress.dimmed, true);
  assert.equal(progress.explicit, true);
  assert.match(progress.accessibilityLabel, /explicit/);
  assert.equal(model.row(sources[0]!, { selection: "unchecked" }), first);
  for (const value of Object.values(progress))
    assert.ok(
      value === null || typeof value !== "object",
      "leaf props contain no collections or state objects",
    );
});

test("the row cache releases old rows after its nearby-row budget", () => {
  const model = createSongListModel(2);
  const first = model.row(sources[0]!);
  model.row(sources[1]!);
  model.row(sources[2]!);
  assert.notEqual(model.row(sources[0]!), first);
});

test("a row goes by its list's key, so keyed press handlers find the item", () => {
  const model = createSongListModel();
  assert.equal(model.row(sources[0]!, {}, "playlist-item-40").rowKey, "playlist-item-40");
  assert.equal(model.row(sources[0]!).rowKey, "1");
});

test("a queue row has no star or length cell; History fades its cover and title, not the row", () => {
  const model = createSongListModel();
  const track = { title: "Song", artist: "Artist", thumbPath: null };
  const upNext = model.row({ kind: "queue", entry: { key: "a", trackId: "1" }, track });
  assert.equal(upNext.trailing, false);
  assert.equal(upNext.dimmed, false);
  assert.equal(upNext.fadedCover, false);
  const history = model.row({
    kind: "queue",
    entry: { key: "b", trackId: "1" },
    track,
    history: true,
  });
  assert.equal(history.dimmed, false);
  assert.equal(history.fadedCover, true);
  assert.equal(history.accessibilityLabel, "Song, Artist, downloaded");
  assert.equal(model.row(sources[0]!).trailing, true);
});

test("a queue row built again with the same entry keeps its presentation (#1441)", () => {
  const model = createSongListModel();
  const track = { title: "Song", artist: "Artist", thumbPath: null };
  // The Queue builds each row's source, its entry too, afresh on every render.
  const row = (trackId: string) =>
    model.row({ kind: "queue", entry: { key: "a", trackId }, track }, {}, "a");
  const first = row("1");
  assert.equal(row("1"), first);
  assert.notEqual(row("2"), first);
});

test("a song row's cover follows the artwork helper's order: the thumbnail derived from the original wins over another medium file", () => {
  const hash = "0123456789abcdef0123456789abcdef01234567";
  const presented = songRowPresentation({
    kind: "library",
    song: {
      id: 7,
      title: "Song",
      artist: "Artist",
      durationMs: 180000,
      explicit: "clean",
      path: "/music/song.flac",
      thumbPath: null,
      mediumPath: "/data/files/covers/song-medium.jpg",
      artworkPath: `/data/files/artwork/${hash}.jpg`,
    },
  });
  assert.equal(presented.artworkUri, `content://dev.leoperez.wave.artwork/thumbnail/${hash}`);
});

test("a matched playlist Library row passes the Track's cached thumbnail into its row", () => {
  const hash = "0123456789abcdef0123456789abcdef01234567";
  const entry = librarySongEntry({
    id: 7,
    path: "/music/song.flac",
    title: "Song",
    artist: "Artist",
    album: "Album",
    durationMs: 180_000,
    thumbPath: `/data/files/artwork/${hash}_thumb.jpg`,
    artworkPath: `/data/files/artwork/${hash}.jpg`,
    titleSort: "song",
    artistSort: "artist",
    albumSort: "album",
    addedAt: 0,
    albumId: 1,
    artistId: 1,
    artistIds: [1],
    discNumber: null,
    trackNumber: null,
    year: null,
    genre: null,
    hasLyrics: false,
    explicit: "clean",
  });
  assert.equal(
    songRowPresentation(entry.source).artworkUri,
    `file:///data/files/artwork/${hash}_thumb.jpg`,
  );
});

test("a song card's row leads with its rounded cover and no play disc, and keeps its kind line", () => {
  const row = songRowPresentation(
    {
      kind: "librarySummary",
      song: {
        id: 1,
        title: "Song 1",
        artist: "Artist",
        durationMs: 180000,
        explicit: "clean",
        hasFile: true,
        thumbPath: null,
      },
    },
    { leading: { kind: "cover" }, kindLine: true },
  );
  assert.equal(row.leading, "cover");
  assert.equal(row.secondLine, "Song · Artist");
});

test("Library › Songs, a genre's songs and Favorites show the credit first, the kind still spoken", () => {
  const summary = {
    id: 1,
    title: "The Abyss",
    artist: "Three Days Grace",
    durationMs: 249000,
    explicit: "clean",
    hasFile: true,
    albumId: 1,
    artistId: 1,
    fixable: false,
    thumbPath: null,
  } as const;
  const songs = songsListEntry(1, summary);
  const row = songRowPresentation(songs.source, songs.state);
  assert.equal(row.leading, "cover");
  assert.equal(row.secondLine, "Three Days Grace");
  assert.equal(row.accessibilityLabel, "The Abyss, Song · Three Days Grace, downloaded");
  assert.equal(row.secondLineNote, null);
  const probable = songsListEntry(1, summary, true);
  assert.equal(songRowPresentation(probable.source, probable.state).secondLineNote, "Probable");
  assert.equal(songsListEntry(2, undefined).source.kind, "loading");
  const favorite = songRowPresentation(
    {
      kind: "ytMusic",
      song: {
        videoId: "v",
        title: "The Abyss",
        artists: ["Three Days Grace"],
        album: null,
        durationMs: null,
        artworkUrl: null,
        explicit: false,
      },
    },
    SINGLE_KIND_SONG_CARD,
  );
  assert.equal(favorite.leading, "cover");
  assert.equal(favorite.secondLine, "Three Days Grace");
  assert.equal(favorite.accessibilityLabel, "The Abyss, Song · Three Days Grace");
});

test("an album's track credited as the album is a one-line row from its entry alone", () => {
  const model = createSongListModel();
  const album = { credit: "Artist", compilation: false };
  const [first] = sources;
  const entry = { source: first!, state: { album } };
  assert.equal(model.shape(entry.source, entry.state).oneLine, true);
  assert.equal(model.shape(entry.source).oneLine, false);
  // A download in progress keeps the height its entry gave it.
  const downloading = model.row(entry.source, {
    album,
    download: { kind: "queued" },
  });
  assert.equal(downloading.oneLine, true);
  const shown = model.row(entry.source, { album });
  assert.equal(shown.oneLine, true);
  assert.equal(shown.secondLine, "");
});

test("a ranking by plays gets the count cell, which grows instead of clipping", () => {
  const source = sources[0]!;
  assert.equal(songRowPresentation(source).trailingWidth, "length");
  const ranked = songRowPresentation(source, { countedPlays: 1234 });
  assert.equal(ranked.trailingWidth, "count");
  assert.equal(ranked.trailingText, "1,234×");
  assert.equal(songRowPresentation(source, { trailingLabel: "9:41 AM" }).trailingWidth, "wide");
});

test("a compact list's rows have no length or star cell, keep a favorite's star and say the length", () => {
  const compact = createSongListModel(256, true);
  const source = {
    kind: "ytMusic" as const,
    song: {
      videoId: "v",
      title: "Song",
      artists: ["Artist"],
      album: null,
      durationMs: 215000,
      artworkUrl: null,
      explicit: false,
    },
  };
  const row = compact.row(source, { starred: true });
  assert.equal(row.compact, true);
  assert.equal(row.trailing, false);
  assert.equal(row.starred, true);
  assert.equal(row.accessibilityLabel, "Song, Artist, 3:35");
  assert.equal(compact.row(source, { starred: true }), row, "an unchanged row keeps its object");
  assert.equal(compact.row(source).starred, false);
  const untimed = { ...source, song: { ...source.song, durationMs: null } };
  assert.equal(compact.row(untimed).accessibilityLabel, "Song, Artist");
});

test("a compact list leaves the other lists' rows as they were", () => {
  const row = createSongListModel().row(sources[0]!, { starred: true });
  assert.equal(row.trailing, true);
  assert.equal("compact" in row, false);
  assert.deepEqual(row, songRowPresentation(sources[0]!, { starred: true }, "1"));
});
