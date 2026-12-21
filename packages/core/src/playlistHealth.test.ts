import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  downloadBytesEstimate,
  downloadVideoGone,
  markVideoGone,
  markedVideoGone,
  onlineOnlyPlaylists,
  otherVersionOf,
  playlistHealth,
  playlistHealthCount,
  playlistHealthEntry,
  playlistHealthRow,
  readPlaylistEntrySong,
  repeatsToRemove,
  repeatsToRemoveByPlaylist,
  searchAgainSong,
  unmarkVideoGone,
  type PlaylistHealthEntry,
  type YtAlbumSong,
  type YtDownloadJournalJob,
} from "./index.ts";
import { ptBR } from "./cataloguePtBr.ts";
import { en } from "./catalogueEn.ts";

const entry = (id: number, over: Partial<PlaylistHealthEntry> = {}): PlaylistHealthEntry => ({
  id,
  playlistId: 1,
  kind: "library",
  key: `track:${id}`,
  durationMs: 200_000,
  ...over,
});

const song = (over: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId: "v1",
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: "The Death of Peace of Mind",
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});

describe("playlistHealth", () => {
  const health = playlistHealth([
    entry(1),
    entry(2, { kind: "notFound", key: null }),
    entry(3, { kind: "localFile", key: null }),
    entry(4, { kind: "stream", key: "yt:a", videoGone: true }),
    entry(5, { kind: "stream", key: "yt:b", durationMs: 0 }),
    entry(6, { kind: "stream", key: "yt:c", durationMs: 60_000 }),
    entry(7, { kind: "unsearched", key: null, durationMs: null }),
    entry(8, { key: "track:1" }),
    entry(9, { key: "track:1" }),
    entry(10, { playlistId: 2, key: "track:1" }),
    entry(11, { playlistId: 2, kind: "stream", key: "yt:c" }),
    entry(12, { playlistId: 2, kind: "stream", key: "yt:c" }),
  ]);

  it("puts each entry in one row at most", () => {
    assert.deepEqual(health.ids, {
      notFound: [2],
      unavailable: [4],
      onlineOnly: [5, 6, 7, 11, 12],
    });
  });

  it("leaves a Spotify local file out: there's nothing to search", () =>
    assert.equal(health.ids.notFound.includes(3), false));

  it("finds songs held twice in the same playlist, by track or video, not across playlists", () => {
    assert.deepEqual(health.repeated, [
      { playlistId: 1, ids: [1, 8, 9] },
      { playlistId: 2, ids: [11, 12] },
    ]);
    assert.equal(playlistHealthCount(health, "repeated"), 2);
    assert.deepEqual(repeatsToRemove(health.repeated), [8, 9, 12]);
  });

  it("keeps the first of each repeat and takes the others out of their own playlist", () =>
    assert.deepEqual(repeatsToRemoveByPlaylist(health.repeated), [
      { playlistId: 1, ids: [8, 9] },
      { playlistId: 2, ids: [12] },
    ]));

  it("estimates the download at YouTube Music's rate, unknown lengths as 3½ minutes", () => {
    assert.equal(downloadBytesEstimate(60_000), 960_000);
    assert.equal(
      health.onlineOnlyBytes,
      960_000 + downloadBytesEstimate(210_000) + 2 * downloadBytesEstimate(200_000),
    );
  });

  it("counts entries and playlists", () => {
    assert.equal(health.entries, 12);
    assert.equal(health.playlists, 2);
  });

  it("lists Only Play Online by playlist, with each one's size", () =>
    assert.deepEqual(
      onlineOnlyPlaylists(
        [entry(5, { durationMs: 60_000 }), entry(11, { playlistId: 2 }), entry(6)],
        [5, 6, 11],
      ),
      [
        { playlistId: 1, ids: [5, 6], bytes: 960_000 + downloadBytesEstimate(200_000) },
        { playlistId: 2, ids: [11], bytes: downloadBytesEstimate(200_000) },
      ],
    ));
});

describe("playlistHealthRow", () => {
  const on = { online: true, ytMusicOn: true };
  it("offers each row's own action", () => {
    assert.equal(playlistHealthRow("notFound", 3, on).action, "searchAgain");
    assert.equal(playlistHealthRow("unavailable", 3, on).action, "find");
    assert.equal(playlistHealthRow("repeated", 3, on).action, "see");
    assert.equal(playlistHealthRow("onlineOnly", 3, on).action, "download");
  });
  it("greys the network's actions offline; Keep One still works", () => {
    assert.equal(playlistHealthRow("notFound", 3, { ...on, online: false }).disabled, true);
    assert.equal(playlistHealthRow("unavailable", 3, { ...on, online: false }).disabled, true);
    assert.equal(playlistHealthRow("onlineOnly", 3, { ...on, online: false }).disabled, true);
    assert.equal(playlistHealthRow("repeated", 3, { ...on, online: false }).disabled, false);
  });
  it("says so when YT Music is off, and still lets the list open", () => {
    for (const problem of ["notFound", "unavailable"] as const)
      assert.deepEqual(playlistHealthRow(problem, 3, { ...on, ytMusicOn: false }), {
        source: "ytMusicOff",
        action: "see",
        disabled: false,
        neutral: false,
      });
  });
  it("keeps Only Play Online neutral, a zero says None", () => {
    assert.equal(playlistHealthRow("onlineOnly", 3, on).neutral, true);
    assert.deepEqual(playlistHealthRow("notFound", 0, on), {
      source: "none",
      action: null,
      disabled: false,
      neutral: false,
    });
  });
  it("speaks pt-BR", () => {
    const p = ptBR.libraryHealth.playlists;
    assert.equal(p.line(278, 7), "278 músicas em 7 playlists");
    assert.equal(p.sources.none, "Nenhuma");
    assert.equal(p.sources.download("411 MB"), "Baixar · cerca de 411 MB");
    assert.equal(p.listLine.notFound(1), "1 música não encontrada online");
    assert.equal(p.repeatedLine(2, "Hip-Hop mix"), "2 vezes em Hip-Hop mix");
    assert.equal(p.searchAllAgain(5), "Buscar 5 de novo");
    assert.equal(p.findAll(2), "Buscar 2");
    assert.equal(p.repeatsRemoved(3), "3 repetições tiradas");
    assert.equal(p.downloadAll("411 MB"), "Baixar todas · cerca de 411 MB");
  });
  it("says a list at zero with no 0 in either language", () => {
    const p = ptBR.libraryHealth.playlists.listLine;
    assert.equal(p.repeated(0), "Nenhuma música mais de uma vez na mesma playlist");
    assert.equal(p.notFound(0), "Todas as músicas encontradas online");
    assert.equal(p.unavailable(0), "Nenhuma música cujo vídeo saiu do YouTube");
    assert.equal(p.onlineOnly(0, 0), "Nenhuma música só toca online");
    assert.equal(
      ptBR.libraryHealth.videos.listLine(0),
      "Nenhum videoclipe com a original encontrada",
    );
    const e = en.libraryHealth.playlists.listLine;
    assert.equal(e.repeated(0), "No song in a playlist more than once");
    assert.equal(e.notFound(0), "Every song found online");
    assert.equal(e.unavailable(0), "No song whose video left YouTube");
    assert.equal(e.onlineOnly(0, 0), "No song plays only online");
    assert.equal(en.libraryHealth.videos.listLine(0), "No music video with its original found");
    assert.equal(en.libraryHealth.swapped.count(0), "No songs");
    assert.equal(ptBR.libraryHealth.swapped.count(0), "Nenhuma música");
  });
  it("speaks English", () => {
    const p = en.libraryHealth.playlists;
    assert.equal(p.line(1, 1), "1 song in 1 playlist");
    assert.equal(p.repeatsRemoved(1), "1 repeat removed");
    assert.equal(p.problems.onlineOnly, "Only Play Online");
  });
});

describe("playlistHealthEntry", () => {
  const row = { id: 1, playlistId: 2, trackId: null, title: null, artist: null, durationMs: null };
  it("reads a Library entry by its track", () => {
    const item = playlistHealthEntry({ ...row, trackId: 7, ytSong: null, title: "A", artist: "B" });
    assert.equal(item?.kind, "library");
    assert.equal(item?.key, "track:7");
  });
  it("reads a stored music video", () => {
    const ytSong = JSON.stringify({ ...song(), videoType: "MUSIC_VIDEO_TYPE_OMV" });
    const item = playlistHealthEntry({ ...row, ytSong });
    assert.equal(item?.kind, "stream");
    assert.equal(item?.key, "yt:v1");
    assert.equal(item?.musicVideo, true);
    assert.equal(item?.artist, "Bad Omens");
    assert.equal(item?.videoGone, false);
  });
  it("reads an entry an import couldn't find", () => {
    const ytSong = JSON.stringify({
      unavailable: "notFound",
      title: "X",
      artists: ["Y"],
      album: null,
      durationMs: 1,
      artworkUrl: null,
    });
    assert.equal(playlistHealthEntry({ ...row, ytSong })?.kind, "notFound");
  });
  it("reads a YT Music song whose video is gone as Unavailable", () => {
    const ytSong = markVideoGone(JSON.stringify(song()), 5) ?? "";
    const item = playlistHealthEntry({ ...row, ytSong });
    assert.equal(item?.videoGone, true);
    assert.deepEqual(playlistHealth(item === null ? [] : [item]).ids.unavailable, [1]);
  });
});

describe("the gone mark", () => {
  const stored = JSON.stringify({ ...song(), videoType: "MUSIC_VIDEO_TYPE_ATV" });
  it("sits beside the song, which reads as it was", () => {
    const marked = markVideoGone(stored, 1_000) ?? "";
    assert.equal(markedVideoGone(marked), true);
    assert.equal(markedVideoGone(stored), false);
    assert.deepEqual(readPlaylistEntrySong(marked), readPlaylistEntrySong(stored));
  });
  it("is written once, only on a YT Music song", () => {
    assert.equal(markVideoGone(markVideoGone(stored, 1) ?? "", 2), null);
    const unsearched = JSON.stringify({
      unsearched: true,
      title: "X",
      artists: ["Y"],
      album: null,
      durationMs: 1,
      artworkUrl: null,
    });
    assert.equal(markVideoGone(unsearched, 1), null);
  });
  it("comes off when the video plays again", () => {
    const marked = markVideoGone(stored, 1) ?? "";
    assert.deepEqual(JSON.parse(unmarkVideoGone(marked) ?? ""), JSON.parse(stored));
    assert.equal(unmarkVideoGone(stored), null);
  });
});

describe("searchAgainSong", () => {
  const listed = {
    title: "X",
    artists: ["Y"],
    album: "Z",
    durationMs: 180_000,
    artworkUrl: "cover",
  };
  it("makes an entry not found unsearched again, as its source listed it", () =>
    assert.deepEqual(
      readPlaylistEntrySong(
        searchAgainSong(JSON.stringify({ unavailable: "notFound", ...listed })) ?? "",
      ),
      { source: "unsearched", song: listed },
    ));
  it("never searches a Spotify local file or a YT Music song", () => {
    assert.equal(searchAgainSong(JSON.stringify({ unavailable: "localFile", ...listed })), null);
    assert.equal(searchAgainSong(JSON.stringify(song())), null);
  });
});

describe("otherVersionOf", () => {
  const gone = song();
  it("takes the same recording under another video", () => {
    const other = song({ videoId: "v2", durationMs: 251_000 });
    assert.deepEqual(otherVersionOf(gone, { ok: true, songs: [gone, other] }), {
      kind: "found",
      song: other,
    });
  });
  it("never the video that's gone, nor another recording", () => {
    const live = song({ videoId: "v3", title: "Like A Villain (Live)" });
    assert.deepEqual(otherVersionOf(gone, { ok: true, songs: [gone, live] }), {
      kind: "notFound",
    });
  });
  it("a failed search finds nothing and clears nothing", () =>
    assert.deepEqual(otherVersionOf(gone, { ok: false, reason: "offline" }), { kind: "failed" }));
});

/** A download the journal failed, as YouTube's clear answer fails one, but for [over]. */
const job = (over: Partial<YtDownloadJournalJob> & { video?: string }) => ({
  id: "yt:v1",
  song: song(),
  phase: "failed" as const,
  source: "youtube" as const,
  reason: "ytUnavailable" as const,
  cause: "expo.modules.wavenative.yt.YtException: Video unavailable",
  ...over,
});

describe("downloadVideoGone", () => {
  it("says the video is gone on YouTube's clear answer", () => {
    assert.equal(downloadVideoGone(job({})), "v1");
    assert.equal(downloadVideoGone(job({ video: "v9" })), "v9");
  });
  it("not when YouTube kept refusing, the audio wasn't the song, or it failed otherwise", () => {
    assert.equal(
      downloadVideoGone(
        job({
          cause: "YouTube refused the song 4 times; last: expo.modules.wavenative.yt.YtException",
        }),
      ),
      null,
    );
    assert.equal(downloadVideoGone(job({ cause: "YouTube served 1:02 for a 4:10 song" })), null);
    assert.equal(downloadVideoGone(job({ reason: "failed" })), null);
    assert.equal(downloadVideoGone(job({ source: "soulseek" })), null);
    assert.equal(downloadVideoGone(job({ phase: "completed" })), null);
  });
});
