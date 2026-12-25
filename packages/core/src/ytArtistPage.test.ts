import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  YT_ARTIST_SECTION_START,
  stepYtArtistSection,
  ytArtistPageAsks,
  ytArtistPageView,
} from "./index.ts";
import type {
  YtArtistAlbum,
  YtArtistCandidate,
  YtArtistSaved,
  YtArtistSection,
  YtArtistSectionEvent,
  YtSong,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;

const song = (videoId: string): YtSong => ({
  videoId,
  title: videoId,
  artists: ["Daft Punk"],
  album: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
});

const release = (browseId: string, year: number | null): YtArtistAlbum => ({
  kind: "album",
  browseId,
  title: browseId,
  artists: ["Daft Punk"],
  year,
  artworkUrl: null,
});

/**
 * A saved page whose top songs are [parts.top] (the first of [allSongs] by default) and whose
 * full list, read after it, is [allSongs].
 */
const found = (
  checkedAt: number,
  allSongs: YtSong[] = [song("a")],
  parts: {
    top?: YtSong[];
    albums?: YtArtistAlbum[];
    singles?: YtArtistAlbum[];
    similar?: YtArtistCandidate[];
    about?: { description: string; subscribers?: string | null; views?: string | null };
  } = {},
): YtArtistSaved => ({
  outcome: "found",
  checkedAt,
  browseId: "UCdaftpunk",
  page: {
    name: "Daft Punk",
    artworkUrl: "https://lh3.googleusercontent.com/daftpunk",
    songs: parts.top ?? allSongs.slice(0, 1),
    allSongs,
    albums: parts.albums ?? [],
    singles: parts.singles ?? [],
    channelId: null,
    ...(parts.similar === undefined ? {} : { similar: parts.similar }),
    ...(parts.about === undefined ? {} : parts.about),
  },
});

const similar = (name: string): YtArtistCandidate => ({
  name,
  browseId: `UC${name}`,
  audience: null,
});

/** A page saved before the artist's songs playlist was read: it has no full list. */
const savedBefore = (checkedAt: number): YtArtistSaved => {
  const saved = found(checkedAt);
  if (saved.outcome !== "found") return saved;
  const { allSongs: _, ...top } = saved.page;
  return { ...saved, page: top };
};

type Page = YtArtistSection;

const step = (state: Page, ...events: YtArtistSectionEvent[]): Page =>
  events.reduce(stepYtArtistSection<YtSong>, state);

const restored = (saved: YtArtistSaved | null): Page =>
  step(YT_ARTIST_SECTION_START, { type: "restored", saved });

const asks = (state: Page, context: { enabled?: boolean; now?: number } = {}) =>
  ytArtistPageAsks(state, { enabled: context.enabled ?? true, now: context.now ?? NOW });

describe("when a YouTube Music artist page asks YouTube Music", () => {
  test("opened with nothing saved, it asks at once, with no tap", () => {
    assert.equal(asks(restored(null)), true);
  });

  test("an answer saved less than a week ago is shown instead; an older one is asked again", () => {
    assert.equal(asks(restored(found(NOW - 6 * DAY))), false);
    assert.equal(asks(restored(found(NOW - 8 * DAY))), true);
  });

  test("an answer saved without the artist's full list counts as expired: it asks again", () => {
    assert.equal(asks(restored(savedBefore(NOW - DAY))), true);
  });

  test("after a failure it waits for Try Again; the tap asks, and a new failure waits again", () => {
    const failed = step(
      restored(null),
      { type: "requested" },
      { type: "failed", reason: "offline" },
    );
    assert.equal(asks(failed), false);
    const retried = step(failed, { type: "requested" });
    assert.equal(asks(retried), false);
    assert.equal(asks(step(retried, { type: "failed", reason: "failed" })), false);
  });

  test("never while what was saved is being read, or while it's already asking", () => {
    assert.equal(asks(YT_ARTIST_SECTION_START), false);
    assert.equal(asks(step(restored(null), { type: "requested" })), false);
  });

  test("never with YT Music off; turned back on, it asks", () => {
    assert.equal(asks(restored(null), { enabled: false }), false);
    const off = step(restored(null), { type: "requested" }, { type: "failed", reason: "disabled" });
    assert.equal(asks(off, { enabled: false }), false);
    assert.equal(asks(off), true);
  });
});

/** The Library has the songs whose video id starts with "mine", as track "lib-<id>". */
const librarySong = (s: YtSong) => (s.videoId.startsWith("mine") ? `lib-${s.videoId}` : null);

/** The Library has the releases whose browse id starts with "mine", as album 7. */
const libraryAlbum = (album: YtArtistAlbum) =>
  album.browseId.startsWith("mine") ? { id: 7 } : null;

const view = (state: Page, context: { enabled?: boolean; now?: number } = {}) =>
  ytArtistPageView(state, {
    enabled: context.enabled ?? true,
    now: context.now ?? NOW,
    librarySong,
    libraryAlbum,
  });

describe("what a YouTube Music artist page shows", () => {
  test("About appears only for a nonblank description and keeps each available count", () => {
    const shown = view(
      restored(
        found(NOW, [], {
          about: {
            description: "A short biography.",
            subscribers: "7.19M",
            views: "6,030,217,324",
          },
        }),
      ),
    );
    assert.deepEqual(shown.about, {
      description: "A short biography.",
      subscribers: "7.19M",
      views: "6,030,217,324",
    });
    const withoutDescription = view(
      restored(found(NOW, [], { about: { description: "  ", subscribers: "4" } })),
    );
    assert.equal(withoutDescription.about, null);
    const oneCount = view(
      restored(found(NOW, [], { about: { description: "Bio", subscribers: null, views: "12" } })),
    );
    assert.deepEqual(oneCount.about, { description: "Bio", subscribers: null, views: "12" });
  });

  test("the artist's image, name and every song of theirs in YouTube's order; the Library's play its files", () => {
    const shown = view(
      restored(found(NOW, [song("b"), song("mine1"), song("a")], { top: [song("top")] })),
    );
    assert.equal(shown.name, "Daft Punk");
    assert.equal(shown.artworkUrl, "https://lh3.googleusercontent.com/daftpunk");
    assert.deepEqual(shown.songs, [
      { source: "stream", song: song("b") },
      { source: "library", song: song("mine1"), track: "lib-mine1" },
      { source: "stream", song: song("a") },
    ]);
    assert.equal(shown.note, null);
    assert.equal(shown.retry, false);
  });

  test("their Albums then Singles & EPs, newest first; a release the Library has is its album", () => {
    const shown = view(
      restored(
        found(NOW, [], {
          albums: [release("homework", 1997), release("mine-ram", 2013), release("tron", null)],
          singles: [release("lucky", 2013)],
        }),
      ),
    );
    assert.deepEqual(
      shown.shelves.map((shelf) => [
        shelf.kind,
        shelf.releases.map((entry) => [entry.album.browseId, entry.library]),
      ]),
      [
        [
          "albums",
          [
            ["mine-ram", { id: 7 }],
            ["homework", null],
            ["tron", null],
          ],
        ],
        ["singles", [["lucky", null]]],
      ],
    );
  });

  test("while it asks, a quiet line says it's looking, also from opening until the ask goes out", () => {
    for (const state of [restored(null), step(restored(null), { type: "requested" })]) {
      const shown = view(state);
      assert.equal(shown.note, "loading");
      assert.equal(shown.retry, false);
      assert.deepEqual(shown.songs, []);
    }
  });

  test("while what was saved is still being read, it's looking too: no empty wait", () => {
    const shown = view(YT_ARTIST_SECTION_START);
    assert.equal(shown.note, "loading");
    assert.equal(shown.retry, false);
    assert.deepEqual(shown.songs, []);
  });

  test("offline or failing, a quiet line with Try Again, and nothing saved shows", () => {
    for (const reason of ["offline", "failed"] as const) {
      const failed = step(restored(null), { type: "requested" }, { type: "failed", reason });
      assert.deepEqual(view(failed), {
        name: null,
        artworkUrl: null,
        songs: [],
        shelves: [],
        similar: [],
        about: null,
        note: reason,
        retry: true,
      });
    }
  });

  test("the similar artists the page lists, in its order; none for a page saved before they were read", () => {
    const listed = [similar("Justice"), similar("Air")];
    assert.deepEqual(view(restored(found(NOW, [song("a")], { similar: listed }))).similar, listed);
    assert.deepEqual(view(restored(found(NOW))).similar, []);
  });

  test("when asking again fails, the similar artists saved before still show with the quiet line", () => {
    const listed = [similar("Justice")];
    const failed = step(
      restored(found(NOW - 8 * DAY, [song("a")], { similar: listed })),
      { type: "requested" },
      { type: "failed", reason: "failed" },
    );
    const shown = view(failed);
    assert.equal(shown.note, "failed");
    assert.deepEqual(shown.songs, []);
    assert.deepEqual(shown.similar, listed);
  });

  test("while it's looking or with YT Music off, no similar artists show", () => {
    const old = restored(found(NOW - 8 * DAY, [song("a")], { similar: [similar("Justice")] }));
    assert.deepEqual(view(old).similar, []);
    assert.deepEqual(view(old, { enabled: false }).similar, []);
  });

  test("when asking again fails, the About saved before still shows; none while looking or with YT Music off", () => {
    const old = restored(
      found(NOW - 8 * DAY, [song("a")], { about: { description: "Bio", views: "12" } }),
    );
    const failed = step(old, { type: "requested" }, { type: "failed", reason: "failed" });
    assert.deepEqual(view(failed).about, { description: "Bio", subscribers: null, views: "12" });
    assert.equal(view(old).about, null);
    assert.equal(view(old, { enabled: false }).about, null);
  });

  test("with YT Music off it says so instead of asking, saved answer or not", () => {
    for (const state of [restored(null), restored(found(NOW)), restored(found(NOW - 8 * DAY))]) {
      const shown = view(state, { enabled: false });
      assert.equal(shown.note, "off");
      assert.equal(shown.retry, false);
      assert.deepEqual(shown.songs, []);
      assert.deepEqual(shown.shelves, []);
    }
  });

  test("an answer a week old isn't shown: the page asks again, keeping the artist's name meanwhile", () => {
    const shown = view(restored(found(NOW - 8 * DAY)));
    assert.equal(shown.note, "loading");
    assert.deepEqual(shown.songs, []);
    assert.equal(shown.name, "Daft Punk");
  });

  test("an answer saved without the artist's full list isn't shown: it's looking, keeping the name", () => {
    const shown = view(restored(savedBefore(NOW - DAY)));
    assert.equal(shown.note, "loading");
    assert.deepEqual(shown.songs, []);
    assert.deepEqual(shown.shelves, []);
    assert.equal(shown.name, "Daft Punk");
  });

  test("opened by name, a 'no match' answer is a quiet Not found line for a week, then it asks again", () => {
    const saved = restored({ outcome: "unmatched", checkedAt: NOW - DAY });
    const shown = view(saved);
    assert.equal(shown.note, "notFound");
    assert.equal(shown.retry, false);
    assert.deepEqual(shown.songs, []);
    assert.equal(asks(saved), false);
    const old = restored({ outcome: "unmatched", checkedAt: NOW - 8 * DAY });
    assert.equal(view(old).note, "loading");
    assert.equal(asks(old), true);
  });
});
