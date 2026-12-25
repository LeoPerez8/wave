import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  NO_ARTIST_PAGE_LOOKUP_FAILURES,
  WIKIDATA_AWARDS_LOOKUP,
  artistAwards,
  artistAwardsLookupDue,
  artistAwardsLookupLine,
  artistPageItems,
  withArtistAwards,
  artistPageKept,
  artistPageLookupDue,
  artistPageLookupFailedAt,
  artistPageLookupLine,
  artistPageLookupReads,
  parseArtistPageLookupFailures,
  storedArtistPageLookupFailures,
  withArtistPageLookupEnded,
  ytArtistAnswerKept,
  ytArtistSavedStands,
  ytArtistAwardsLookupDue,
  type WikidataAwardWin,
  type YtArtistPage,
  type YtArtistSaved,
} from "./index.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;

const BAD_OMENS = { name: "Bad Omens", browseId: "UC-bad-omens", audience: null };

const page = (extra: Partial<YtArtistPage> = {}): YtArtistPage => ({
  name: "Sleep Token",
  songs: [],
  albums: [],
  singles: [],
  channelId: null,
  similar: [BAD_OMENS],
  description: "A masked collective.",
  subscribers: "2.1M",
  views: "900,000,000",
  ...extra,
});

const found = (age: number, extra: Partial<YtArtistPage> = {}): YtArtistSaved => ({
  outcome: "found",
  checkedAt: NOW - age,
  browseId: "UC-sleep-token",
  page: page(extra),
});

const unmatched = (age: number): YtArtistSaved => ({ outcome: "unmatched", checkedAt: NOW - age });

const open = {
  name: "Sleep Token",
  enabled: true,
  online: true,
  settled: true,
  contentReady: true,
  failedAt: undefined,
  now: NOW,
};

describe("A Library artist's YouTube Music page lookup", () => {
  test("is due for an artist never looked up", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: null }), true);
  });

  test("waits for the page's own content and the settled screen, and never runs offline or with YT Music off", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: null, contentReady: false }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, settled: false }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, online: false }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, enabled: false }), false);
  });

  test("never runs for a name that isn't an artist's", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: null, name: "Various Artists" }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, name: "Unknown Artist" }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, name: "???" }), false);
  });

  test("opening the artist again makes no lookup until the kept page is 30 days old", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: found(0) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: found(8 * DAY) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: found(30 * DAY - 1) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: found(30 * DAY) }), true);
  });

  test("a kept page with no description or no similar artists is still kept for 30 days", () => {
    const bare = found(DAY, { description: null, subscribers: null, views: null, similar: [] });
    assert.equal(artistPageLookupDue({ ...open, saved: bare }), false);
  });

  test("a page saved before Wave read the About is read again", () => {
    const before: { description?: string | null } & YtArtistPage = page();
    delete before.description;
    const saved: YtArtistSaved = {
      outcome: "found",
      checkedAt: NOW - DAY,
      browseId: "UC-sleep-token",
      page: before,
    };
    assert.equal(artistPageLookupDue({ ...open, saved }), true);
  });

  test("no match is tried again after a week", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: unmatched(DAY) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: unmatched(7 * DAY - 1) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: unmatched(7 * DAY) }), true);
  });

  test("a lookup that got no answer is tried again after a day", () => {
    const failed = (ago: number) => ({ ...open, saved: null, failedAt: NOW - ago });
    assert.equal(artistPageLookupDue(failed(HOUR)), false);
    assert.equal(artistPageLookupDue(failed(DAY - 1)), false);
    assert.equal(artistPageLookupDue(failed(DAY)), true);
    // An old page whose refresh failed an hour ago waits the day too.
    assert.equal(
      artistPageLookupDue({ ...open, saved: found(40 * DAY), failedAt: NOW - HOUR }),
      false,
    );
    assert.equal(
      artistPageLookupDue({ ...open, saved: found(40 * DAY), failedAt: NOW - 2 * DAY }),
      true,
    );
  });

  test("a clock set back waits rather than asking again", () => {
    assert.equal(artistPageLookupDue({ ...open, saved: found(-DAY) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: unmatched(-DAY) }), false);
    assert.equal(artistPageLookupDue({ ...open, saved: null, failedAt: NOW + HOUR }), false);
  });

  test("reads the page alone, or whole again when the kept page holds every song of the artist", () => {
    assert.deepEqual(artistPageLookupReads(null), { allSongs: false });
    assert.deepEqual(artistPageLookupReads(unmatched(8 * DAY)), { allSongs: false });
    assert.deepEqual(artistPageLookupReads(found(40 * DAY)), { allSongs: false });
    assert.deepEqual(artistPageLookupReads(found(40 * DAY, { allSongs: [] })), {
      allSongs: true,
    });
  });

  test("says in the app log how it ended", () => {
    assert.equal(
      artistPageLookupLine("Sleep Token", "found"),
      'The YouTube Music page lookup for the Library artist "Sleep Token" found their page',
    );
    assert.equal(
      artistPageLookupLine("Sleep Token", "unmatched"),
      'The YouTube Music page lookup for the Library artist "Sleep Token" found no match',
    );
    assert.equal(
      artistPageLookupLine("Sleep Token", "offline"),
      'The YouTube Music page lookup for the Library artist "Sleep Token" failed (offline)',
    );
  });
});

describe("Lookups that got no answer", () => {
  test("are remembered by the artist's name, case aside, and forgotten once one answers", () => {
    let failures = withArtistPageLookupEnded(
      NO_ARTIST_PAGE_LOOKUP_FAILURES,
      "Sleep Token",
      "failed",
      NOW,
    );
    assert.equal(artistPageLookupFailedAt(failures, "sleep token"), NOW);
    assert.equal(artistPageLookupFailedAt(failures, "Spiritbox"), undefined);
    failures = withArtistPageLookupEnded(failures, "Sleep Token", null, NOW + HOUR);
    assert.equal(artistPageLookupFailedAt(failures, "Sleep Token"), undefined);
  });

  test("a request that couldn't be sent isn't one: it's tried with the network back", () => {
    const none = NO_ARTIST_PAGE_LOOKUP_FAILURES;
    assert.equal(withArtistPageLookupEnded(none, "Sleep Token", "offline", NOW).size, 0);
    assert.equal(withArtistPageLookupEnded(none, "Sleep Token", "disabled", NOW).size, 0);
  });

  test("keep the latest 200 artists and survive being saved", () => {
    let failures = NO_ARTIST_PAGE_LOOKUP_FAILURES;
    for (let n = 0; n < 201; n++)
      failures = withArtistPageLookupEnded(failures, `Artist ${n}`, "failed", NOW + n);
    assert.equal(artistPageLookupFailedAt(failures, "Artist 0"), undefined);
    const saved = parseArtistPageLookupFailures(storedArtistPageLookupFailures(failures));
    assert.equal(artistPageLookupFailedAt(saved, "Artist 1"), NOW + 1);
    assert.equal(artistPageLookupFailedAt(saved, "Artist 200"), NOW + 200);
    assert.equal(storedArtistPageLookupFailures(NO_ARTIST_PAGE_LOOKUP_FAILURES), null);
    assert.equal(parseArtistPageLookupFailures(null).size, 0);
    assert.equal(parseArtistPageLookupFailures("{}").size, 0);
    assert.equal(
      parseArtistPageLookupFailures('{"version":1,"failures":[["a","soon"],["b",5]]}').get("b"),
      5,
    );
  });
});

describe("What the Library's artist page lists of the kept page", () => {
  /** The page's list: an Albums shelf and two songs, then what's kept for the artist. */
  const listed = (
    saved: YtArtistSaved | null,
    { enabled = true, found: narrowed = null as readonly number[] | null } = {},
  ) => {
    const kept = artistPageKept(saved, enabled);
    return artistPageItems([{ label: "Albums", covers: ["a1"] }], ["t1", "t2"], "Songs", narrowed, {
      similar: { label: "Fans might also like", artists: kept.similar },
      ...(kept.about === null ? {} : { about: kept.about }),
    });
  };

  const OWN = [
    { type: "section", label: "Albums" },
    { type: "shelf", label: "Albums", covers: ["a1"] },
    { type: "section", label: "Songs" },
    { type: "song", song: "t1", index: 0 },
    { type: "song", song: "t2", index: 1 },
  ];
  const SHELF = [
    { type: "section", label: "Fans might also like" },
    { type: "similar", label: "Fans might also like", artists: [BAD_OMENS] },
  ];
  const ABOUT = {
    type: "about",
    about: { description: "A masked collective.", subscribers: "2.1M", views: "900,000,000" },
  };

  test("a kept page: the shelf and the About follow the albums and the songs", () => {
    assert.deepEqual(listed(found(DAY)), [...OWN, ...SHELF, ABOUT]);
  });

  test("a kept page past its 30 days still shows while it's read again", () => {
    assert.deepEqual(listed(found(90 * DAY)), [...OWN, ...SHELF, ABOUT]);
  });

  test("no page kept, or no match: neither part", () => {
    assert.deepEqual(listed(null), OWN);
    assert.deepEqual(listed(unmatched(DAY)), OWN);
  });

  test("each part is left out on its own when the page has none of it", () => {
    assert.deepEqual(listed(found(DAY, { similar: [] })), [...OWN, ABOUT]);
    assert.deepEqual(listed(found(DAY, { description: null })), [...OWN, ...SHELF]);
    assert.deepEqual(listed(found(DAY, { description: "  ", similar: [] })), OWN);
  });

  test("with YT Music off neither part shows", () => {
    assert.deepEqual(listed(found(DAY), { enabled: false }), OWN);
  });

  test("while Find narrows the songs both step aside", () => {
    assert.deepEqual(listed(found(DAY), { found: [1] }), [{ type: "song", song: "t2", index: 1 }]);
  });
});

describe("The awards lookup", () => {
  const AWARD_WIN: WikidataAwardWin = {
    award: { id: "Q1", labels: { en: "Example Prize" } },
    group: null,
    year: 2020,
    work: null,
  };
  /** A page kept a day ago, with [awards]. */
  const withAwards = (awards: YtArtistPage["awards"]) =>
    found(DAY, awards === undefined ? {} : { awards });
  const kept = (age: number) => ({
    outcome: "found" as const,
    checkedAt: NOW - age,
    lookup: WIKIDATA_AWARDS_LOOKUP,
    wins: [AWARD_WIN],
  });
  const none = (age: number) => ({
    outcome: "unmatched" as const,
    checkedAt: NOW - age,
    lookup: WIKIDATA_AWARDS_LOOKUP,
  });

  test("is due for a kept page whose awards were never looked up", () => {
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(undefined) }), true);
  });

  test("waits as the page's lookup does: settled content and screen, online, YT Music on", () => {
    const saved = withAwards(undefined);
    assert.equal(artistAwardsLookupDue({ ...open, saved, contentReady: false }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved, settled: false }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved, online: false }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved, enabled: false }), false);
  });

  test("needs a kept page, and lets the page's own lookup go first", () => {
    assert.equal(artistAwardsLookupDue({ ...open, saved: null }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved: unmatched(DAY) }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved: found(40 * DAY) }), false);
  });

  test("kept awards are read again after 30 days, no match after a week", () => {
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(kept(29 * DAY)) }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(kept(30 * DAY)) }), true);
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(none(7 * DAY - 1)) }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(none(7 * DAY)) }), true);
  });

  test("a no match the lookup before the name variants saved is tried again at once", () => {
    const old = { outcome: "unmatched" as const, checkedAt: NOW - DAY };
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(old) }), true);
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(none(DAY)) }), false);
  });

  test("found awards from lookup 2 are due at once", () => {
    const old = { ...kept(DAY), lookup: 2 };
    assert.equal(ytArtistAwardsLookupDue({ ...open, saved: withAwards(old) }), true);
  });

  test("one that got no answer is tried again after a day", () => {
    const saved = withAwards(undefined);
    assert.equal(artistAwardsLookupDue({ ...open, saved, failedAt: NOW - HOUR }), false);
    assert.equal(artistAwardsLookupDue({ ...open, saved, failedAt: NOW - DAY }), true);
  });

  test("a clock set back waits", () => {
    assert.equal(artistAwardsLookupDue({ ...open, saved: withAwards(kept(-DAY)) }), false);
  });

  test("the page shows the kept awards, none for no match or awards not looked up", () => {
    const shown = (saved: YtArtistSaved, enabled = true) =>
      artistAwards(artistPageKept(saved, enabled).awards, "en");
    assert.deepEqual(
      shown(withAwards(kept(DAY))),
      artistAwards({ outcome: "found", checkedAt: 0, wins: [AWARD_WIN] }, "en"),
    );
    assert.equal(shown(withAwards(kept(DAY))).awards.length, 1);
    assert.deepEqual(shown(withAwards(none(DAY))).awards, []);
    assert.deepEqual(shown(withAwards(undefined)).awards, []);
    assert.deepEqual(shown(withAwards(kept(DAY)), false).awards, []);
  });

  test("a page saved before its channel id was read is read again first, then looked up", () => {
    const songs = { allSongs: [] };
    const savedBefore = (awards: YtArtistPage["awards"]): YtArtistSaved => {
      const { channelId: _, ...unread } = page({ ...songs, ...(awards && { awards }) });
      return { outcome: "found", checkedAt: NOW - DAY, browseId: "UC-sleep-token", page: unread };
    };
    const noMatch = { outcome: "unmatched" as const, checkedAt: NOW - 8 * DAY };
    for (const awards of [undefined, none(DAY), noMatch]) {
      const before = savedBefore(awards);
      assert.equal(artistPageLookupDue({ ...open, saved: before }), true);
      assert.equal(ytArtistAwardsLookupDue({ ...open, saved: before }), false);
      assert.equal(ytArtistSavedStands(before, NOW), false);
      const read = found(0, { ...songs, channelId: "UC-own" });
      const again = ytArtistAnswerKept(before, read, NOW);
      assert.deepEqual(again, read);
      assert.equal(artistAwardsLookupDue({ ...open, saved: again }), true);
      assert.equal(ytArtistAwardsLookupDue({ ...open, saved: again }), true);
    }
    // One whose awards were found keeps them, and stands.
    const had = savedBefore(kept(DAY));
    assert.equal(artistPageLookupDue({ ...open, saved: had }), false);
    assert.equal(ytArtistSavedStands(had, NOW), true);
  });

  test("a page read again keeps the awards of the same artist's page", () => {
    const before = withAwards(kept(DAY));
    assert.deepEqual(ytArtistAnswerKept(before, found(0), NOW), found(0, { awards: kept(DAY) }));
    const other: YtArtistSaved = {
      outcome: "found",
      checkedAt: NOW,
      browseId: "UC-someone-else",
      page: page(),
    };
    assert.equal(
      (ytArtistAnswerKept(before, other, NOW) as { page: YtArtistPage }).page.awards,
      undefined,
    );
  });

  test("an answer joins the page saved now, unless that's another artist's page by then", () => {
    const now = found(0, { description: "Read again meanwhile." });
    assert.deepEqual(
      withArtistAwards(now, "UC-sleep-token", kept(0)),
      found(0, { description: "Read again meanwhile.", awards: kept(0) }),
    );
    assert.equal(withArtistAwards(now, "UC-someone-else", kept(0)), null);
    assert.equal(withArtistAwards(unmatched(0), "UC-sleep-token", kept(0)), null);
    assert.equal(withArtistAwards(null, "UC-sleep-token", kept(0)), null);
  });

  describe("on a YouTube Music artist page", () => {
    // The page reads itself as it opens: no Library lookup goes first.
    const yt = {
      enabled: true,
      online: true,
      settled: true,
      contentReady: true,
      failedAt: undefined,
      now: NOW,
    };

    test("is due for a page read without its awards, however old its About is", () => {
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: withAwards(undefined) }), true);
      const before: { description?: string | null } & YtArtistPage = page();
      delete before.description;
      const unread: YtArtistSaved = {
        outcome: "found",
        checkedAt: NOW - 40 * DAY,
        browseId: "UC-sleep-token",
        page: before,
      };
      // The Library's lookup would wait for the page's own lookup here.
      assert.equal(artistAwardsLookupDue({ ...open, saved: unread }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: unread }), true);
    });

    test("waits for the page read, the settled screen, the network and YT Music", () => {
      const saved = withAwards(undefined);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, contentReady: false }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, settled: false }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, online: false }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, enabled: false }), false);
    });

    test("needs a found page", () => {
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: null }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: unmatched(DAY) }), false);
    });

    test("keeps the Library page's schedule", () => {
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: withAwards(kept(29 * DAY)) }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: withAwards(kept(30 * DAY)) }), true);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: withAwards(none(7 * DAY - 1)) }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved: withAwards(none(7 * DAY)) }), true);
      const saved = withAwards(undefined);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, failedAt: NOW - HOUR }), false);
      assert.equal(ytArtistAwardsLookupDue({ ...yt, saved, failedAt: NOW - DAY }), true);
    });

    test("says in the app log which page it was for", () => {
      assert.equal(
        artistAwardsLookupLine("Sleep Token", { outcome: "found", count: 1 }, "ytMusic"),
        'The Wikidata awards lookup for the YouTube Music artist "Sleep Token" found 1 win',
      );
    });
  });

  test("says in the app log how it ended", () => {
    assert.equal(
      artistAwardsLookupLine("Sleep Token", { outcome: "found", count: 3 }),
      'The Wikidata awards lookup for the Library artist "Sleep Token" found 3 wins',
    );
    assert.equal(
      artistAwardsLookupLine("Sleep Token", { outcome: "unmatched" }),
      'The Wikidata awards lookup for the Library artist "Sleep Token" found no match',
    );
    assert.equal(
      artistAwardsLookupLine("Sleep Token", { outcome: "failed" }),
      'The Wikidata awards lookup for the Library artist "Sleep Token" failed (failed)',
    );
  });
});
