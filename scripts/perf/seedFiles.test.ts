import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";

import { referenceCatalogue } from "../../packages/client/src/db/referenceSeed.ts";
import { FIRST_RUN_TOUR_CARDS } from "../../packages/core/src/firstRun.ts";
import {
  HOME_ARRANGEMENT_SETTING,
  parseHomeArrangement,
} from "../../packages/core/src/homeSections.ts";
import { parseLyrics } from "../../packages/core/src/lyrics.ts";
import { readNormalizeVolume } from "../../packages/core/src/normalizeVolume.ts";
import { readFullGlassChoice } from "../../packages/core/src/phoneEffects.ts";
import {
  SMART_PLAYLISTS_SHOWN_SETTING,
  parseSmartPlaylistsShown,
} from "../../packages/core/src/smartPlaylistsShown.ts";
import { defaultSongSort, readSongSort } from "../../packages/core/src/songSort.ts";
import {
  FAVORITES_SORTS,
  answeredTourSql,
  lrcFile,
  lrcPath,
  mp3File,
  mp3DurationMs,
  seedAnsweredTour,
  seedDatabases,
  seedOwnership,
} from "./seedFiles.ts";

const song = {
  title: "Falling Home",
  artist: "Amber Ashby",
  album: "Silver Rivers",
  genre: "Rock",
  year: 1997,
  trackNumber: 2,
  frames: 7_000,
};

/** The text frames of an ID3v2.3 tag at the start of [bytes], and where the tag ends. */
const readId3 = (bytes: Uint8Array): { frames: Map<string, string>; end: number } => {
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 3)), "ID3");
  assert.equal(bytes[3], 3);
  const size = (bytes[6]! << 21) | (bytes[7]! << 14) | (bytes[8]! << 7) | bytes[9]!;
  const frames = new Map<string, string>();
  let at = 10;
  while (at < 10 + size && bytes[at] !== 0) {
    const id = new TextDecoder().decode(bytes.subarray(at, at + 4));
    const length = new DataView(bytes.buffer, bytes.byteOffset + at + 4, 4).getUint32(0);
    assert.equal(bytes[at + 10], 0, `${id} is ISO-8859-1`);
    frames.set(id, new TextDecoder("latin1").decode(bytes.subarray(at + 11, at + 10 + length)));
    at += 10 + length;
  }
  return { frames, end: 10 + size };
};

describe("mp3File", () => {
  it("tags the file with the song's title, artists, album, genre, year and number", () => {
    const { frames } = readId3(mp3File(song));
    assert.deepEqual(Object.fromEntries(frames), {
      TIT2: "Falling Home",
      TPE1: "Amber Ashby",
      TPE2: "Amber Ashby",
      TALB: "Silver Rivers",
      TCON: "Rock",
      TYER: "1997",
      TRCK: "2",
    });
  });

  it("starts its audio with a Xing header that counts the song's frames", () => {
    const bytes = mp3File(song);
    const { end } = readId3(bytes);
    // MPEG-1 Layer III, 32 kbps, 44.1 kHz, mono, no CRC.
    assert.deepEqual([...bytes.subarray(end, end + 4)], [0xff, 0xfb, 0x10, 0xc0]);
    assert.equal(new TextDecoder().decode(bytes.subarray(end + 21, end + 25)), "Xing");
    const view = new DataView(bytes.buffer, bytes.byteOffset + end + 25);
    assert.equal(view.getUint32(0) & 1, 1);
    assert.equal(view.getUint32(4), song.frames);
    // More frames follow, so a reader finds the stream's sync again.
    assert.deepEqual([...bytes.subarray(end + 104, end + 108)], [0xff, 0xfb, 0x10, 0xc0]);
    assert.equal((bytes.length - end) % 104, 0);
  });

  it("stays small whatever the song's length", () => {
    assert.ok(mp3File(song).length < 2_000);
  });

  // The saved queue's songs play through during a run (#1559), so they hold every frame.
  it("holds every frame of an audible song, so it plays for its whole length", () => {
    const bytes = mp3File({ ...song, audible: true });
    const { end } = readId3(bytes);
    assert.equal(bytes.length - end, song.frames * 104);
    for (const frame of [1, 2, song.frames - 1])
      assert.deepEqual(
        [...bytes.subarray(end + frame * 104, end + frame * 104 + 4)],
        [0xff, 0xfb, 0x10, 0xc0],
        `frame ${frame}`,
      );
    const view = new DataView(bytes.buffer, bytes.byteOffset + end + 25);
    assert.equal(view.getUint32(4), song.frames);
    assert.equal(view.getUint32(8), song.frames * 104);
  });
});

describe("mp3DurationMs", () => {
  it("is the length the seeded database gives each song", () => {
    for (const each of referenceCatalogue().songs.slice(0, 200))
      assert.equal(mp3DurationMs(each.frames), each.durationMs, each.file);
  });
});

describe("seedDatabases", () => {
  it("pairs the selected database with its own Expo settings before answering the tour", () => {
    const folder = "/data/data/dev.leoperez.wave/files/SQLite";
    const library = ["ref/wave.db", folder + "/wave.db"];
    assert.deepEqual(seedDatabases(folder, "ref/wave.db"), [library]);
    assert.deepEqual(seedDatabases(folder, "ref/wave.db", "fixture-settings.db"), [
      library,
      ["fixture-settings.db", folder + "/ExpoSQLiteStorage"],
    ]);
  });
});

describe("seedOwnership", () => {
  const command = seedOwnership({ pkg: "dev.leoperez.wave", owner: "10217" });

  it("gives the pushed files to the app's user", () => {
    assert.match(
      command,
      /chown 10217:10217 \/data\/data\/dev\.leoperez\.wave\/files \/data\/data\/dev\.leoperez\.wave\/files\/SQLite \/data\/data\/dev\.leoperez\.wave\/files\/SQLite\/wave\.db/,
    );
  });

  // restorecon left a reinstalled app's database with the previous install's categories, which
  // the app can't open; the app's data directory carries this install's (#1535).
  it("labels them as the app's own data directory, after restorecon", () => {
    const restorecon = command.indexOf("restorecon -R /data/data/dev.leoperez.wave/files");
    const chcon = command.indexOf(
      'chcon -R "$(stat -c %C /data/data/dev.leoperez.wave)" /data/data/dev.leoperez.wave/files',
    );
    assert.ok(restorecon >= 0 && chcon > restorecon, command);
  });
});

// A seeded phone opens with all-files access, so Wave takes it for an updated one and owes it the
// song-links card: restored on every lane run, it opened over Home before the first tap (#1649).
describe("seedAnsweredTour", () => {
  it("offers a separate QA profile including Artists without changing the paired baseline", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const setting = () =>
        db.prepare("SELECT value FROM storage WHERE key='settings.tabBar'").get()?.value;
      const seed = (qaTabs: boolean) => {
        const command = seedAnsweredTour({ pkg: "dev.leoperez.wave", qaTabs });
        db.exec(command.slice(command.indexOf('"') + 1, -1));
      };
      seed(false);
      assert.equal(setting(), undefined);
      seed(true);
      assert.equal(setting(), "index,library,playlists,artists,search");
    } finally {
      db.close();
    }
  });
  it("turns Normalize Volume off as the app reads it, and leaves it on unless asked (#2436)", () => {
    const stored = (normalizeOff: boolean): string | null => {
      const db = new DatabaseSync(":memory:");
      try {
        const command = seedAnsweredTour({ pkg: "dev.leoperez.wave", normalizeOff });
        db.exec(command.slice(command.indexOf('"') + 1, -1));
        const row = db
          .prepare("SELECT value FROM storage WHERE key='settings.normalizeVolume'")
          .get();
        return row === undefined ? null : String(row.value);
      } finally {
        db.close();
      }
    };
    assert.equal(readNormalizeVolume(stored(false)), true);
    assert.equal(readNormalizeVolume(stored(true)), false);
  });
  it("saves Favorites' sort as the app reads it, and nothing when none is asked for (#2407)", () => {
    const saved = (favoritesSort?: keyof typeof FAVORITES_SORTS): string | null => {
      const db = new DatabaseSync(":memory:");
      try {
        const command = seedAnsweredTour({
          pkg: "dev.leoperez.wave",
          ...(favoritesSort === undefined ? {} : { favoritesSort }),
        });
        db.exec(command.slice(command.indexOf('"') + 1, -1));
        const row = db
          .prepare("SELECT value FROM storage WHERE key='settings.songSort.favorites'")
          .get();
        return row === undefined ? null : String(row.value);
      } finally {
        db.close();
      }
    };
    assert.equal(saved(), null);
    assert.deepEqual(readSongSort(saved("last-played-oldest"), "favorites"), {
      key: "lastPlayed",
      descending: false,
    });
    assert.deepEqual(readSongSort(saved("last-played-newest"), "favorites"), {
      key: "lastPlayed",
      descending: true,
    });
    assert.deepEqual(
      readSongSort(saved("date-favorited"), "favorites"),
      defaultSongSort("favorites"),
    );
  });
  it("puts Home's named sections first and shows the named smart playlists, as the app reads them (#2435)", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const value = (key: string): string | null => {
        const row = db.prepare("SELECT value FROM storage WHERE key=?").get(key);
        return row === undefined ? null : String(row.value);
      };
      const seed = (options: { homeFirst?: string[]; smartShown?: string[] }) => {
        const command = seedAnsweredTour({ pkg: "dev.leoperez.wave", ...options });
        db.exec(command.slice(command.indexOf('"') + 1, -1));
      };
      seed({});
      assert.equal(value(HOME_ARRANGEMENT_SETTING), null);
      assert.equal(value(SMART_PLAYLISTS_SHOWN_SETTING), null);
      seed({
        homeFirst: ["made-for-you", "from-your-library"],
        smartShown: ["just-arrived", "throwback-1m"],
      });
      const sections = parseHomeArrangement(value(HOME_ARRANGEMENT_SETTING)).sections;
      assert.deepEqual(sections.slice(0, 2), ["made-for-you", "from-your-library"]);
      assert.equal(sections.length, parseHomeArrangement(null).sections.length);
      assert.deepEqual(parseSmartPlaylistsShown(value(SMART_PLAYLISTS_SHOWN_SETTING)), [
        "just-arrived",
        "throwback-1m",
      ]);
    } finally {
      db.close();
    }
  });
  it("pins Full glass across restarts only for a controlled paired seed", () => {
    for (const fullGlass of [true, false]) {
      const db = new DatabaseSync(":memory:");
      try {
        const command = seedAnsweredTour({ pkg: "dev.leoperez.wave", fullGlass });
        db.exec(command.slice(command.indexOf('"') + 1, -1));
        const stored = db
          .prepare("SELECT value FROM storage WHERE key='wave.phoneEffects.fullGlass'")
          .get();
        assert.equal(readFullGlassChoice(stored ? String(stored.value) : null), fullGlass);
      } finally {
        db.close();
      }
    }
  });

  const stored = (): Map<string, string> => {
    const db = new DatabaseSync(":memory:");
    db.exec(answeredTourSql);
    const rows = db.prepare("SELECT key, value FROM storage").all() as {
      key: string;
      value: string;
    }[];
    return new Map(rows.map((row) => [row.key, row.value]));
  };

  it("answers the invitation and every tour card", () => {
    const answers = stored();
    assert.equal(answers.get("firstRun.signInInvitation"), "done");
    for (const card of FIRST_RUN_TOUR_CARDS) assert.equal(answers.get(`firstRun.${card}`), "done");
  });

  it("keeps expo-sqlite's key-value table, so Wave opens the file as its own", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(answeredTourSql);
    // expo-sqlite's own migration runs again on it without an error.
    db.exec("CREATE TABLE IF NOT EXISTS storage (key TEXT PRIMARY KEY NOT NULL, value TEXT);");
    const columns = db.prepare("PRAGMA table_info(storage)").all() as { name: string }[];
    assert.deepEqual(
      columns.map((column) => column.name),
      ["key", "value"],
    );
  });

  it("writes Wave's key-value file on the device", () => {
    const command = seedAnsweredTour({ pkg: "dev.leoperez.wave" });
    assert.match(
      command,
      /^sqlite3 \/data\/data\/dev\.leoperez\.wave\/files\/SQLite\/ExpoSQLiteStorage /,
    );
  });

  it("is handed to the app with the database", () => {
    const command = seedOwnership({ pkg: "dev.leoperez.wave", owner: "10217" });
    assert.match(command, /chown [^&]*\/files\/SQLite\/ExpoSQLiteStorage/);
    assert.match(command, /chmod 600 [^&]*\/files\/SQLite\/ExpoSQLiteStorage/);
  });
});

describe("lrcFile", () => {
  const seedSong = referenceCatalogue({
    songs: 3,
    artists: 1,
    albums: 1,
    playlists: 1,
    playlistEntries: 0,
    knownVideos: 0,
    plays: 0,
    follows: 0,
    favorites: 0,
    releasesPerFollow: 0,
    queue: 0,
  }).songs[1]!;

  it("sits beside the song's file, as a sidecar the lyrics reader finds", () => {
    assert.equal(lrcPath("Artist/Album/01 Song.mp3"), "Artist/Album/01 Song.lrc");
  });

  it("holds synced lyrics a song long, a line every few seconds, the same every run", () => {
    const text = lrcFile(seedSong);
    assert.equal(text, lrcFile(seedSong));
    const lyrics = parseLyrics(text);
    assert.equal(lyrics.kind, "synced");
    if (lyrics.kind !== "synced") return;
    assert.ok(lyrics.lines.length >= 30, `${lyrics.lines.length} lines`);
    const times = lyrics.lines.map((line) => line.timeMs);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
    );
    assert.ok(times.at(-1)! < seedSong.durationMs);
    for (const line of lyrics.lines) assert.match(line.text, /^[a-z]+( [a-z]+){3,}$/);
  });
});
