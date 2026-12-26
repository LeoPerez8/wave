import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  continueMagicQueue,
  EMPTY_QUEUE,
  isPlayingFromPage,
  MAGIC_QUEUE_CONTEXT,
  mixReplayContext,
  playingFrom,
  reduceQueue,
  startMagicQueue,
  upNextMove,
  type MagicSession,
  type QueueCommand,
  type PlayContextKind,
  type QueueContext,
  type QueueState,
} from "./index.ts";

// What Now Playing says the song plays from (#2803).

const run = (state: QueueState, ...commands: QueueCommand[]): QueueState =>
  commands.reduce((current, command) => reduceQueue(current, command, () => 0).state, state);

const start = (kind: PlayContextKind, id: string | null, trackIds = ["1", "2"]): QueueState =>
  run(EMPTY_QUEUE, { type: "play", trackIds, startIndex: 0, context: { kind, id } });

const next: QueueCommand = { type: "next" };
const page = (kind: string, id: string | number | null) => ({ kind: "page", page: { kind, id } });
const from = (kind: PlayContextKind, id: string | null) => playingFrom(start(kind, id), null);

const session = (seedTrack: string): MagicSession => {
  const started = startMagicQueue(
    { kind: "track", id: seedTrack, title: "Midnight City" },
    [{ trackId: seedTrack, artists: [], genre: null, style: null }],
    { id: "s1", random: () => 0 },
  );
  assert.ok(started !== null);
  return started.session;
};

describe("a page the song plays from", () => {
  const pages: readonly [string, QueueContext, { kind: string; id: string | number | null }][] = [
    ["a playlist", { kind: "playlist", id: "7" }, { kind: "playlist", id: 7 }],
    ["Favorites", { kind: "favorites", id: null }, { kind: "favorites", id: null }],
    [
      "a smart playlist",
      { kind: "smart", id: "just-arrived" },
      { kind: "smart", id: "just-arrived" },
    ],
    [
      "a YouTube Music playlist",
      { kind: "ytPlaylist", id: "PLx" },
      { kind: "ytPlaylist", id: "PLx" },
    ],
    ["an artist", { kind: "artist", id: "3" }, { kind: "artist", id: 3 }],
    ["a YouTube Music artist", { kind: "ytArtist", id: "UCx" }, { kind: "ytArtist", id: "UCx" }],
    [
      "a YouTube Music artist opened by name",
      { kind: "ytArtist", id: "name:M83" },
      { kind: "ytArtistNamed", id: "M83" },
    ],
    ["a genre", { kind: "genre", id: "4" }, { kind: "genre", id: 4 }],
    ["a mix", { kind: "discoverMix", id: "artist:m83" }, { kind: "discoverMix", id: "artist:m83" }],
    [
      "a mix played again from Recently played",
      mixReplayContext({ kind: "discoverMix", id: "artist:m83" }),
      { kind: "discoverMix", id: "artist:m83" },
    ],
  ];
  for (const [name, context, expected] of pages)
    test(name, () => {
      assert.deepEqual(from(context.kind, context.id), page(expected.kind, expected.id));
    });

  test("it stays through the list's songs", () => {
    assert.deepEqual(playingFrom(run(start("playlist", "7"), next), null), page("playlist", 7));
  });
});

describe("nothing", () => {
  const none: readonly [PlayContextKind, string | null][] = [
    ["album", "1"],
    ["ytAlbum", "MPREb_x"],
    ["search", null],
    ["song", "5"],
    ["songs", null],
    ["related", null],
    ["history", null],
    ["stats", "artist-3"],
    ["home", "most-played"],
    ["home", "favorites"],
    ["listeningNow", null],
    ["newReleases", "1-1"],
    ["recap", null],
    ["replay", "magic:s1"],
    // An invited playlist's preview, a playlist this Wave can't name, an unknown smart playlist.
    ["playlist", null],
    ["playlist", "x"],
    ["ytArtist", "name:"],
    ["smart", "from-a-newer-wave"],
    ["from-a-newer-wave" as PlayContextKind, "1"],
  ];
  for (const [kind, id] of none)
    test(`${kind} ${id ?? ""}`, () => assert.equal(from(kind, id), null));

  test("an empty queue", () => assert.equal(playingFrom(EMPTY_QUEUE, null), null));
});

describe("a song lined up by hand", () => {
  test("is Added by you, and the list's name comes back after it", () => {
    const added = run(
      start("playlist", "7"),
      { type: "playNext", trackIds: ["9"] },
      { type: "next" },
    );
    assert.deepEqual(playingFrom(added, null), { kind: "addedByYou" });
    assert.deepEqual(playingFrom(run(added, next), null), page("playlist", 7));
  });

  test("is Added by you over an album and a Magic Queue too", () => {
    const line: QueueCommand = { type: "playNext", trackIds: ["9"] };
    assert.deepEqual(playingFrom(run(start("album", "1"), line, next), null), {
      kind: "addedByYou",
    });
    const magic = run(start(MAGIC_QUEUE_CONTEXT, "s1", ["1"]), line, next);
    assert.deepEqual(playingFrom(magic, session("1")), { kind: "addedByYou" });
  });

  test("still is once dragged out of the Queue's section, and a playlist's song dragged in isn't", () => {
    const lined = run(start("playlist", "7", ["1", "2"]), { type: "addToQueue", trackIds: ["9"] });
    const [, nine, two] = lined.entries;
    const out = run(lined, { type: "move", ...upNextMove(lined, nine!.key, 0, true) }, next);
    assert.deepEqual(playingFrom(out, null), { kind: "addedByYou" });
    const into = run(lined, { type: "move", ...upNextMove(lined, two!.key, 0) }, next);
    assert.deepEqual(playingFrom(into, null), page("playlist", 7));
  });

  test("a guest's request is nothing", () => {
    const asked = run(
      start("playlist", "7", ["1"]),
      { type: "addToQueue", trackIds: ["9"], party: true },
      next,
    );
    assert.equal(playingFrom(asked, null), null);
  });
});

describe("Magic Queue", () => {
  const magicQueue = { kind: "magicQueue" };

  test("is the song it started from and those it picked", () => {
    const queue = run(start(MAGIC_QUEUE_CONTEXT, "s1", ["1"]), { type: "append", trackIds: ["2"] });
    assert.deepEqual(playingFrom(queue, session("1")), magicQueue);
    assert.deepEqual(playingFrom(run(queue, next), session("1")), magicQueue);
  });

  test("continuing a list, only the songs it picked", () => {
    const list = start("playlist", "7");
    const continued: MagicSession = {
      ...continueMagicQueue(session("7"), list),
      picks: { "8": { at: { batch: 1, place: 1 }, fit: "unknown" } },
    };
    const queue = run(
      list,
      { type: "continueMagicQueue", sessionId: "s1", from: list },
      { type: "append", trackIds: ["8"] },
    );
    assert.equal(playingFrom(queue, continued), null, "the list's own song");
    assert.equal(playingFrom(run(queue, next), continued), null, "its last one");
    assert.deepEqual(playingFrom(run(queue, next, next), continued), magicQueue);
  });

  test("a plain play of a song that went on as Related is nothing", () => {
    const queue = start(MAGIC_QUEUE_CONTEXT, "s1", ["1"]);
    assert.equal(playingFrom(queue, { ...session("1"), plainPlay: true }), null);
  });

  test("another session's, or none, is nothing", () => {
    const queue = start(MAGIC_QUEUE_CONTEXT, "s0", ["1"]);
    assert.equal(playingFrom(queue, session("1")), null);
    assert.equal(playingFrom(queue, null), null);
  });
});

test("the page showing is the one the song plays from", () => {
  const here = (kind: PlayContextKind, id: string | null, pathname: string) => {
    const shown = from(kind, id);
    assert.ok(shown?.kind === "page");
    return isPlayingFromPage(shown.page, pathname);
  };
  assert.ok(here("playlist", "7", "/library/playlist/7"));
  assert.ok(here("playlist", "7", "/playlists/playlist/7"));
  assert.ok(!here("playlist", "7", "/library/playlist/70"));
  assert.ok(!here("playlist", "7", "/library/playlist/7/add"));
  assert.ok(here("artist", "7", "/library/artist/7"));
  assert.ok(!here("genre", "7", "/library/artist/7"));
  assert.ok(here("favorites", null, "/favorites"));
  assert.ok(here("favorites", null, "/library/favorites"));
  assert.ok(here("smart", "just-arrived", "/library/smart/just-arrived"));
  assert.ok(here("ytPlaylist", "PLx", "/library/yt-playlist/PLx"));
  assert.ok(here("ytArtist", "UCx", "/library/yt-artist/UCx"));
  assert.ok(!here("ytArtist", "name:M83", "/library/yt-artist/by-name"));
  assert.ok(here("discoverMix", "artist:m83", "/library/discover-mix/artist%3Am83"));
  assert.ok(here("discoverMix", "artist:m83", "/library/discover-mix/artist:m83"));
  assert.ok(!here("discoverMix", "artist:m83", "/library/discover-mix/%"));
  // A genre mix has no page of its own: Home shows it.
  assert.ok(here("discoverMix", "genre:rock", "/"));
  assert.ok(!here("discoverMix", "genre:rock", "/library/discover-mix/genre%3Arock"));
});
