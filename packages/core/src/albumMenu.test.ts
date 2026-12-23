import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { albumMenu, type AlbumMenuSource } from "./index.ts";

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

const artist = { kind: "open", artistId: 3 } as const;

const library = (
  missingSongs: Extract<AlbumMenuSource, { kind: "library" }>["missingSongs"] = [],
  fixSongs = false,
): AlbumMenuSource => ({ kind: "library", missingSongs, fixSongs });

const stream = (
  download: Extract<AlbumMenuSource, { kind: "stream" }>["download"] = [],
): AlbumMenuSource => ({ kind: "stream", download });

const queued = { kind: "queued" } as const;
const failed = { kind: "failed", reason: "notFound" } as const;

describe("albumMenu", () => {
  test("a Library album lists the queue cards, Magic Queue, Add to Playlist, Go to Artist, Fix Songs and Select", () => {
    assert.deepEqual(
      names(
        albumMenu({ source: library([], true), artists: artist, ytMusic: true, selectable: true }),
      ),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "goToArtist", "fixSongs", "select"],
    );
  });

  test("a streamed album lists the same entries in the same order, but Fix Songs, which needs files", () => {
    const facts = { artists: artist, ytMusic: true, selectable: true } as const;
    const streamed = names(albumMenu({ ...facts, source: stream() }));
    assert.deepEqual(streamed, [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "goToArtist",
      "select",
    ]);
    assert.deepEqual(
      names(albumMenu({ ...facts, source: library() })),
      streamed,
      "a Library album with nothing to fix or download",
    );
  });

  test("a streamed album offers its download after Add to Playlist", () => {
    assert.deepEqual(
      names(albumMenu({ source: stream(["downloadAlbum"]), artists: artist, ytMusic: true })),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "downloadAlbum", "goToArtist"],
    );
    assert.deepEqual(
      names(albumMenu({ source: stream(["retryFailed", "cancelAlbumDownload"]), ytMusic: false })),
      ["playNext", "addToQueue", "addToPlaylist", "retryFailed", "cancelAlbumDownload"],
    );
  });

  test("a Library album with missing songs offers Download Missing Songs in the same place", () => {
    assert.deepEqual(
      names(albumMenu({ source: library([null, null]), artists: artist, ytMusic: true })),
      [
        "playNext",
        "addToQueue",
        "magicQueue",
        "addToPlaylist",
        "downloadMissingSongs",
        "goToArtist",
      ],
    );
  });

  test("while its missing songs download it offers Cancel Download, and Retry Failed once they end", () => {
    assert.deepEqual(names(albumMenu({ source: library([queued]), ytMusic: false })).slice(3), [
      "cancelDownload",
    ]);
    assert.deepEqual(names(albumMenu({ source: library([failed]), ytMusic: false })).slice(3), [
      "retryFailed",
    ]);
  });

  test("while its songs are on their way either album offers Pause Downloads, or Resume Downloads when paused", () => {
    for (const source of [library([queued]), stream(["cancelAlbumDownload"])]) {
      assert.deepEqual(
        names(albumMenu({ source, downloads: "running", ytMusic: false })).slice(3),
        [source.kind === "library" ? "cancelDownload" : "cancelAlbumDownload", "pauseDownloads"],
      );
      assert.deepEqual(
        names(albumMenu({ source, downloads: "paused", ytMusic: false })).at(-1),
        "resumeDownloads",
      );
    }
  });

  test("an album all downloaded offers Remove Downloads where its download was, whatever its source", () => {
    for (const source of [library(), stream()])
      assert.deepEqual(
        names(albumMenu({ source, allDownloaded: true, artists: artist, ytMusic: false })),
        ["playNext", "addToQueue", "addToPlaylist", "removeDownloads", "goToArtist"],
      );
    // Partly downloaded, or with songs on their way, it offers its download as before.
    for (const facts of [
      { source: library([null]) },
      { source: stream(["downloadAlbum"]) },
      { source: library(), downloads: "running" },
    ] as const)
      assert.ok(
        !names(albumMenu({ ...facts, allDownloaded: true, ytMusic: false })).includes(
          "removeDownloads",
        ),
      );
  });

  test("Go to Artist carries where the album's artists lead, whatever that is", () => {
    const streamedLink = { kind: "open", target: { kind: "yt", name: "Lua Dultra" } } as const;
    const goTo = albumMenu({ source: stream(), artists: streamedLink, ytMusic: true }).find(
      (entry) => entry.action === "goToArtist",
    );
    assert.deepEqual(goTo, { action: "goToArtist", artists: streamedLink });
  });

  test("with YT Music off, no artist to go to and no list to select from, it keeps the rest", () => {
    assert.deepEqual(names(albumMenu({ source: stream(), ytMusic: false })), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
    ]);
  });
});
