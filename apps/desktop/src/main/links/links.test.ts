import assert from "node:assert/strict";
import { test } from "node:test";
import { openTestDatabase, addTrack, closeTestDatabase, traceQueries } from "@wave/client/testing";
import { tracks } from "@wave/client/db/schema";
import { eq, sql } from "drizzle-orm";
import { createDesktopLinks } from "./links.ts";
import { createPlaylist } from "@wave/client/db/playlists";
import { catalogueOf, type DesktopShareItem } from "@wave/core";

test("plain pasted text leaves playback and the clipboard alone", async () => {
  const db = await openTestDatabase();
  try {
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () => {
        throw new Error("No network for plain text");
      },
      start: async () => {
        throw new Error("Must not replace the queue");
      },
      writeClipboard: async () => {
        throw new Error("Must not write clipboard");
      },
      changed: () => {},
    });
    assert.deepEqual(await links.open("Pink Moon", "en"), { kind: "ignored" });
  } finally {
    closeTestDatabase(db);
  }
});

test("Copy Link shares a playlist as the phone's unlisted YT Music copy", async () => {
  const db = await openTestDatabase();
  try {
    db.run(sql`CREATE TABLE desktop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const made = createPlaylist(
      db,
      "Night Music",
      [
        {
          source: "stream",
          song: {
            videoId: "abcdefghijk",
            title: "Pink Moon",
            artists: ["Nick Drake"],
            album: null,
            durationMs: 124000,
            artworkUrl: null,
            explicit: false,
          },
        },
      ],
      Date.now(),
    );
    const clipboard: string[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async (method, params) => {
        assert.equal(method, "createPlaylist");
        assert.deepEqual(params, {
          title: "Night Music",
          videoIds: ["abcdefghijk"],
          privacy: "UNLISTED",
        });
        return "PLsharedplaylist" as never;
      },
      start: async () => {},
      writeClipboard: async (value) => {
        clipboard.push(value);
      },
      changed: () => {},
    });
    assert.equal((await links.copyPlaylist(made.playlistId, "en")).kind, "copied");
    assert.deepEqual(clipboard, ["https://music.youtube.com/playlist?list=PLsharedplaylist"]);
  } finally {
    closeTestDatabase(db);
  }
});

test("a playlist link previews its songs and Import makes a playlist using the phone's rules", async () => {
  const db = await openTestDatabase();
  try {
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () =>
        ({
          title: "Night Music",
          songs: [{ videoId: "abcdefghijk", title: "Pink Moon", artists: ["Nick Drake"] }],
          continuation: null,
        }) as never,
      start: async () => {},
      writeClipboard: async () => {},
      changed: () => {},
    });
    const opened = await links.open("https://music.youtube.com/playlist?list=PLabcdefghijk", "en");
    assert.equal(opened.kind, "playlist");
    if (opened.kind !== "playlist") return;
    assert.equal(opened.view.name, "Night Music");
    assert.equal(opened.view.canImport, true);
    const saved = await links.importPlaylist(opened.token, false);
    assert.equal(saved.name, "Night Music");
    assert.equal(saved.playlistId > 0, true);
    await assert.rejects(() => links.importPlaylist(opened.token, false));
  } finally {
    closeTestDatabase(db);
  }
});

test("Copy Link writes the phone's song.link URL for a known video", async () => {
  const db = await openTestDatabase();
  try {
    const clipboard: string[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () => {
        throw new Error("Known videos need no search");
      },
      start: async () => {},
      writeClipboard: async (value) => {
        clipboard.push(value);
      },
      changed: () => {},
    });
    assert.equal((await links.copySong("abcdefghijk", "en")).kind, "copied");
    assert.deepEqual(clipboard, ["https://song.link/y/abcdefghijk"]);
  } finally {
    closeTestDatabase(db);
  }
});

test("a pasted YT Music song starts the Library's matching recording and opens Now Playing", async () => {
  const db = await openTestDatabase();
  try {
    const id = addTrack(db, { title: "Pink Moon", artist: "Nick Drake", durationMs: 124000 });
    const started: unknown[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () =>
        ({
          songs: [
            {
              videoId: "abcdefghijk",
              title: "Pink Moon",
              artists: ["Nick Drake"],
              durationMs: 124000,
            },
          ],
        }) as never,
      start: async (song) => {
        started.push(song);
      },
      writeClipboard: async () => {},
      changed: () => {},
    });
    assert.deepEqual(
      await links.open("Listen! https://music.youtube.com/watch?v=abcdefghijk&si=ignored", "en"),
      { kind: "playing" },
    );
    assert.equal((started[0] as { id: number }).id, id);
  } finally {
    closeTestDatabase(db);
  }
});

test("a playlist link that can't be read shows why, and a link with YT Music off says to turn it on", async () => {
  const db = await openTestDatabase();
  try {
    const base = {
      db,
      online: () => true,
      start: async () => {
        throw new Error("Must not replace the queue");
      },
      writeClipboard: async () => {},
      changed: () => {},
    };
    const links = createDesktopLinks({
      ...base,
      enabled: () => true,
      call: async () => {
        throw Object.assign(new Error("offline"), { code: "ERR_YT_OFFLINE" });
      },
      fetch: async () => {
        throw new Error("unreachable");
      },
    });
    for (const [link, line] of [
      ["https://music.youtube.com/playlist?list=PLabcdefghijk", catalogueOf("en").imports.offline],
      [
        "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
        catalogueOf("en").imports.spotifyUnreachable,
      ],
    ] as const) {
      const opened = await links.open(link, "en");
      assert.equal(opened.kind, "playlist");
      if (opened.kind !== "playlist") return;
      assert.equal(opened.view.line, line);
      assert.equal(opened.view.canImport, false);
      await assert.rejects(() => links.importPlaylist(opened.token, false));
    }
    const off = createDesktopLinks({
      ...base,
      enabled: () => false,
      call: async () => {
        throw new Error("Must ask YouTube nothing while YT Music is off");
      },
    });
    assert.equal(
      (await off.open("https://music.youtube.com/watch?v=abcdefghijk", "en")).kind,
      "notice",
    );
    assert.deepEqual(await off.open("Pink Moon", "en"), { kind: "ignored" });
  } finally {
    closeTestDatabase(db);
  }
});

test("a pasted link looks its video up in the Library once, however many songs there are", async () => {
  const db = await openTestDatabase();
  try {
    for (const title of ["Hazey Jane", "Northern Sky", "Place to Be", "Road"])
      addTrack(db, { title, artist: "Nick Drake" });
    const id = addTrack(db, { title: "Pink Moon", artist: "Nick Drake" });
    db.update(tracks).set({ videoId: "abcdefghijk" }).where(eq(tracks.id, id)).run();
    const started: unknown[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () => {
        throw new Error("A stored video needs no lookup");
      },
      start: async (song) => {
        started.push(song);
      },
      writeClipboard: async () => {},
      changed: () => {},
    });
    const { result, queries } = traceQueries(db, () =>
      links.open("https://music.youtube.com/watch?v=abcdefghijk", "en"),
    );
    assert.deepEqual(await result, { kind: "playing" });
    assert.equal((started[0] as { id: number }).id, id);
    assert.equal(queries.filter((query) => query.sql.includes('"video_id" =')).length, 1);
  } finally {
    closeTestDatabase(db);
  }
});

test("Copy Link reads its one song, not the whole Library", async () => {
  const db = await openTestDatabase();
  try {
    db.run(sql`CREATE TABLE desktop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    for (const title of ["Hazey Jane", "Northern Sky", "Place to Be", "Road"])
      addTrack(db, { title, artist: "Nick Drake" });
    const id = addTrack(db, { title: "Pink Moon", artist: "Nick Drake" });
    db.update(tracks).set({ videoId: "abcdefghijk" }).where(eq(tracks.id, id)).run();
    const clipboard: string[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async () => {
        throw new Error("A known video needs no search");
      },
      start: async () => {},
      writeClipboard: async (value) => {
        clipboard.push(value);
      },
      changed: () => {},
    });
    const { result, queries } = traceQueries(db, () =>
      links.copySong({ scope: { kind: "songs" }, ids: [id] }, "en"),
    );
    assert.equal((await result).kind, "copied");
    assert.deepEqual(clipboard, ["https://song.link/y/abcdefghijk"]);
    // The song's row is the read with its title's sort key; the target's ids are another.
    const rows = queries.filter((query) => query.sql.includes('"title_sort"'));
    assert.deepEqual(
      rows.map((query) => query.rows),
      [1],
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("a pasted song whose radio names no album gets its album from a search for it", async () => {
  const db = await openTestDatabase();
  try {
    const song = {
      videoId: "abcdefghijk",
      title: "Pink Moon",
      artists: ["Nick Drake"],
      durationMs: 124000,
    };
    const calls: string[] = [];
    const remembered: { album?: string | null }[] = [];
    let changes = 0;
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async (method) => {
        calls.push(method);
        return {
          songs:
            method === "songRadio"
              ? [song]
              : [
                  { ...song, videoId: "zzzzzzzzzzz", title: "Road", album: "Other" },
                  { ...song, album: "Pink Moon", albumId: "MPREb_pinkmoon" },
                ],
        } as never;
      },
      start: async () => {},
      remember: (found) => remembered.push(found),
      writeClipboard: async () => {},
      changed: () => changes++,
    });
    assert.deepEqual(await links.open("https://music.youtube.com/watch?v=abcdefghijk", "en"), {
      kind: "playing",
    });
    for (let waited = 0; remembered.length === 0 && waited < 50; waited++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(calls, ["songRadio", "search"]);
    assert.equal(remembered[0]?.album, "Pink Moon");
    assert.equal(changes, 1);
  } finally {
    closeTestDatabase(db);
  }
});

/** Spotify's Web API search as the share submenu asks it: [catalogue] holds the titles it has. */
const spotifyAccount = (catalogue: readonly string[], status = "signedIn" as string) => {
  const account = {
    asked: 0,
    session: () => ({ status }) as never,
    request: async (path: string) => {
      account.asked++;
      const query = new URL(path, "https://api.spotify.com").searchParams.get("q") ?? "";
      return {
        status: "response",
        response: Response.json({
          tracks: {
            items: catalogue
              .filter((title) => query.startsWith(title))
              .map((title) => ({
                id: `${title.replace(/\W/g, "")}1`,
                uri: `spotify:track:${title.replace(/\W/g, "")}1`,
                name: title,
                artists: [{ name: "Nick Drake" }],
                album: { name: "Pink Moon" },
                duration_ms: 124_000,
              })),
          },
        }),
      } as never;
    },
  };
  return account;
};

const shareLinks = (
  db: Parameters<typeof createDesktopLinks>[0]["db"],
  fields: Partial<Parameters<typeof createDesktopLinks>[0]> = {},
) =>
  createDesktopLinks({
    db,
    enabled: () => true,
    online: () => true,
    call: async () => ({ songs: [] }) as never,
    start: async () => {},
    writeClipboard: async () => {},
    changed: () => {},
    ...fields,
  });

/** Each Share item: a link's address, else why it has none, else the image item's kind. */
const linkItems = (view: { readonly items: readonly DesktopShareItem[] }) =>
  view.items.map((item) => (item.kind === "link" ? (item.url ?? item.note) : item.kind));

test("Share gives a Library song's Copy Link, Spotify and YT Music addresses, and its card", async () => {
  const db = await openTestDatabase();
  try {
    db.run(sql`CREATE TABLE desktop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const id = addTrack(db, {
      title: "Pink Moon",
      artist: "Nick Drake",
      album: "Pink Moon",
      durationMs: 124_000,
    });
    db.update(tracks).set({ videoId: "abcdefghijk" }).where(eq(tracks.id, id)).run();
    const view = await shareLinks(db).songShare(
      { scope: { kind: "songs" }, ids: [id] },
      "en",
      spotifyAccount(["Pink Moon"]),
    );
    assert.equal(view.title, "Pink Moon");
    assert.equal(view.artist, "Nick Drake");
    assert.deepEqual(view.cover, { kind: "song", id });
    assert.deepEqual(linkItems(view), [
      "https://song.link/y/abcdefghijk",
      "https://open.spotify.com/track/PinkMoon1",
      "https://music.youtube.com/watch?v=abcdefghijk",
      "saveImage",
      "copyImage",
    ]);
  } finally {
    closeTestDatabase(db);
  }
});

test("Share gives a streamed song's links by its video id, and says No Match and Signed Out", async () => {
  const db = await openTestDatabase();
  try {
    const song = {
      videoId: "abcdefghijk",
      title: "Road",
      artists: ["Nick Drake"],
      album: "Pink Moon",
      albumId: null,
      durationMs: 124_000,
      artworkUrl: "https://lh3.googleusercontent.com/road=w120-h120",
      explicit: false,
    };
    const links = shareLinks(db, {
      song: (videoId) => (videoId === song.videoId ? song : undefined),
    });
    const missing = await links.songShare("abcdefghijk", "en", spotifyAccount([]));
    assert.equal(missing.title, "Road");
    assert.equal(missing.artist, "Nick Drake");
    assert.deepEqual(missing.cover, { kind: "url", url: song.artworkUrl });
    assert.deepEqual(linkItems(missing), [
      "https://song.link/y/abcdefghijk",
      "No Match",
      "https://music.youtube.com/watch?v=abcdefghijk",
      "saveImage",
      "copyImage",
    ]);
    const signedOut = spotifyAccount(["Road"], "signedOut");
    assert.equal(linkItems(await links.songShare("abcdefghijk", "en", signedOut))[1], "Signed Out");
    assert.equal(signedOut.asked, 0);
    const expired = spotifyAccount(["Road"], "expired");
    assert.equal(linkItems(await links.songShare("abcdefghijk", "en", expired))[1], "Signed Out");
    await assert.rejects(() => links.songShare("zzzzzzzzzzz", "en", spotifyAccount([])));
  } finally {
    closeTestDatabase(db);
  }
});

test("Share's links read No Match for a song YT Music doesn't have, Offline without a connection, and none with YT Music off", async () => {
  const db = await openTestDatabase();
  try {
    db.run(sql`CREATE TABLE desktop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const id = addTrack(db, {
      title: "Pink Moon",
      artist: "Nick Drake",
      album: "Pink Moon",
      durationMs: 124_000,
    });
    const target = { scope: { kind: "songs" }, ids: [id] } as const;
    const unmatched = await shareLinks(db).songShare(target, "en", spotifyAccount([]));
    assert.deepEqual(linkItems(unmatched), [
      "No Match",
      "No Match",
      "No Match",
      "saveImage",
      "copyImage",
    ]);
    const account = spotifyAccount(["Pink Moon"]);
    const offline = await shareLinks(db, {
      online: () => false,
      call: async () => {
        throw new Error("Offline asks nothing");
      },
    }).songShare(target, "pt-BR", account);
    assert.deepEqual(linkItems(offline), [
      "Offline",
      "Offline",
      "Offline",
      "saveImage",
      "copyImage",
    ]);
    assert.equal(account.asked, 0);
    const off = await shareLinks(db, { enabled: () => false }).songShare(target, "en", account);
    assert.deepEqual(linkItems(off), ["saveImage", "copyImage"]);
    assert.equal(account.asked, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("Share's link items copy only a song's own share addresses", async () => {
  const db = await openTestDatabase();
  try {
    const clipboard: string[] = [];
    const links = shareLinks(db, {
      writeClipboard: async (value) => {
        clipboard.push(value);
      },
    });
    for (const url of [
      "https://song.link/y/abcdefghijk",
      "https://music.youtube.com/watch?v=abcdefghijk",
      "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
    ])
      assert.deepEqual(await links.copyShareLink(url, "en"), {
        kind: "copied",
        message: "Link copied",
      });
    assert.equal(clipboard.length, 3);
    for (const url of [
      "https://example.com/",
      "https://song.link/y/abc",
      "https://open.spotify.com/track/x?y=1",
      "javascript:alert(1)",
    ])
      await assert.rejects(links.copyShareLink(url, "en"), /Refused/);
    assert.equal(clipboard.length, 3);
  } finally {
    closeTestDatabase(db);
  }
});

test("Copy Link says a link was copied only once the clipboard has it", async () => {
  const db = await openTestDatabase();
  try {
    const url = "https://song.link/y/abcdefghijk";
    const written = Promise.withResolvers<void>();
    let answered = false;
    const copying = shareLinks(db, { writeClipboard: () => written.promise })
      .copyShareLink(url, "en")
      .then((result) => {
        answered = true;
        return result;
      });
    await new Promise((done) => setImmediate(done));
    assert.equal(answered, false);
    written.resolve();
    assert.equal((await copying).kind, "copied");

    const locked = shareLinks(db, {
      writeClipboard: async () => {
        throw new Error("The clipboard is locked");
      },
    });
    await assert.rejects(locked.copyShareLink(url, "en"), /clipboard is locked/);
    await assert.rejects(locked.copySong("abcdefghijk", "en"), /clipboard is locked/);
  } finally {
    closeTestDatabase(db);
  }
});

test("a pasted smart link opens what its page points to: a Spotify album, on its YT Music page", async () => {
  const db = await openTestDatabase();
  try {
    const { readFileSync } = await import("node:fs");
    const embed = readFileSync(
      new URL("../../../../../docs/spotify-samples/embed-album.html", import.meta.url),
      "utf8",
    );
    const fetched: string[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async (method, params) => {
        assert.equal(method, "searchAlbums");
        assert.deepEqual(params, { query: "excapecore. excape." });
        return [{ browseId: "MPREb_yw1SaHCwkmb", title: "excapecore.", artists: ["excape."] }];
      },
      start: async () => {
        throw new Error("An album link plays nothing");
      },
      writeClipboard: async () => {},
      changed: () => {},
      fetch: async (input) => {
        const url = String(input);
        fetched.push(url);
        if (url === "https://fanlink.tv/dreams-album")
          return new Response(
            '{"url":"https:\\/\\/open.spotify.com\\/intl-de\\/album\\/7rZmgT2kEqkCMR6VHcloJM?si=x"}',
          );
        if (url === "https://open.spotify.com/embed/album/7rZmgT2kEqkCMR6VHcloJM")
          return new Response(embed);
        throw new Error(`Unexpected fetch ${url}`);
      },
    });
    assert.deepEqual(await links.open("save & stream https://fanlink.tv/dreams-album", "en"), {
      kind: "album",
      browseId: "MPREb_yw1SaHCwkmb",
    });
    assert.deepEqual(fetched, [
      "https://fanlink.tv/dreams-album",
      "https://open.spotify.com/embed/album/7rZmgT2kEqkCMR6VHcloJM",
    ]);
  } finally {
    closeTestDatabase(db);
  }
});

test("a pasted smart link passes over the YT Music albums and artists the desktop doesn't open yet", async () => {
  const db = await openTestDatabase();
  try {
    const fetched: string[] = [];
    const links = createDesktopLinks({
      db,
      enabled: () => true,
      online: () => true,
      call: async (method) => {
        throw new Error(`Unexpected call ${method}`);
      },
      start: async () => {
        throw new Error("Nothing plays");
      },
      writeClipboard: async () => {},
      changed: () => {},
      fetch: async (input) => {
        const url = String(input);
        fetched.push(url);
        if (url === "https://lnk.to/release")
          return new Response(
            '<a href="https://music.youtube.com/browse/MPREb_06zfD9zt7QK">YT Music</a>' +
              '<a href="https://open.spotify.com/artist/3bxfoVnARXp1QOgyAoKsc3">Spotify</a>',
          );
        throw new Error(`Unexpected fetch ${url}`);
      },
    });
    assert.deepEqual(await links.open("https://lnk.to/release", "en"), {
      kind: "notice",
      notice: {
        title: catalogueOf("en").imports.cantOpen,
        message: catalogueOf("en").imports.sharedLinks,
      },
    });
    assert.deepEqual(fetched, ["https://lnk.to/release"]);
  } finally {
    closeTestDatabase(db);
  }
});
