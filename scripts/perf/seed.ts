// Seeds an emulator with a Library the reference phone's size (docs/agents/emulator-checks.md).
//   node scripts/perf/seed.ts [--serial <s>] [--scale <f>] [--songs <n>] [--artists <n>]
//        [--albums <n>] [--playlists <n>] [--entries <n>] [--videos <n>] [--plays <n>]
//        [--follows <n>] [--releases <n>] [--queue <n>] [--favorites <n>]
//        [--unplayed-favorites <n>] [--forgotten-favorites <n>] [--arrived <n>]
//        [--dislikes <n>] [--playlist-plays <n>] [--duplicates <n>] [--stale]
//        [--keep-music] [--no-launch] [--lyrics] [--normalize-off]
//        [--local <dir>] [--database <wave.db> [--settings <ExpoSQLiteStorage>]] [--qa-tabs]
//        [--favorites-sort date-favorited|last-played-oldest|last-played-newest]
//        [--home-first <section,…>] [--smart-shown <id,…>]
//
// Writes tagged MP3s under Music/Wave Seed and a database holding them (through the
// client's migrations and store), pushes both with `adb root`, and launches Wave on it.
// Every name in it is generated. The followed artists have releases cached as a check left
// them, and a saved queue of songs that play through waits paused (perf.ts --playing plays it). --stale gives the database other modified times than
// the files', so the scan at launch reads every file again (the no-duplicates check).
// --lyrics gives every song a sidecar `.lrc` of synced lyrics, not yet read into the lyrics
// Search index, so its background fill reads the whole Library (#2417).
// --arrived and --forgotten-favorites fill Made for you's Just arrived and Forgotten favorites;
// --home-first puts Home's named sections at its top and --smart-shown shows the named smart
// playlists in Playlists, so a run's taps find them on screen (#2435).
// --local writes the files and the database to <dir> and touches no device.
// --database pushes a database an earlier --local seed of the same sizes built, over the seed's
// files already on the device (checked by count), and touches nothing else in Music: a paired run
// resets Wave between arms in seconds instead of pushing every file again (#2246). The files'
// sizes and whole-second modified times are what --local wrote, so the scan finds them unchanged.
// Paired resets pin Full glass so later launches do not switch to Simple after a weak verdict.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import {
  REFERENCE_SIZE,
  buildReferenceDatabase,
  referenceCatalogue,
  referenceFixture,
  type ReferenceSize,
  type SeedSong,
} from "../../packages/client/src/db/referenceSeed.ts";
import {
  FAVORITES_SORTS,
  isFavoritesSort,
  lrcFile,
  lrcPath,
  mp3File,
  seedAnsweredTour,
  seedDatabases,
  seedOwnership,
} from "./seedFiles.ts";

const PACKAGE = "dev.leoperez.wave";
const MUSIC = "/storage/emulated/0/Music";
const SEED_FOLDER = "Wave Seed";
const DATABASE = `/data/data/${PACKAGE}/files/SQLite`;
/** The files' modified time: whole seconds, which is what adb push keeps. */
const FILE_TIME_S = 1_735_689_600; // 2025-01-01

const { values } = parseArgs({
  options: {
    serial: { type: "string" },
    scale: { type: "string" },
    songs: { type: "string" },
    artists: { type: "string" },
    albums: { type: "string" },
    playlists: { type: "string" },
    entries: { type: "string" },
    videos: { type: "string" },
    plays: { type: "string" },
    follows: { type: "string" },
    releases: { type: "string" },
    queue: { type: "string" },
    favorites: { type: "string" },
    "unplayed-favorites": { type: "string" },
    duplicates: { type: "string" },
    "normalize-off": { type: "boolean", default: false },
    stale: { type: "boolean", default: false },
    lyrics: { type: "boolean", default: false },
    "keep-music": { type: "boolean", default: false },
    "no-launch": { type: "boolean", default: false },
    local: { type: "string" },
    database: { type: "string" },
    settings: { type: "string" },
    "qa-tabs": { type: "boolean", default: false },
    "favorites-sort": { type: "string" },
    "forgotten-favorites": { type: "string" },
    arrived: { type: "string" },
    dislikes: { type: "string" },
    "playlist-plays": { type: "string" },
    "home-first": { type: "string" },
    "smart-shown": { type: "string" },
  },
});
const favoritesSort = values["favorites-sort"];
if (favoritesSort !== undefined && !isFavoritesSort(favoritesSort))
  throw new Error(
    `--favorites-sort takes ${Object.keys(FAVORITES_SORTS).join(", ")}, not ${favoritesSort}`,
  );
const prebuilt = values.database;
if (values.settings !== undefined && prebuilt === undefined)
  throw new Error("--settings needs the matching Library fixture passed with --database");
if (prebuilt !== undefined)
  for (const [source] of seedDatabases(DATABASE, prebuilt, values.settings))
    if (!statSync(source).isFile()) throw new Error(`Expected a fixture file at ${source}`);
if (prebuilt !== undefined && (values.local !== undefined || values.stale))
  throw new Error(
    "--database pushes a database already built: build it with --local (and --stale) first",
  );

const scale = Number(values.scale ?? 1);
const sized = (option: string | undefined, reference: number): number => {
  const value = option === undefined ? Math.round(reference * scale) : Number(option);
  if (!Number.isInteger(value) || value < 0) throw new Error(`Not a size: ${option}`);
  return value;
};
const size: ReferenceSize = {
  songs: sized(values.songs, REFERENCE_SIZE.songs),
  artists: sized(values.artists, REFERENCE_SIZE.artists),
  albums: sized(values.albums, REFERENCE_SIZE.albums),
  playlists: Math.max(1, sized(values.playlists, REFERENCE_SIZE.playlists)),
  playlistEntries: sized(values.entries, REFERENCE_SIZE.playlistEntries),
  knownVideos: sized(values.videos, REFERENCE_SIZE.knownVideos),
  plays: sized(values.plays, REFERENCE_SIZE.plays),
  follows: values.follows === undefined ? REFERENCE_SIZE.follows : sized(values.follows, 0),
  favorites: sized(values.favorites, REFERENCE_SIZE.favorites),
  ...(values["unplayed-favorites"] === undefined
    ? {}
    : { unplayedFavorites: sized(values["unplayed-favorites"], 0) }),
  ...(values["forgotten-favorites"] === undefined
    ? {}
    : { forgottenFavorites: sized(values["forgotten-favorites"], 0) }),
  ...(values.arrived === undefined ? {} : { arrived: sized(values.arrived, 0) }),
  ...(values.dislikes === undefined ? {} : { dislikes: sized(values.dislikes, 0) }),
  ...(values["playlist-plays"] === undefined
    ? {}
    : { playlistPlays: sized(values["playlist-plays"], 0) }),
  releasesPerFollow:
    values.releases === undefined ? REFERENCE_SIZE.releasesPerFollow : sized(values.releases, 0),
  queue: values.queue === undefined ? REFERENCE_SIZE.queue : sized(values.queue, 0),
  ...(values.duplicates === undefined ? {} : { duplicates: sized(values.duplicates, 0) }),
};

const started = Date.now();
const elapsed = (): string => `${((Date.now() - started) / 1000).toFixed(0)} s`;
const step = (what: string): void => console.log(`[${elapsed()}] ${what}`);

const serialArgs = values.serial === undefined ? [] : ["-s", values.serial];
const adb = (...args: string[]): string =>
  execFileSync("adb", [...serialArgs, ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
  });
/** A root shell command on the device; its output. */
const shell = (command: string): string => adb("shell", command);
const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

const catalogue = referenceCatalogue(size);
const fixture = referenceFixture(catalogue);
// A device seed stages its files in a folder of its own: two sessions seeding at once each
// emptied the shared one under the other's push (#2415).
const ownStaging = values.local === undefined && prebuilt === undefined;
const local = values.local ?? (ownStaging ? mkdtempSync(join(tmpdir(), "wave-seed-")) : "");
if (ownStaging) process.on("exit", () => rmSync(local, { recursive: true, force: true }));
const staged = join(local, SEED_FOLDER);

step(
  `Seeding ${size.songs} songs, ${size.artists} artists, ${size.albums} albums, ` +
    `${size.playlistEntries} playlist entries in ${size.playlists} playlists, ` +
    `${size.knownVideos} known videos, ${size.plays} plays, ${size.follows} followed artists ` +
    `with ${size.releasesPerFollow} releases each, a queue of ${size.queue}`,
);
if (prebuilt === undefined) {
  rmSync(local, { recursive: true, force: true });
  for (const song of catalogue.songs) {
    const file = join(staged, song.file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, mp3File(song));
    utimesSync(file, FILE_TIME_S, FILE_TIME_S);
    if (values.lyrics) {
      const sidecar = join(staged, lrcPath(song.file));
      writeFileSync(sidecar, lrcFile(song));
      utimesSync(sidecar, FILE_TIME_S, FILE_TIME_S);
    }
  }
  step(
    `Wrote ${catalogue.songs.length} files${values.lyrics ? " and their .lrc sidecars" : ""} to ${staged}`,
  );
}

const root = `${MUSIC}/${SEED_FOLDER}`;
/** Each song's size and modified time on the device, read back after the push. */
let facts = (song: SeedSong) => ({
  sizeBytes: mp3File(song).length,
  modifiedAt: FILE_TIME_S * 1000,
});

if (values.local === undefined) {
  const devices = execFileSync("adb", ["devices"], { encoding: "utf8", windowsHide: true })
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.endsWith("\tdevice"));
  if (devices.length === 0) throw new Error("No device: boot the emulator first");
  if (values.serial === undefined && devices.length > 1)
    throw new Error("More than one device: pass --serial");
  if (shell("getprop ro.kernel.qemu").trim() !== "1")
    throw new Error("Not an emulator: the seed replaces Music and Wave's database");
  if (!shell(`pm list packages ${PACKAGE}`).includes(`package:${PACKAGE}`))
    throw new Error(`${PACKAGE} isn't installed: install a build first`);
  adb("root");
  adb("wait-for-device");
  // adbd restarts as root; wait until the shell answers as root.
  for (let tries = 0; shell("id -u").trim() !== "0"; tries += 1) {
    if (tries > 20) throw new Error("adb root didn't take");
    execFileSync("adb", [...serialArgs, "wait-for-device"], { windowsHide: true });
  }
  shell(`am force-stop ${PACKAGE}`);

  if (prebuilt === undefined) {
    step(values["keep-music"] ? `Replacing ${root}` : `Emptying ${MUSIC}`);
    shell(values["keep-music"] ? `rm -rf ${quote(root)}` : `rm -rf ${MUSIC}/* ${MUSIC}/.[!.]*`);
    shell(`mkdir -p ${MUSIC}`);
    adb("push", staged, `${MUSIC}/`);
    step("Pushed the files");
  }

  const onDevice = new Map<string, { sizeBytes: number; modifiedAt: number }>();
  for (const line of shell(`find ${quote(root)} -type f -exec stat -c '%s %Y %n' {} +`).split(
    /\r?\n/,
  )) {
    const match = /^(\d+) (\d+) (.+)$/.exec(line);
    if (match !== null)
      onDevice.set(match[3]!, { sizeBytes: Number(match[1]), modifiedAt: Number(match[2]) * 1000 });
  }
  const missing = catalogue.songs.filter((song) => !onDevice.has(`${root}/${song.file}`));
  if (missing.length > 0)
    throw new Error(`${missing.length} files didn't arrive, e.g. ${missing[0]!.file}`);
  facts = (song) => onDevice.get(`${root}/${song.file}`)!;
}

const stale = values.stale;
const databaseFile = prebuilt ?? join(local, "wave.db");
if (prebuilt === undefined) {
  const database = await buildReferenceDatabase(catalogue, {
    root,
    scanRoot: MUSIC,
    facts: (song) => {
      const held = facts(song);
      return stale ? { ...held, modifiedAt: held.modifiedAt - 60_000 } : held;
    },
    now: Date.now(),
    lyrics: values.lyrics,
  });
  writeFileSync(databaseFile, database);
  step(`Built the database (${(database.length / 1_048_576).toFixed(1)} MB)`);
}

if (values.local === undefined) {
  const owner = shell(`stat -c %u /data/data/${PACKAGE}`).trim();
  if (!/^\d+$/.test(owner)) throw new Error(`Couldn't read ${PACKAGE}'s user: ${owner}`);
  // Nothing of the app's earlier state stays (caches, settings, mixes): only the seed.
  shell(`pm clear ${PACKAGE}`);
  shell(`mkdir -p ${DATABASE}`);
  for (const [source, target] of seedDatabases(DATABASE, databaseFile, values.settings))
    adb("push", source, target);
  // The welcome tour isn't measured: answered, no card opens over a run's first screen (#1649).
  shell(
    seedAnsweredTour({
      pkg: PACKAGE,
      fullGlass: prebuilt !== undefined,
      qaTabs: values["qa-tabs"],
      normalizeOff: values["normalize-off"],
      ...(favoritesSort === undefined ? {} : { favoritesSort }),
      ...(values["home-first"] === undefined ? {} : { homeFirst: values["home-first"].split(",") }),
      ...(values["smart-shown"] === undefined
        ? {}
        : { smartShown: values["smart-shown"].split(",") }),
    }),
  );
  shell(seedOwnership({ pkg: PACKAGE, owner }));
  shell(`appops set ${PACKAGE} MANAGE_EXTERNAL_STORAGE allow`);
  shell(`pm grant ${PACKAGE} android.permission.POST_NOTIFICATIONS 2>/dev/null; true`);
  step("Pushed the database");
  if (!values["no-launch"]) {
    shell(`monkey -p ${PACKAGE} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
    step("Launched Wave");
  }
}

console.log(
  `Done in ${elapsed()}. perf.ts fixture: --artist ${quote(fixture.artist)} --playlist ${quote(fixture.playlist)}` +
    (stale ? " (stale: the scan at launch reads every file again)" : ""),
);
