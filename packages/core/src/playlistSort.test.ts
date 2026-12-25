import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  PLAYLIST_SORTS,
  choosePlaylistSort,
  keepPinnedPlaylists,
  movePlaylist,
  moveShownPlaylist,
  parsePinnedPlaylists,
  parsePlaylistOrder,
  pinPlaylist,
  samePlaylistOrder,
  sortKey,
  showPlaylists,
  sortPlaylists,
  storedPinnedPlaylists,
  storedPlaylistOrder,
  type PlaylistSort,
} from "./index.ts";

const DAY = 86_400_000;

/** A playlist as the Library lists it: its name's sort key, and when it was made (day [day]). */
const playlist = (id: number, name: string, day = 0) => ({
  id,
  name,
  sort: sortKey(name),
  createdAt: day * DAY,
  trackCount: 0,
});

const names = (playlists: readonly { readonly name: string }[]): string[] =>
  playlists.map(({ name }) => name);

const NOTHING_PLAYED: ReadonlyMap<number, number> = new Map();

const ordering = (
  sort: PlaylistSort,
  order: readonly number[] = [],
  lastPlayed = NOTHING_PLAYED,
) => ({ sort, order, lastPlayed });

describe("playlist sort choice", () => {
  test("a fresh install (nothing stored) sorts by name, and stores nothing until changed", () => {
    assert.deepEqual(parsePlaylistOrder(null), { sort: "name", order: [] });
    assert.equal(storedPlaylistOrder({ sort: "name", order: [] }), null);
  });

  test("every sort, with the owner's order, reads back as itself once stored", () => {
    for (const { sort } of PLAYLIST_SORTS) {
      const choice = { sort, order: [7, 3, 12] };
      assert.deepEqual(parsePlaylistOrder(storedPlaylistOrder(choice)), choice);
    }
  });

  test("junk stored reads as by name; a sort this Wave doesn't know keeps the owner's order", () => {
    assert.deepEqual(parsePlaylistOrder("not json"), { sort: "name", order: [] });
    assert.deepEqual(parsePlaylistOrder('"custom"'), { sort: "name", order: [] });
    assert.deepEqual(parsePlaylistOrder('{"sort":"shuffled","order":[2,1]}'), {
      sort: "name",
      order: [2, 1],
    });
    assert.deepEqual(parsePlaylistOrder('{"sort":"custom","order":[2,"x",1.5,null,1]}'), {
      sort: "custom",
      order: [2, 1],
    });
  });

  // Day 1, 3 and 2: Recently Added shows Cumbia, Bossa, Afrobeat.
  const afrobeat = playlist(1, "Afrobeat", 1);
  const bossa = playlist(2, "Bossa", 3);
  const cumbia = playlist(3, "Cumbia", 2);
  const all = [afrobeat, bossa, cumbia];

  test("picking Custom before anything was arranged starts from the order the sort showed", () => {
    assert.deepEqual(choosePlaylistSort(ordering("added"), "custom", all), {
      sort: "custom",
      order: [bossa.id, cumbia.id, afrobeat.id],
    });
    assert.deepEqual(choosePlaylistSort(ordering("name"), "custom", all), {
      sort: "custom",
      order: [afrobeat.id, bossa.id, cumbia.id],
    });
  });

  test("picking Custom from Recently Played starts from the play order, never played last by name", () => {
    const plays = new Map([[cumbia.id, 5 * DAY]]);
    assert.deepEqual(choosePlaylistSort(ordering("played", [], plays), "custom", all), {
      sort: "custom",
      order: [cumbia.id, afrobeat.id, bossa.id],
    });
  });

  test("picking Custom again brings back the order arranged before", () => {
    const chosen = choosePlaylistSort(ordering("name", [cumbia.id, afrobeat.id]), "custom", all);
    assert.deepEqual(chosen, { sort: "custom", order: [cumbia.id, afrobeat.id] });
  });

  test("an arranged order whose playlists are all gone starts again from the sort's order", () => {
    const chosen = choosePlaylistSort(ordering("added", [30, 31]), "custom", all);
    assert.deepEqual(chosen, { sort: "custom", order: [bossa.id, cumbia.id, afrobeat.id] });
  });

  test("picking another sort keeps the arranged order for later", () => {
    const chosen = choosePlaylistSort(ordering("custom", [9, 4]), "played", all);
    assert.deepEqual(chosen, { sort: "played", order: [9, 4] });
  });
});

describe("sorting playlists", () => {
  const roadTrip = playlist(1, "Road Trip", 3);
  const theChill = playlist(2, "The Chill", 1);
  const ambient = playlist(3, "ambient", 2);

  test("by name, as the Library sorts names (case and a leading The aside)", () => {
    const sorted = sortPlaylists([roadTrip, theChill, ambient], {
      sort: "name",
      order: [],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(sorted), ["ambient", "The Chill", "Road Trip"]);
  });

  test("recently added: the newest first, playlists made at once by name", () => {
    const samePlace = playlist(4, "Zydeco", 2);
    const sorted = sortPlaylists([theChill, samePlace, roadTrip, ambient], {
      sort: "added",
      order: [],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(sorted), ["Road Trip", "ambient", "Zydeco", "The Chill"]);
  });

  test("recently played: the latest play first, never-played ones last by name", () => {
    const zydeco = playlist(4, "Zydeco", 5);
    const sorted = sortPlaylists([roadTrip, theChill, ambient, zydeco], {
      sort: "played",
      order: [],
      lastPlayed: new Map([
        [theChill.id, 10 * DAY],
        [roadTrip.id, 12 * DAY],
      ]),
    });
    assert.deepEqual(names(sorted), ["Road Trip", "The Chill", "ambient", "Zydeco"]);
  });

  test("recently played: two last played at the same moment go by name", () => {
    const sorted = sortPlaylists([roadTrip, theChill, ambient], {
      sort: "played",
      order: [],
      lastPlayed: new Map([
        [roadTrip.id, 4 * DAY],
        [ambient.id, 4 * DAY],
      ]),
    });
    assert.deepEqual(names(sorted), ["ambient", "Road Trip", "The Chill"]);
  });

  test("custom: the owner's order", () => {
    const sorted = sortPlaylists([roadTrip, theChill, ambient], {
      sort: "custom",
      order: [theChill.id, roadTrip.id, ambient.id],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(sorted), ["The Chill", "Road Trip", "ambient"]);
  });

  test("custom: playlists made or imported since the order was arranged go on top, newest first", () => {
    const imported = playlist(4, "Imported", 9);
    const made = playlist(5, "Made", 8);
    const sorted = sortPlaylists([roadTrip, made, theChill, ambient, imported], {
      sort: "custom",
      order: [theChill.id, roadTrip.id, ambient.id],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(sorted), ["Imported", "Made", "The Chill", "Road Trip", "ambient"]);
  });

  test("custom: a deleted playlist leaves the rest in order, without a gap", () => {
    const sorted = sortPlaylists([roadTrip, ambient], {
      sort: "custom",
      order: [roadTrip.id, theChill.id, ambient.id],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(sorted), ["Road Trip", "ambient"]);
  });
});

describe("moving a playlist", () => {
  const a = playlist(1, "A", 1);
  const b = playlist(2, "B", 2);
  const c = playlist(3, "C", 3);
  const d = playlist(4, "D", 4);
  const all = [a, b, c, d];
  const ids = (playlists: readonly { readonly id: number }[]) => playlists.map(({ id }) => id);

  test("in Custom, a dragged playlist takes its new place and the list keeps it", () => {
    const moved = movePlaylist([b.id, d.id, a.id, c.id], 0, 2);
    assert.deepEqual(moved, { sort: "custom", order: [d.id, a.id, b.id, c.id] });
    const sorted = sortPlaylists(all, { ...moved!, lastPlayed: NOTHING_PLAYED });
    assert.deepEqual(names(sorted), ["D", "A", "B", "C"]);
  });

  test("up as well as down", () => {
    assert.deepEqual(movePlaylist([a.id, b.id, c.id, d.id], 3, 1)?.order, [a.id, d.id, b.id, c.id]);
  });

  test("under another sort, a move switches to Custom, starting from the order on screen", () => {
    const shown = sortPlaylists(all, { sort: "added", order: [a.id], lastPlayed: NOTHING_PLAYED });
    assert.deepEqual(names(shown), ["D", "C", "B", "A"]);
    const moved = movePlaylist(ids(shown), 3, 0);
    assert.deepEqual(moved, { sort: "custom", order: [a.id, d.id, c.id, b.id] });
  });

  test("a playlist new on top of a custom order keeps its place once another moves", () => {
    const e = playlist(5, "E", 5);
    const shown = sortPlaylists([...all, e], {
      sort: "custom",
      order: [c.id, b.id, a.id, d.id],
      lastPlayed: NOTHING_PLAYED,
    });
    assert.deepEqual(names(shown), ["E", "C", "B", "A", "D"]);
    const moved = movePlaylist(ids(shown), 4, 1);
    const sorted = sortPlaylists([...all, e], { ...moved!, lastPlayed: NOTHING_PLAYED });
    assert.deepEqual(names(sorted), ["E", "D", "C", "B", "A"]);
  });

  test("a move to its own place, or off either end, moves nothing", () => {
    const shown = [a.id, b.id, c.id];
    assert.equal(movePlaylist(shown, 1, 1), null);
    assert.equal(movePlaylist(shown, 0, -1), null);
    assert.equal(movePlaylist(shown, 2, 3), null);
    assert.equal(movePlaylist(shown, 5, 0), null);
  });
});

describe("telling orders apart", () => {
  test("the same sort and arranged order are the same order; any other difference isn't", () => {
    assert.equal(
      samePlaylistOrder({ sort: "custom", order: [1, 2] }, { sort: "custom", order: [1, 2] }),
      true,
    );
    assert.equal(
      samePlaylistOrder({ sort: "custom", order: [1, 2] }, { sort: "custom", order: [2, 1] }),
      false,
    );
    assert.equal(
      samePlaylistOrder({ sort: "custom", order: [1, 2] }, { sort: "custom", order: [1] }),
      false,
    );
    assert.equal(
      samePlaylistOrder({ sort: "name", order: [1] }, { sort: "added", order: [1] }),
      false,
    );
  });
});

type Named = ReturnType<typeof playlist>;

describe("pinned playlists", () => {
  // By name: A B C D E. Newest first: E D C B A.
  const [a, b, c, d, e] = ["A", "B", "C", "D", "E"].map((name, index) =>
    playlist(index + 1, name, index + 1),
  ) as [Named, Named, Named, Named, Named];
  const all = [a, b, c, d, e];
  const shownAs = (
    pinned: readonly number[],
    sort: "name" | "added" | "played" | "custom",
    order: readonly number[] = [],
  ) =>
    showPlaylists(
      all,
      {
        sort,
        order,
        lastPlayed: new Map([
          [b.id, 5 * DAY],
          [d.id, 9 * DAY],
        ]),
      },
      pinned,
    );
  const order = (
    pinned: readonly number[],
    sort: "name" | "custom",
    arranged?: readonly number[],
  ) => names(shownAs(pinned, sort, arranged).playlists).join("");

  test("come first under every sort, each group in that sort", () => {
    const pinned = [e.id, b.id];
    const under = (sort: "name" | "added" | "played" | "custom", arranged?: readonly number[]) =>
      names(shownAs(pinned, sort, arranged).playlists).join("");
    assert.equal(under("name"), "BEACD");
    assert.equal(under("added"), "EBDCA");
    assert.equal(under("played"), "BEDAC");
    assert.equal(under("custom", [c.id, e.id, a.id, b.id, d.id]), "EBCAD");
  });

  test("the sort without pins stays at hand, for Find; ids of playlists gone count for nothing", () => {
    const shown = shownAs([99, d.id], "name");
    assert.equal(names(shown.sorted).join(""), "ABCDE");
    assert.equal(shown.pinnedCount, 1);
  });

  test("a new playlist in Custom goes on top of the unpinned ones", () => {
    assert.equal(order([a.id], "custom", [b.id, a.id, c.id, d.id]), "AEBCD");
  });

  test("a move rearranges its own group and leaves the other's order alone", () => {
    const pinned = [b.id, d.id];
    const shown = shownAs(pinned, "name");
    assert.equal(names(shown.playlists).join(""), "BDACE");
    const rest = moveShownPlaylist(shown, 4, 2);
    assert.equal(rest?.sort, "custom");
    assert.equal(order(pinned, "custom", rest?.order), "BDEAC");
    // Unpinned, both go back to the places they had by name.
    assert.equal(order([], "custom", rest?.order), "EBADC");
    const top = moveShownPlaylist(shown, 1, 0);
    assert.equal(order(pinned, "custom", top?.order), "DBACE");
    assert.equal(order([], "custom", top?.order), "ADCBE");
  });

  test("unpinning after picking Custom puts it where the sort had it", () => {
    const chosen = choosePlaylistSort(
      { sort: "name", order: [], lastPlayed: NOTHING_PLAYED },
      "custom",
      all,
    );
    assert.equal(order([d.id], "custom", chosen.order), "DABCE");
    assert.equal(order([], "custom", chosen.order), "ABCDE");
  });

  test("no move leaves its group, or the list", () => {
    const shown = shownAs([b.id, d.id], "name");
    assert.equal(moveShownPlaylist(shown, 1, 2), null);
    assert.equal(moveShownPlaylist(shown, 2, 1), null);
    assert.equal(moveShownPlaylist(shown, 4, 5), null);
    assert.equal(moveShownPlaylist(shown, 0, -1), null);
    assert.equal(moveShownPlaylist(shown, 3, 3), null);
  });

  test("with none pinned, or all, a move goes anywhere", () => {
    const none = moveShownPlaylist(shownAs([], "name"), 0, 4);
    assert.equal(order([], "custom", none?.order), "BCDEA");
    const ids = all.map(({ id }) => id);
    const every = moveShownPlaylist(shownAs(ids, "name"), 0, 4);
    assert.equal(order(ids, "custom", every?.order), "BCDEA");
  });

  test("pinning and unpinning; a second time changes nothing", () => {
    const pinned = pinPlaylist([], 3, true);
    assert.deepEqual(pinned, [3]);
    assert.equal(pinPlaylist(pinned, 3, true), pinned);
    assert.deepEqual(pinPlaylist([3, 4], 3, false), [4]);
    assert.equal(pinPlaylist(pinned, 4, false), pinned);
  });

  test("a deleted playlist's pin waits for its Undo, then goes", () => {
    const pinned = [a.id, b.id];
    assert.equal(keepPinnedPlaylists(pinned, [b, c], new Set([a.id])), pinned);
    assert.deepEqual(keepPinnedPlaylists(pinned, [b, c], new Set()), [b.id]);
    assert.equal(keepPinnedPlaylists(pinned, all, new Set()), pinned);
  });

  test("are stored and read back; none stores nothing and anything unreadable is none", () => {
    assert.equal(storedPinnedPlaylists([]), null);
    assert.deepEqual(parsePinnedPlaylists(storedPinnedPlaylists([3, 1])), [3, 1]);
    for (const stored of [null, "not json", "[1]", '{"pinned":7}'])
      assert.deepEqual(parsePinnedPlaylists(stored), []);
    assert.deepEqual(parsePinnedPlaylists('{"pinned":[2,"x",2,1.5,null]}'), [2]);
  });
});
