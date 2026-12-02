import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlbumRow, ArtistRow, SongRow } from "@wave/client";
import type { OnlineAlbum, OnlineArtist } from "@wave/client/db/playedEntities";
import type { Ranked, StatsSong } from "@wave/client/db/statsQueries";
import type { YtAlbumSong } from "@wave/core";

import {
  rankedAlbumKey,
  rankedAlbumsTarget,
  rankedArtistKey,
  rankedArtistsTarget,
  rankedSongsTarget,
  selectableArtists,
} from "./rankingSelection.ts";

const ranked = <A>(item: A): Ranked<A> => ({ item, countedPlays: 3 }) as Ranked<A>;

const album = (id: number): AlbumRow =>
  ({ id, title: `Album ${id}`, albumArtist: "A" }) as AlbumRow;
const onlineAlbum: OnlineAlbum = {
  id: "online-1",
  online: true,
  title: "Streamed",
  albumArtist: "A",
} as OnlineAlbum;
const artist = (id: number): ArtistRow => ({ id, name: `Artist ${id}` }) as ArtistRow;
const onlineArtist: OnlineArtist = {
  id: "online-a",
  online: true,
  name: "Streamed artist",
  thumbPath: null,
} as OnlineArtist;
const track = { id: 9, title: "Song" } as SongRow;
const ytSong = { videoId: "v1", title: "Streamed song" } as YtAlbumSong;

test("a song ranking's bar acts on its songs as the Library's songs and YT Music's", () => {
  const library: StatsSong = { source: "library", track };
  const stream = { source: "stream", song: ytSong } as StatsSong;
  assert.deepEqual(rankedSongsTarget([ranked(stream), ranked(library)]), {
    kind: "track",
    items: [{ ytSong }, { song: track }],
  });
});

test("an album ranking of Library albums offers the albums' own bar", () => {
  assert.deepEqual(rankedAlbumsTarget([ranked(album(2)), ranked(album(1))]), {
    kind: "album",
    items: [album(2), album(1)],
  });
});

test("an album played only from YT Music acts as a streamed album, read when the action runs", () => {
  const target = rankedAlbumsTarget([ranked(album(1)), ranked(onlineAlbum)]);
  assert.equal(target.kind, "mixed");
  assert.deepEqual(target, {
    kind: "mixed",
    items: [
      { kind: "album", item: album(1) },
      { kind: "onlineAlbum", item: onlineAlbum },
    ],
    readOnAction: true,
  });
});

test("album keys keep a Library album and a streamed one apart", () => {
  assert.notEqual(rankedAlbumKey(ranked(album(1))), rankedAlbumKey(ranked(onlineAlbum)));
  assert.equal(rankedAlbumKey(ranked(album(1))), rankedAlbumKey(ranked(album(1))));
});

test("an artist ranking selects its Library artists, with the artists' own bar", () => {
  const ranking = [ranked(artist(1)), ranked(onlineArtist), ranked(artist(2))];
  const selectable = selectableArtists(ranking);
  assert.deepEqual(
    selectable.map((entry) => entry.item),
    [artist(1), artist(2)],
  );
  assert.deepEqual(rankedArtistsTarget(selectable), {
    kind: "artist",
    items: [artist(1), artist(2)],
  });
  assert.equal(rankedArtistKey(ranking[0]!), "artist-1");
});
