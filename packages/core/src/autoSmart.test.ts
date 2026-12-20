import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  autoChildren,
  autoItem,
  autoListPlay,
  autoPageItems,
  autoPlayList,
  autoPlaylistItem,
  autoPlaylistsTabItems,
  autoQueueStart,
  autoSmartPlaylist,
  autoSmartPlaylistItem,
  autoSmartPlaylistOf,
  autoSmartSongs,
  autoTrackItems,
  catalogueOf,
  decodeAutoMediaId,
  encodeAutoMediaId,
  madeForYouPlaylists,
  type AutoNode,
  type MadeForYouSong,
  type MadeForYouStream,
  type AutoSmartPlaylist,
  type AutoTrack,
  type AutoTrackList,
} from "./index.ts";

const justArrived = { kind: "smart", id: "just-arrived" } as const satisfies AutoTrackList;
const song = (id: string): AutoTrack => ({ id, title: `Song ${id}`, artist: "Artist" });

/** Every smart playlist that exists today, in Home's order, as the app reads them. */
const today: readonly AutoSmartPlaylist[] = [
  { id: "forgotten-favorites", songCount: 3 },
  { id: "just-arrived", songCount: 25, thumbPaths: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"] },
  { id: "never-played", songCount: 0 },
];
const roadTrip = { id: 7, name: "Road trip", trackCount: 12 };

describe("Auto smart playlists: media IDs", () => {
  test("a smart playlist is a track list under smart/<id>", () => {
    assert.equal(encodeAutoMediaId({ type: "list", list: justArrived }), "smart/just-arrived");
    const nodes: AutoNode[] = [
      { type: "list", list: justArrived },
      { type: "shuffle", list: justArrived },
      { type: "track", list: justArrived, index: 2, trackId: "456" },
    ];
    for (const node of nodes) assert.deepEqual(decodeAutoMediaId(encodeAutoMediaId(node)), node);
  });

  test("only the fixed ids are smart playlists", () => {
    assert.equal(decodeAutoMediaId("smart/my-own"), null);
    assert.equal(decodeAutoMediaId("smart/most-played"), null);
    assert.equal(decodeAutoMediaId("smart/"), null);
    assert.deepEqual(decodeAutoMediaId("smart/never-played"), {
      type: "list",
      list: { kind: "smart", id: "never-played" },
    });
  });
});

describe("Auto smart playlists: Playlists tab", () => {
  test("shown ones come first, in Home's order, then the owner's playlists", () => {
    const items = autoPlaylistsTabItems({
      smart: today,
      shown: ["never-played", "just-arrived"],
      playlists: [roadTrip],
      ytMusic: false,
    });
    assert.deepEqual(
      items.map((item) => [item.mediaId, item.title, item.subtitle]),
      [
        ["smart/just-arrived", "Just arrived", "✦ 25 songs"],
        ["smart/never-played", "Never played", "✦ 0 songs"],
        ["playlist/7", "Road trip", "12 songs"],
      ],
    );
  });

  test("a smart playlist opens its songs and shows its mosaic", () => {
    assert.deepEqual(autoSmartPlaylistItem(today[1]!), {
      mediaId: "smart/just-arrived",
      title: "Just arrived",
      subtitle: "✦ 25 songs",
      browsable: true,
      playable: false,
      artwork: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"],
    });
    const ptBr = catalogueOf("pt-BR");
    assert.equal(autoSmartPlaylistItem(today[0]!, ptBr).title, "Favoritas esquecidas");
    assert.equal(autoSmartPlaylistItem(today[0]!, ptBr).subtitle, "✦ 3 músicas");
  });

  test("none shown, or none shown that exists today, lists only the owner's playlists", () => {
    const own = [autoPlaylistItem(roadTrip)];
    assert.deepEqual(
      autoPlaylistsTabItems({ smart: today, shown: [], playlists: [roadTrip], ytMusic: true }),
      own,
    );
    assert.deepEqual(
      autoPlaylistsTabItems({
        smart: today.filter((playlist) => playlist.id !== "just-arrived"),
        shown: ["just-arrived", "throwback-9y"],
        playlists: [roadTrip],
        ytMusic: true,
      }),
      own,
    );
  });

  test("a shown smart playlist keeps the tab from looking empty", () => {
    const tab = { type: "tab", tab: "playlists" } as const;
    const items = autoPlaylistsTabItems({
      smart: today,
      shown: ["forgotten-favorites"],
      playlists: [],
      ytMusic: false,
    });
    assert.deepEqual(autoPageItems(tab, 0, items), items);
  });
});

describe("Auto smart playlists: songs", () => {
  test("opens with Shuffle, then its songs computed when the car asks", () => {
    const children = autoChildren({ type: "list", list: justArrived }, 0, 10);
    assert.deepEqual(
      children?.items.map((item) => [item.title, decodeAutoMediaId(item.mediaId)]),
      [["Shuffle", { type: "shuffle", list: justArrived }]],
    );
    assert.deepEqual(children?.fetch, {
      source: { type: "tracks", list: justArrived },
      offset: 0,
      limit: 9,
    });
    assert.deepEqual(
      autoTrackItems(justArrived, [song("30"), song("10")], 0).map((item) => item.mediaId),
      ["smart/just-arrived/track/0/30", "smart/just-arrived/track/1/10"],
    );
  });

  test("Shuffle plays it shuffled and a song plays it from there, recording the smart context", () => {
    const context = { kind: "smart", id: "just-arrived" };
    const tracks = [song("30"), song("10"), song("20")];
    assert.deepEqual(autoQueueStart({ type: "shuffle", list: justArrived }, tracks), {
      context,
      trackIds: ["30", "10", "20"],
      startIndex: undefined,
      shuffle: true,
    });
    assert.deepEqual(
      autoQueueStart({ type: "track", list: justArrived, index: 1, trackId: "10" }, tracks),
      { context, trackIds: ["30", "10", "20"], startIndex: 1, shuffle: undefined },
    );
    assert.deepEqual(autoPlayList({ type: "shuffle", list: justArrived }), justArrived);
  });

  test("its item and Shuffle are known; the list's own item needs today's playlists", () => {
    assert.equal(autoItem({ type: "shuffle", list: justArrived })?.title, "Shuffle");
    assert.equal(autoItem({ type: "list", list: justArrived }), null);
  });

  test("with no songs today it says why, as its page does", () => {
    const open = { type: "list", list: justArrived } as const;
    const shuffle = autoChildren(open, 0, 10)?.items ?? [];
    const [empty] = autoPageItems(open, 0, shuffle);
    assert.deepEqual(empty, {
      mediaId: "smart/just-arrived/empty",
      title: "Nothing new in your Library in the last 30 days.",
      subtitle: null,
      browsable: false,
      playable: false,
    });
    assert.deepEqual(decodeAutoMediaId("smart/just-arrived/empty"), {
      type: "empty",
      parent: open,
    });
    assert.deepEqual(autoListPlay({ type: "shuffle", list: justArrived }, [], true), {
      kind: "notFound",
    });
  });

  test("before its first lookup or chart it says it's looking, as its page does", () => {
    for (const [id, line] of [
      ["releases-for-you", "Looking for new releases…"],
      ["global-top", "Getting the chart…"],
    ] as const) {
      const open = { type: "list", list: { kind: "smart", id } } as const;
      const shuffle = autoChildren(open, 0, 10)?.items ?? [];
      assert.equal(autoPageItems(open, 0, shuffle, catalogueOf("en"), true)[0]?.title, line);
    }
  });
});

describe("Auto smart playlists: the count is what the car plays", () => {
  interface Row {
    readonly id: number;
    readonly path: string | null;
  }
  const playlist = {
    id: "just-arrived" as const,
    songs: [
      { source: "library" as const, track: { id: 1, path: "one.mp3" }, plays: 3 },
      { source: "library" as const, track: { id: 2, path: null } },
      { source: "stream" as const, song: { videoId: "v1" }, position: 4 },
    ],
  };
  const hasFile = (row: Row): row is Row & { readonly path: string } => row.path !== null;

  test("a Library song with no file on the phone is neither played nor counted", () => {
    assert.deepEqual(autoSmartSongs(playlist.songs, hasFile), [
      { source: "library", track: { id: 1, path: "one.mp3" } },
      { source: "stream", song: { videoId: "v1" } },
    ]);
    const item = autoSmartPlaylistOf(playlist, hasFile, ["a.jpg"]);
    assert.deepEqual(item, { id: "just-arrived", songCount: 2, thumbPaths: ["a.jpg"] });
    assert.equal(autoSmartPlaylistItem(item).subtitle, "✦ 2 songs");
  });
});

describe("Auto smart playlists: one that isn't here today", () => {
  test("is found among today's playlists only while it exists", () => {
    assert.equal(autoSmartPlaylist(today, justArrived), today[1]);
    const gone = today.filter((playlist) => playlist.id !== "just-arrived");
    assert.equal(autoSmartPlaylist(gone, justArrived), null);
    // Not a smart list at all.
    assert.equal(autoSmartPlaylist(today, { kind: "playlist", id: "just-arrived" }), null);
  });
});

describe("Auto smart playlists: Throwbacks", () => {
  const step = { kind: "smart", id: "throwback-1y" } as const satisfies AutoTrackList;

  test("each step is a smart playlist of its own; a step that isn't one is not", () => {
    assert.deepEqual(decodeAutoMediaId("smart/throwback-1y"), { type: "list", list: step });
    assert.deepEqual(decodeAutoMediaId("smart/throwback-6m"), {
      type: "list",
      list: { kind: "smart", id: "throwback-6m" },
    });
    assert.equal(decodeAutoMediaId("smart/throwback-2m"), null);
  });

  test("a shown step lists under its full name, below 5 songs too", () => {
    const items = autoPlaylistsTabItems({
      smart: [{ id: "throwback-1y", songCount: 4 }, ...today],
      shown: ["just-arrived", "throwback-1y"],
      playlists: [],
      ytMusic: false,
    });
    assert.deepEqual(
      items.map((item) => [item.mediaId, item.title, item.subtitle]),
      [
        ["smart/throwback-1y", "Throwbacks · 1\u00a0year\u00a0ago", "✦ 4 songs"],
        ["smart/just-arrived", "Just arrived", "✦ 25 songs"],
      ],
    );
    assert.equal(
      autoSmartPlaylistItem({ id: "throwback-3m", songCount: 0 }, catalogueOf("pt-BR")).title,
      "Lembranças · há\u00a03\u00a0meses",
    );
  });

  test("an empty step names the days of its week", () => {
    const open = { type: "list", list: step } as const;
    const [empty] = autoPageItems(open, 0, autoChildren(open, 0, 10)?.items ?? []);
    assert.equal(empty?.mediaId, "smart/throwback-1y/empty");
    assert.match(
      empty?.title ?? "",
      /^You didn't play anything between \w{3} \d+ and \w{3} \d+\.$/,
    );
  });
});

const globalTop = { kind: "smart", id: "global-top" } as const satisfies AutoTrackList;
const chartSong = (videoId: string) => ({ videoId });

/** Today's playlists as the app works them out for the car, with YT Music [ytMusic]. */
const carToday = (ytMusic: boolean): AutoSmartPlaylist[] =>
  madeForYouPlaylists<MadeForYouSong, MadeForYouStream>({
    now: new Date(2026, 11, 19, 12).getTime(),
    arrived: [],
    listening: [],
    rows: new Map(),
    disliked: () => false,
    dislikedStream: () => false,
    ytMusic,
    releases: null,
    chart: [
      { position: 1, song: chartSong("v1") },
      { position: 2, song: chartSong("v2") },
    ],
    chartCopies: { byVideo: new Map(), byRecording: new Map() },
  }).map((playlist) => ({ id: playlist.id, songCount: playlist.songs.length }));

/** The car's Playlists tab, Western top shown, as mediaId and subtitle, with YT Music [ytMusic]. */
const globalTopShownTab = (ytMusic: boolean) =>
  autoPlaylistsTabItems({
    smart: carToday(ytMusic),
    shown: ["global-top"],
    playlists: [roadTrip],
    ytMusic,
  }).map((item) => [item.mediaId, item.subtitle]);

describe("Auto smart playlists: Western top", () => {
  test("is a smart playlist the car decodes, names and explains when empty", () => {
    assert.deepEqual(decodeAutoMediaId("smart/global-top"), {
      type: "list",
      list: globalTop,
    });
    assert.equal(autoSmartPlaylistItem({ id: "global-top", songCount: 2 }).title, "Western top");
    const shuffle = autoChildren({ type: "list", list: globalTop }, 0, 10)?.items ?? [];
    assert.equal(
      autoPageItems({ type: "list", list: globalTop }, 0, shuffle)[0]?.title,
      "Nothing on the chart this week.",
    );
  });

  test("shown, it leaves the car's Playlists while YT Music is off and is back when on", () => {
    assert.deepEqual(globalTopShownTab(false), [["playlist/7", "12 songs"]]);
    assert.deepEqual(globalTopShownTab(true), [
      ["smart/global-top", "✦ 2 songs"],
      ["playlist/7", "12 songs"],
    ]);
  });

  test("not shown, it stays out with YT Music on", () => {
    assert.deepEqual(
      autoPlaylistsTabItems({
        smart: carToday(true),
        shown: [],
        playlists: [roadTrip],
        ytMusic: true,
      }).map((item) => item.mediaId),
      ["playlist/7"],
    );
  });
});
