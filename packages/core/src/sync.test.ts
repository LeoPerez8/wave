import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  withinServiceClock,
  fillMissingSongs,
  findRecording,
  joinLibraries,
  mergePlays,
  mergePlaylistEntries,
  mergeRows,
  mergeTableRows,
  normalizeTrack,
  recordingKey,
  signOutPlan,
  syncsPreference,
  vanishedFile,
  desktopUsesPreference,
} from "./index.ts";
import type { RawTrack } from "./index.ts";

const MUSIC = "/storage/emulated/0/Music";

const something: RawTrack = {
  path: `${MUSIC}/The Beatles/Abbey Road/02 Something.flac`,
  title: "Something",
  artist: "The Beatles",
  album: "Abbey Road",
  albumArtist: "The Beatles",
  trackNumber: "2/17",
  discNumber: "1/1",
  durationMs: 182_000,
};

const keyOf = (raw: RawTrack): string => recordingKey(normalizeTrack(raw));

describe("syncsPreference", () => {
  test("old quality settings stay retired on both clients while Wi-Fi continues syncing", () => {
    for (const key of ["settings.bestQuality", "settings.bestQuality.pulled"]) {
      assert.equal(syncsPreference(key), false);
      assert.equal(desktopUsesPreference(key), false);
    }
    assert.equal(syncsPreference("settings.downloadWifiOnly"), true);
  });

  test("the retired tap duration stays on the phone instead of syncing", () => {
    assert.equal(syncsPreference("settings.tapAnimationMs"), false);
  });

  test("the retired Shazam playlist id stays on the phone instead of syncing", () => {
    assert.equal(syncsPreference("settings.shazamPlaylistId"), false);
  });

  test("other preferences keep syncing, including keys from a newer Wave", () => {
    for (const key of ["settings.bounceAmount", "settings.longPressDelayMs", "settings.future"]) {
      assert.equal(syncsPreference(key), true);
    }
  });
});

describe("desktopUsesPreference", () => {
  test("the desktop ignores the phone's own UI settings", () => {
    for (const key of [
      "settings.tabBar",
      "settings.songShortcuts",
      "settings.swipeActions",
      "settings.longPressDelayMs",
      "settings.glass",
      "settings.nowPlayingColours",
      "settings.nowPlayingRow",
      "settings.nowPlayingSlots",
      "settings.bounceAmount",
    ])
      assert.equal(desktopUsesPreference(key), false, key);
  });

  test("account-wide settings apply on the desktop", () => {
    for (const key of [
      "settings.theme",
      "settings.ytMusic",
      "settings.dontPlayExplicit",
      "settings.normalizeVolume",
      "settings.continueQueue",
    ])
      assert.equal(desktopUsesPreference(key), true, key);
  });

  test("a retired preference applies nowhere", () => {
    assert.equal(desktopUsesPreference("settings.tapAnimationMs"), false);
  });
});

describe("recordingKey", () => {
  test("a re-download from another source is the same recording", () => {
    const redownload: RawTrack = {
      path: `${MUSIC}/Downloads/beatles_something_320.mp3`,
      title: "something!",
      artist: "The Beatles",
      album: "abbey  road",
      albumArtist: "the beatles",
      trackNumber: "2",
      discNumber: "1",
      durationMs: 183_500,
    };
    assert.equal(keyOf(redownload), keyOf(something));
  });

  test("the album version and the single are different recordings", () => {
    const single: RawTrack = {
      ...something,
      path: `${MUSIC}/The Beatles/Something/01 Something.mp3`,
      album: "Something",
      trackNumber: "1",
    };
    assert.notEqual(keyOf(single), keyOf(something));
  });

  test("a file without a disc number is on disc 1", () => {
    assert.equal(keyOf({ ...something, discNumber: null }), keyOf(something));
    assert.notEqual(keyOf({ ...something, discNumber: "2" }), keyOf(something));
  });

  test("a file without a track number keys on its album and title", () => {
    const untracked = { ...something, trackNumber: null, discNumber: null };
    assert.equal(keyOf({ ...untracked, path: `${MUSIC}/other.ogg` }), keyOf(untracked));
    assert.notEqual(keyOf(untracked), keyOf({ ...untracked, title: "Come Together" }));
  });

  test("a song with no album tag keys on its album artist and title", () => {
    const loose: RawTrack = {
      path: `${MUSIC}/Downloads/Something.mp3`,
      title: "Something",
      artist: "The Beatles",
      trackNumber: "4",
    };
    const elsewhere: RawTrack = {
      path: `${MUSIC}/Phone/the beatles - something.m4a`,
      title: "Something",
      artist: "the Beatles",
    };
    assert.equal(keyOf(elsewhere), keyOf(loose));
    assert.notEqual(keyOf(loose), keyOf({ ...loose, artist: "Shirley Bassey" }));
    assert.notEqual(keyOf(loose), keyOf(something));
    assert.equal(
      recordingKey({
        title: "Something",
        album: null,
        albumArtist: "The Beatles",
        discNumber: null,
        trackNumber: null,
      }),
      keyOf(loose),
    );
  });
});

const take = (durationMs: number, key = "k") => ({ recordingKey: key, durationMs });

describe("findRecording", () => {
  const song = { recordingKey: "k", durationMs: 200_000 };

  test("the one candidate with the song's key is the song, whatever its length", () => {
    const only = take(260_000);
    assert.equal(findRecording(song, [take(200_000, "other"), only]), only);
  });

  test("no candidate with the song's key is no match", () => {
    assert.equal(findRecording(song, [take(200_000, "other")]), null);
  });

  test("among several with the key, the one within 3 seconds wins", () => {
    const close = take(202_900);
    assert.equal(findRecording(song, [take(240_000), close, take(196_000)]), close);
  });

  test("among several with the key, two within 3 seconds leave no winner", () => {
    assert.equal(findRecording(song, [take(198_000), take(203_000), take(260_000)]), null);
  });

  test("among several with the key, none within 3 seconds leaves no winner", () => {
    assert.equal(findRecording(song, [take(230_000), take(170_000)]), null);
  });
});

interface PlaylistRow {
  readonly id: string;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: boolean;
  readonly name: string;
}

const row = (
  id: string,
  changedAt: number,
  phoneId: string,
  name: string,
  deleted = false,
): PlaylistRow => ({ id, changedAt, phoneId, deleted, name });

describe("mergeRows", () => {
  test("the later change wins, whichever side it's on", () => {
    const older = row("p1", 1_000, "pixel", "Road trip");
    const newer = row("p1", 2_000, "galaxy", "Road Trip 2026");
    assert.deepEqual(mergeRows([older], [newer]).rows, [newer]);
    assert.deepEqual(mergeRows([newer], [older]).rows, [newer]);
  });

  test("changes made at the same time are told apart by the phone id", () => {
    const fromA = row("p1", 1_000, "a-phone", "Gym");
    const fromB = row("p1", 1_000, "b-phone", "Running");
    assert.deepEqual(mergeRows([fromA], [fromB]).rows, [fromB]);
    assert.deepEqual(mergeRows([fromB], [fromA]).rows, [fromB]);
  });

  test("a removal beats an older edit that arrives late", () => {
    const removed = row("p1", 3_000, "pixel", "Gym", true);
    const lateEdit = row("p1", 2_000, "galaxy", "Gym (old)");
    const merged = mergeRows([removed], [lateEdit]);
    assert.deepEqual(merged.rows, [removed]);
    assert.deepEqual(merged.accepted, []);
  });

  test("an edit made after a removal brings the row back", () => {
    const removed = row("p1", 3_000, "pixel", "Gym", true);
    const edit = row("p1", 4_000, "galaxy", "Gym again");
    const merged = mergeRows([removed], [edit]);
    assert.deepEqual(merged.rows, [edit]);
    assert.deepEqual(merged.accepted, [edit]);
  });

  test("accepted holds the incoming rows that won, and rows keeps every id", () => {
    const kept = row("p1", 5_000, "pixel", "Mine");
    const stale = row("p1", 1_000, "galaxy", "Stale");
    const fresh = row("p2", 1_000, "galaxy", "New one");
    const merged = mergeRows([kept], [stale, fresh]);
    assert.deepEqual(merged.rows, [kept, fresh]);
    assert.deepEqual(merged.accepted, [fresh]);
  });

  test("the same changes merged in any order give the same rows", () => {
    const changes = [
      row("p1", 1_000, "pixel", "Gym"),
      row("p1", 2_000, "galaxy", "Gym 2"),
      row("p1", 2_000, "pixel", "Gym 2 (pixel)"),
      row("p1", 3_000, "galaxy", "Gym", true),
      row("p2", 1_000, "pixel", "Chill"),
      row("p2", 5_000, "galaxy", "Chill out"),
      row("p3", 4_000, "pixel", "Old", true),
      row("p3", 1_000, "galaxy", "Older edit"),
    ];
    const expected = [changes[3], changes[5], changes[6]];
    assert.deepEqual(mergeRows([], changes).rows, expected);
    for (const order of permutationsOf(changes, 40)) {
      let rows: readonly PlaylistRow[] = [];
      for (const change of order) rows = mergeRows(rows, [change]).rows;
      assert.deepEqual(rows, expected);
      const half = Math.floor(order.length / 2);
      const split = mergeRows(order.slice(0, half), order.slice(half)).rows;
      assert.deepEqual(split, expected);
    }
  });
});

const play = (id: string, listenedMs: number) => ({ id, recordingKey: "k", listenedMs });

describe("withinServiceClock", () => {
  const row = (id: string, changedAt: number) => ({ id, changedAt, phoneId: "a", deleted: false });

  test("a change time ahead of the service's clock becomes the service's time", () => {
    assert.deepEqual(withinServiceClock([row("p1", 9_000)], 5_000), [row("p1", 5_000)]);
  });

  test("a change time that isn't ahead stays as it is, the same row", () => {
    const rows = [row("p1", 4_999), row("p2", 5_000)];
    const stored = withinServiceClock(rows, 5_000);
    assert.equal(stored[0], rows[0]);
    assert.equal(stored[1], rows[1]);
  });

  test("a change corrected to the service's time loses to a later change by another phone", () => {
    const ahead = withinServiceClock([{ ...row("p1", 99_000), phoneId: "z" }], 5_000);
    const later = { ...row("p1", 6_000), phoneId: "a" };
    assert.deepEqual(mergeRows(ahead, [later]).accepted, [later]);
  });
});

describe("mergePlays", () => {
  test("a play is added once, and a play already held is never changed", () => {
    const first = play("pixel-1", 120_000);
    const second = play("galaxy-1", 30_000);
    const merged = mergePlays([first], [play("pixel-1", 999), second, play("galaxy-1", 1)]);
    assert.deepEqual(merged.plays, [first, second]);
    assert.deepEqual(merged.added, [second]);
  });
});

const track = (id: number, key: string) => ({ id, recordingKey: key });
const accountSong = (key: string) => ({ recordingKey: key, title: key });

describe("joinLibraries", () => {
  const noPlaylists = { playlists: [] };

  test("the account's songs the phone has become its Tracks, the rest come in missing", () => {
    const join = joinLibraries({
      phone: {
        songs: [track(1, "abbey road/something"), track(2, "revolver/taxman")],
        playlists: [],
      },
      account: {
        songs: [accountSong("abbey road/something"), accountSong("help/yesterday")],
        playlists: [],
      },
    });
    assert.deepEqual(join.tracks, [
      { account: accountSong("abbey road/something"), phone: [track(1, "abbey road/something")] },
    ]);
    assert.deepEqual(join.missing, [accountSong("help/yesterday")]);
    assert.deepEqual(join.up, [track(2, "revolver/taxman")]);
  });

  test("two files with one recording key are one song: it goes up once, and both are its Tracks", () => {
    const flac = track(1, "abbey road/something");
    const mp3 = track(2, "abbey road/something");
    const alone = joinLibraries({
      phone: { songs: [flac, mp3], ...noPlaylists },
      account: { songs: [], ...noPlaylists },
    });
    assert.deepEqual(alone.up, [flac]);
    assert.deepEqual(alone.tracks, []);

    const joined = joinLibraries({
      phone: { songs: [flac, mp3], ...noPlaylists },
      account: { songs: [accountSong("abbey road/something")], ...noPlaylists },
    });
    assert.deepEqual(joined.tracks, [
      { account: accountSong("abbey road/something"), phone: [flac, mp3] },
    ]);
    assert.deepEqual(joined.up, []);
    assert.deepEqual(joined.missing, []);
  });

  test("playlists with the same name stay two playlists", () => {
    const mine = row("pl-phone", 1_000, "pixel", "Favourites");
    const theirs = row("pl-account", 2_000, "galaxy", "Favourites");
    const join = joinLibraries({
      phone: { songs: [], playlists: [mine] },
      account: { songs: [], playlists: [theirs] },
    });
    assert.deepEqual(join.playlistsUp, [mine]);
    assert.deepEqual(join.playlistsDown, [theirs]);
  });

  test("a playlist both sides have, from an earlier sign-in, keeps its latest change", () => {
    const renamedHere = row("pl-1", 5_000, "pixel", "Gym (new)");
    const onAccount = row("pl-1", 2_000, "galaxy", "Gym");
    const removedThere = row("pl-2", 6_000, "galaxy", "Old", true);
    const keptHere = row("pl-2", 1_000, "pixel", "Old");
    const join = joinLibraries({
      phone: { songs: [], playlists: [renamedHere, keptHere] },
      account: { songs: [], playlists: [onAccount, removedThere] },
    });
    assert.deepEqual(join.playlistsUp, [renamedHere]);
    assert.deepEqual(join.playlistsDown, [removedThere]);
  });
});

describe("vanishedFile", () => {
  test("a file the scan no longer finds makes its song missing while signed in", () => {
    assert.equal(vanishedFile({ signedIn: true }), "missing");
  });

  test("a file the scan no longer finds removes its song while signed out", () => {
    assert.equal(vanishedFile({ signedIn: false }), "remove");
  });
});

const file = (path: string, key: string, durationMs = 200_000) => ({
  path,
  recordingKey: key,
  durationMs,
});
const missingSong = (id: number, key: string, durationMs = 200_000) => ({
  id,
  recordingKey: key,
  durationMs,
});

describe("fillMissingSongs", () => {
  test("a new file with a missing song's recording key fills that song in", () => {
    const synced = file("/Music/Syncthing/Something.flac", "something");
    const fresh = file("/Music/New.mp3", "new");
    const fill = fillMissingSongs([synced, fresh], [missingSong(7, "something", 230_000)]);
    assert.deepEqual(fill.filled, [{ file: synced, song: missingSong(7, "something", 230_000) }]);
    assert.deepEqual(fill.added, [fresh]);
  });

  test("each missing song is filled once; another file with its key is a Track of its own", () => {
    const first = file("/Music/a.flac", "something");
    const second = file("/Music/b.mp3", "something");
    const fill = fillMissingSongs([first, second], [missingSong(7, "something")]);
    assert.deepEqual(fill.filled, [{ file: first, song: missingSong(7, "something") }]);
    assert.deepEqual(fill.added, [second]);
  });

  test("among missing songs with one key, length picks the one a file fills", () => {
    const short = missingSong(1, "intro", 60_000);
    const long = missingSong(2, "intro", 240_000);
    const found = file("/Music/intro.flac", "intro", 241_500);
    assert.deepEqual(fillMissingSongs([found], [short, long]).filled, [
      { file: found, song: long },
    ]);

    const unclear = file("/Music/intro2.flac", "intro", 150_000);
    const fill = fillMissingSongs([unclear], [short, long]);
    assert.deepEqual(fill.filled, []);
    assert.deepEqual(fill.added, [unclear]);
  });
});

describe("signOutPlan", () => {
  test("missing songs go; their entries with a video id become YT Music entries, the others leave", () => {
    const downloaded = { id: 1, videoId: "4D7u5KF7SP8" };
    const localTrack = { id: 2, videoId: null };
    const entries = [
      { id: "e1", playlistId: "gym", trackId: 1 },
      { id: "e2", playlistId: "gym", trackId: 2 },
      { id: "e3", playlistId: "gym", trackId: 3 },
      { id: "e4", playlistId: "chill", trackId: 1 },
    ];
    const plan = signOutPlan({ missing: [downloaded, localTrack], entries });
    assert.deepEqual(plan.remove, [downloaded, localTrack]);
    assert.deepEqual(plan.toYtMusic, [
      { entry: entries[0], videoId: "4D7u5KF7SP8" },
      { entry: entries[3], videoId: "4D7u5KF7SP8" },
    ]);
    assert.deepEqual(plan.leave, [entries[1]]);
  });

  test("with no missing songs, signing out leaves everything as it is", () => {
    const plan = signOutPlan({ missing: [], entries: [{ id: "e1", trackId: 3 }] });
    assert.deepEqual(plan, { remove: [], toYtMusic: [], leave: [] });
  });
});

/** [count] orders of [items], made by a fixed shuffle so a failure repeats. */
const permutationsOf = <T>(items: readonly T[], count: number): T[][] => {
  let seed = 7;
  const random = (): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const orders = [[...items], items.toReversed()];
  while (orders.length < count) {
    const order = [...items];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j] as T, order[i] as T];
    }
    orders.push(order);
  }
  return orders;
};

interface EntryRow {
  readonly id: string;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: boolean;
  readonly orderKey: string;
  readonly restoredAt: number | null;
}

const entry = (
  changedAt: number,
  phoneId: string,
  orderKey: string,
  restoredAt: number | null = null,
): EntryRow => ({ id: "e1", changedAt, phoneId, deleted: false, orderKey, restoredAt });

const removedEntry = (changedAt: number, phoneId: string): EntryRow => ({
  ...entry(changedAt, phoneId, "a"),
  deleted: true,
});

describe("mergePlaylistEntries", () => {
  test("a move stamped after a removal doesn't bring the entry back", () => {
    const removed = removedEntry(3_000, "pixel");
    const move = entry(4_000, "galaxy", "b");
    assert.deepEqual(mergePlaylistEntries([removed], [move]), { rows: [removed], accepted: [] });
    assert.deepEqual(mergePlaylistEntries([move], [removed]), {
      rows: [removed],
      accepted: [removed],
    });
  });

  test("an older edit that arrives after a removal doesn't bring the entry back", () => {
    const removed = removedEntry(3_000, "pixel");
    const lateEdit = entry(2_000, "galaxy", "b");
    assert.deepEqual(mergePlaylistEntries([removed], [lateEdit]).rows, [removed]);
  });

  test("a restore made after the removal brings the same entry back", () => {
    const removed = removedEntry(3_000, "pixel");
    const restored = entry(4_000, "pixel", "a", 4_000);
    assert.deepEqual(mergePlaylistEntries([removed], [restored]), {
      rows: [restored],
      accepted: [restored],
    });
    assert.deepEqual(mergePlaylistEntries([restored], [removed]).rows, [restored]);
  });

  test("a restored entry stays back when it is edited afterwards", () => {
    const removed = removedEntry(3_000, "pixel");
    const movedAfterRestore = entry(6_000, "galaxy", "c", 4_000);
    assert.deepEqual(mergePlaylistEntries([removed], [movedAfterRestore]).rows, [
      movedAfterRestore,
    ]);
    assert.deepEqual(
      mergePlaylistEntries([entry(4_000, "pixel", "a", 4_000)], [movedAfterRestore]).rows,
      [movedAfterRestore],
    );
  });

  test("a removal made after a restore removes the entry again", () => {
    const restored = entry(4_000, "pixel", "a", 4_000);
    const removedAgain = removedEntry(5_000, "galaxy");
    assert.deepEqual(mergePlaylistEntries([restored], [removedAgain]).rows, [removedAgain]);
    assert.deepEqual(mergePlaylistEntries([removedAgain], [restored]).rows, [removedAgain]);
    // An edit of the restored entry stamped after that removal doesn't undo it either.
    const move = entry(9_000, "pixel", "d", 4_000);
    assert.deepEqual(mergePlaylistEntries([removedAgain], [move]).rows, [removedAgain]);
  });

  test("a restore made before the removal it meets loses to it", () => {
    const removedLater = removedEntry(5_000, "galaxy");
    const restoredEarlier = entry(4_000, "pixel", "a", 4_000);
    assert.deepEqual(mergePlaylistEntries([restoredEarlier], [removedLater]).rows, [removedLater]);
  });

  test("a removal and a restore stamped with the same time leave the entry removed", () => {
    const removed = removedEntry(4_000, "a-phone");
    const restored = entry(4_000, "b-phone", "a", 4_000);
    assert.deepEqual(mergePlaylistEntries([removed], [restored]).rows, [removed]);
    assert.deepEqual(mergePlaylistEntries([restored], [removed]).rows, [removed]);
  });

  test("a restore time ahead of its own change counts as that change's time", () => {
    const claimsLater = entry(4_000, "pixel", "a", 99_000);
    const removedAfter = removedEntry(5_000, "galaxy");
    assert.deepEqual(mergePlaylistEntries([claimsLater], [removedAfter]).rows, [removedAfter]);
  });

  test("live changes of an entry never removed merge as any row does", () => {
    const older = entry(1_000, "pixel", "a");
    const newer = entry(2_000, "galaxy", "b");
    assert.deepEqual(mergePlaylistEntries([newer], [older]).rows, [newer]);
    assert.deepEqual(mergePlaylistEntries([older], [newer]).rows, [newer]);
  });

  test("the same changes merged in any order give the same entry", () => {
    const changes = [
      entry(1_000, "pixel", "a"),
      removedEntry(2_000, "pixel"),
      entry(2_500, "galaxy", "b"),
      entry(3_000, "pixel", "a", 3_000),
      entry(3_500, "tablet", "c"),
      entry(4_000, "galaxy", "d", 3_000),
      removedEntry(5_000, "galaxy"),
      entry(6_000, "tablet", "e"),
      entry(7_000, "pixel", "a", 7_000),
      entry(8_000, "tablet", "f", 3_000),
    ];
    const expected = [changes[8]];
    assert.deepEqual(mergePlaylistEntries([], changes).rows, expected);
    for (const order of permutationsOf(changes, 60)) {
      let rows: readonly EntryRow[] = [];
      for (const change of order) rows = mergePlaylistEntries(rows, [change]).rows;
      assert.deepEqual(rows, expected);
    }
  });
});

describe("mergeTableRows", () => {
  const removed = removedEntry(3_000, "pixel");
  const edit = entry(4_000, "galaxy", "b");

  test("playlist entries keep a removed entry removed", () => {
    assert.deepEqual(mergeTableRows("playlistEntries", [removed], [edit]).rows, [removed]);
  });

  test("every other table merges as before: an edit after a removal brings the row back", () => {
    for (const table of ["songs", "playlists", "favorites", "preferences", "follows"]) {
      assert.deepEqual(mergeTableRows(table, [removed], [edit]).rows, [edit]);
    }
  });
});
