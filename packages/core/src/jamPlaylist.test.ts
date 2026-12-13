import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  jamPlaylist,
  OWNER_TASTE_MEMBER,
  unsearchedTrackId,
  type MagicTasteAccount,
  type MagicTasteMember,
  type YtSong,
} from "./index.ts";

const account = (name: string): MagicTasteAccount => ({
  accountId: `acc-${name.toLowerCase()}`,
  name,
  photo: null,
  summary: { at: 0, orbit: [], taste: { songs: [], artists: [], genres: [] }, disliked: [] },
});

const ytSong = (videoId: string): YtSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const jam = (...tasteMembers: MagicTasteMember[]) => ({ tasteMembers });
const streamed = (trackId: string): YtSong | null =>
  trackId.startsWith("yt:") ? ytSong(trackId.slice(3)) : null;

describe("jamPlaylist", () => {
  test("names the playlist after the Jam's people in selection order, leaving the owner out", () => {
    const session = jam(account("Marina"), OWNER_TASTE_MEMBER, account("Caio"));
    assert.equal(jamPlaylist(session, [], streamed).name, "Jam · Marina, Caio");
    assert.equal(
      jamPlaylist(session, [], streamed, catalogueOf("pt-BR")).name,
      "Jam · Marina, Caio",
    );
    assert.equal(
      jamPlaylist(jam(OWNER_TASTE_MEMBER, account("Ana")), [], streamed).name,
      "Jam · Ana",
    );
  });

  test("keeps a long name within a playlist name's length", () => {
    const names = Array.from({ length: 6 }, (_, n) => `${"Somebody".repeat(3)}${n}`);
    const { name } = jamPlaylist(jam(...names.map(account)), [], streamed);
    assert.ok([...name].length <= 100);
    assert.ok(name.startsWith("Jam · SomebodySomebodySomebody0, "));
  });

  test("holds the queue's songs in order: Library songs by id, streamed ones as YT Music entries", () => {
    const listed = { title: "Listed", artists: ["Someone"], album: null, durationMs: null };
    const songs = jamPlaylist(
      jam(account("Marina"), account("Caio")),
      ["12", "yt:abc", unsearchedTrackId({ ...listed, artworkUrl: null }), "7"],
      streamed,
    ).songs;
    assert.deepEqual(songs, [
      { source: "library", trackId: 12 },
      { source: "stream", song: ytSong("abc") },
      { source: "unsearched", song: { ...listed, artworkUrl: null } },
      { source: "library", trackId: 7 },
    ]);
  });

  test("leaves out a streamed song whose details aren't known, and an id nothing reads", () => {
    const songs = jamPlaylist(
      jam(account("Marina"), account("Caio")),
      ["yt:gone", "3", "nonsense"],
      (trackId) => (trackId === "yt:gone" ? null : streamed(trackId)),
    ).songs;
    assert.deepEqual(songs, [{ source: "library", trackId: 3 }]);
  });
});
