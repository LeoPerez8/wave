/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { selectArtists, refreshArtistImages } from "./artists.ts";
import { selectLinkRows, selectNamedRows, selectNameOf } from "./links.ts";
import { createPlaylist, deletePlaylist, renamePlaylist } from "./playlists.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;
let airbag: { albumId: number; artistId: number };

beforeEach(async () => {
  db = await openTestDatabase();
  const id = addTrack(db, {
    title: "Airbag",
    album: "OK Computer",
    artist: "Radiohead",
    year: 1997,
    durationMs: 284_000,
    artworkHash: "okc",
  });
  addTrack(db, { title: "Lucky", album: "OK Computer", artist: "Radiohead", durationMs: 259_000 });
  addTrack(db, { title: "Everything", album: "Kid A", artist: "Radiohead" });
  const track = db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get();
  airbag = { albumId: track?.albumId ?? -1, artistId: track?.artistId ?? -1 };
});

describe("selectLinkRows", () => {
  test("reads the album and artist rows a song links to, as their lists show them", () => {
    const { album, artist } = selectLinkRows(db, airbag);
    assert.equal(album?.title, "OK Computer");
    assert.equal(album?.albumArtist, "Radiohead");
    assert.equal(album?.year, 1997);
    assert.equal(album?.trackCount, 2);
    assert.equal(album?.durationMs, 543_000);
    assert.equal(album?.artworkPath, "/covers/okc.jpg");
    assert.equal(artist?.name, "Radiohead");
    assert.equal(artist?.albumCount, 2);
    assert.equal(artist?.trackCount, 3);
  });

  test("reads only the links asked for", () => {
    assert.equal(selectLinkRows(db, { artistId: airbag.artistId }).album, null);
    assert.equal(selectLinkRows(db, { albumId: airbag.albumId }).artist, null);
  });

  test("an album or artist gone from the library reads as null", () => {
    assert.deepEqual(selectLinkRows(db, { albumId: 9999, artistId: 9999 }), {
      album: null,
      artist: null,
    });
  });

  test("an artist reads as the Artists list shows it, counting the songs on their albums", () => {
    addTrack(db, {
      title: "Otis",
      album: "Watch the Throne",
      artist: "Jay-Z",
      albumArtist: "Kanye West",
      artworkHash: "wtt",
    });
    const stronger = addTrack(db, { title: "Stronger", album: "Graduation", artist: "Kanye West" });
    addTrack(db, { title: "Run This Town", album: "The Blueprint 3", artist: "Jay-Z" });
    refreshArtistImages(db);
    const kanyeId =
      db.select().from(schema.tracks).where(eq(schema.tracks.id, stronger)).get()?.artistId ?? -1;
    const { artist } = selectLinkRows(db, { artistId: kanyeId });
    assert.equal(artist?.albumCount, 2);
    assert.equal(artist?.trackCount, 2);
    assert.deepEqual(artist, selectArtists(db, { ids: [kanyeId] })[0]);
  });
});

describe("selectNamedRows", () => {
  test("reads only the artists of those names and the albums they're credited on, as the lists show them", () => {
    addTrack(db, {
      title: "Joga",
      album: "Homogenic",
      artist: "Björk",
    });
    const { artists, albums } = selectNamedRows(db, ["RADIOHEAD", "Nobody"]);
    assert.deepEqual(artists, selectArtists(db, { ids: [airbag.artistId] }));
    assert.deepEqual(
      albums.map((album) => album.title),
      ["Kid A", "OK Computer"],
    );
    assert.deepEqual(selectNamedRows(db, ["Nobody"]), { artists: [], albums: [] });
  });

  test("finds an artist whose name hasn't been keyed since an upgrade", () => {
    db.update(schema.artists).set({ followKey: null }).run();
    assert.deepEqual(
      selectNamedRows(db, ["radiohead"]).artists.map((artist) => artist.name),
      ["Radiohead"],
    );
  });

  test("reads an album kept by its id too, whatever its artists' names find", () => {
    const named = (names: readonly string[], albumId: number) =>
      selectNamedRows(db, names, albumId).albums.map((album) => album.title);
    assert.deepEqual(named(["Nobody"], airbag.albumId), ["OK Computer"]);
    assert.deepEqual(named([], airbag.albumId), ["OK Computer"]);
    assert.deepEqual(named(["Radiohead"], airbag.albumId), ["Kid A", "OK Computer"]);
    assert.deepEqual(named(["Nobody"], 9999), []);
  });

  test("reads an artist whose name is only symbols", () => {
    addTrack(db, { title: "Heart", album: "Myth Takes", artist: "!!!" });
    assert.deepEqual(
      selectNamedRows(db, ["!!!"]).artists.map((artist) => artist.name),
      ["!!!"],
    );
  });

  test("reads Various Artists' compilations", () => {
    addTrack(db, {
      title: "Hit",
      album: "Now 50",
      artist: "Björk",
      albumArtist: "Various Artists",
    });
    assert.deepEqual(
      selectNamedRows(db, ["Various Artists"]).albums.map((album) => album.title),
      ["Now 50"],
    );
  });
});

describe("selectNameOf", () => {
  test("reads an artist's or a genre's name, null for one the Library doesn't have", () => {
    addTrack(db, { title: "Nude", artist: "Radiohead", genre: "Art Rock" });
    const genre = db.select().from(schema.genres).where(eq(schema.genres.name, "Art Rock")).get();
    assert.equal(selectNameOf(db, "artist", airbag.artistId), "Radiohead");
    assert.equal(selectNameOf(db, "genre", genre?.id ?? -1), "Art Rock");
    assert.equal(selectNameOf(db, "artist", 9999), null);
    assert.equal(selectNameOf(db, "genre", 9999), null);
  });

  test("follows a playlist's rename, and reads null once it's deleted", () => {
    const id = createPlaylist(db, "Na estrada", [], 1).playlistId;
    assert.equal(selectNameOf(db, "playlist", id), "Na estrada");
    renamePlaylist(db, id, "Night drive", 2);
    assert.equal(selectNameOf(db, "playlist", id), "Night drive");
    deletePlaylist(db, id, 3);
    assert.equal(selectNameOf(db, "playlist", id), null);
  });
});
