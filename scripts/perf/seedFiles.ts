// The seed's audio files: tiny MP3s that tag readers take for whole songs (`seed.ts`).
//
// Each is an ID3v2.3 tag and a few silent MPEG-1 Layer III frames. The first
// frame holds a Xing header claiming the song's frame count, which is where
// the tag reader takes the length from, so a 4-minute song is about 1 KB. An audible song
// (the saved queue's) holds every frame instead, about 1 MB for 4 minutes, so it plays through.

import { FIRST_RUN_TOUR_CARDS } from "../../packages/core/src/firstRun.ts";
import {
  HOME_ARRANGEMENT_SETTING,
  parseHomeArrangement,
  storedHomeArrangement,
  storedHomeSectionId,
  type HomeSectionId,
} from "../../packages/core/src/homeSections.ts";
import { SMART_PLAYLISTS_SHOWN_SETTING } from "../../packages/core/src/smartPlaylistsShown.ts";

/** The tags a seed file holds and the frames its audio claims. */
export interface SeedFileTags {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly genre: string;
  readonly year: number;
  readonly trackNumber: number;
  readonly frames: number;
  /** Every frame is in the file, not only a few. */
  readonly audible?: boolean;
}

const FRAME_SAMPLES = 1_152;
const SAMPLE_RATE = 44_100;
/** MPEG-1 Layer III, 32 kbps, 44.1 kHz, no padding, mono, no CRC: 104 bytes a frame. */
const FRAME_HEADER = [0xff, 0xfb, 0x10, 0xc0] as const;
const FRAME_BYTES = Math.floor((144 * 32_000) / SAMPLE_RATE);
/** The header and a mono frame's side information come before the Xing header. */
const XING_AT = 4 + 17;
const SILENT_FRAMES = 8;

/** How long [frames] frames play, as the tag reader works it out (and the seed's database says). */
export const mp3DurationMs = (frames: number): number =>
  Math.round(((frames * FRAME_SAMPLES) / SAMPLE_RATE) * 1000);

const latin1 = (text: string): number[] => {
  const bytes = [...text].map((char) => char.charCodeAt(0));
  if (bytes.some((byte) => byte > 0xff)) throw new Error(`Not ISO-8859-1: ${text}`);
  return bytes;
};

const textFrame = (id: string, text: string): number[] => {
  const body = [0, ...latin1(text)];
  const size = body.length;
  return [
    ...latin1(id),
    size >>> 24,
    (size >>> 16) & 0xff,
    (size >>> 8) & 0xff,
    size & 0xff,
    0,
    0,
    ...body,
  ];
};

const id3 = (tags: SeedFileTags): number[] => {
  const frames = [
    textFrame("TIT2", tags.title),
    textFrame("TPE1", tags.artist),
    textFrame("TPE2", tags.artist),
    textFrame("TALB", tags.album),
    textFrame("TCON", tags.genre),
    textFrame("TYER", String(tags.year)),
    textFrame("TRCK", String(tags.trackNumber)),
  ].flat();
  const size = frames.length;
  // The tag's size is syncsafe: 7 bits a byte.
  const syncsafe = [(size >>> 21) & 0x7f, (size >>> 14) & 0x7f, (size >>> 7) & 0x7f, size & 0x7f];
  return [...latin1("ID3"), 3, 0, 0, ...syncsafe, ...frames];
};

/** Lines of synced lyrics each seeded song gets (`seed.ts --lyrics`): a full song's, about 2 KB. */
const LRC_LINES = 48;
const LRC_WORDS = [
  "love",
  "night",
  "light",
  "heart",
  "fire",
  "dream",
  "rain",
  "home",
  "road",
  "time",
  "falling",
  "running",
  "golden",
  "silver",
  "river",
  "ocean",
  "summer",
  "winter",
  "away",
  "again",
  "never",
  "always",
  "baby",
  "wild",
  "slow",
  "burning",
  "shadow",
  "morning",
  "dance",
  "sky",
  "hold",
  "close",
  "far",
  "alone",
  "together",
  "forever",
  "tonight",
  "waiting",
  "calling",
  "song",
];

/** The sidecar `.lrc` beside a seed file: the lyrics reader's name for it. */
export const lrcPath = (file: string): string => file.replace(/\.mp3$/, ".lrc");

const lrcStamp = (timeMs: number): string => {
  const minutes = Math.floor(timeMs / 60_000);
  const seconds = (timeMs % 60_000) / 1000;
  return `[${String(minutes).padStart(2, "0")}:${seconds.toFixed(2).padStart(5, "0")}]`;
};

/**
 * Synced lyrics for [song], the same every run: [LRC_LINES] lines of four to eight words, spread
 * from 10 s to 10 s before its end, so the lyrics Search index has a real song's worth to read.
 */
export const lrcFile = (song: { readonly file: string; readonly durationMs: number }): string => {
  let state = 1;
  for (const char of song.file) state = (Math.imul(state, 31) + char.charCodeAt(0)) >>> 0 || 1;
  // xorshift32: words that vary from line to line.
  const next = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state;
  };
  const stepMs = Math.floor((song.durationMs - 20_000) / LRC_LINES);
  return Array.from({ length: LRC_LINES }, (_, line) => {
    const words = Array.from(
      { length: 4 + (next() % 5) },
      () => LRC_WORDS[next() % LRC_WORDS.length]!,
    );
    return `${lrcStamp(10_000 + line * stepMs)}${words.join(" ")}`;
  }).join("\n");
};

/** The bytes of an MP3 holding [tags], [tags.frames] frames long. */
export const mp3File = (tags: SeedFileTags): Uint8Array => {
  const tag = id3(tags);
  const audioFrames = tags.audible === true ? Math.max(1, tags.frames) : 1 + SILENT_FRAMES;
  const bytes = new Uint8Array(tag.length + audioFrames * FRAME_BYTES);
  bytes.set(tag, 0);
  for (let frame = 0; frame < audioFrames; frame += 1)
    bytes.set(FRAME_HEADER, tag.length + frame * FRAME_BYTES);
  const xing = tag.length + XING_AT;
  bytes.set(latin1("Xing"), xing);
  const view = new DataView(bytes.buffer, xing + 4, 12);
  view.setUint32(0, 0x3); // the frames and bytes fields follow
  view.setUint32(4, tags.frames);
  view.setUint32(8, audioFrames * FRAME_BYTES);
  return bytes;
};

/**
 * The root shell command that hands the seeded database to [pkg]'s user [owner] and labels it as
 * the app's own data. `restorecon` alone left a reinstalled app's database with the previous
 * install's SELinux categories, so the app couldn't open it (#1535); the app's data directory,
 * which Android made for this install, carries the right ones.
 */
export const seedOwnership = ({ pkg, owner }: { pkg: string; owner: string }): string => {
  const data = `/data/data/${pkg}`;
  const files = `${data}/files`;
  const database = `${files}/SQLite`;
  const store = `${database}/${KEY_VALUE_STORE}`;
  return (
    `chown ${owner}:${owner} ${files} ${database} ${database}/wave.db ${store} && chmod 771 ${files}` +
    ` && chmod 600 ${database}/wave.db ${store} && restorecon -R ${files}` +
    ` && chcon -R "$(stat -c %C ${data})" ${files}`
  );
};

/** expo-sqlite's key-value store (`expo-sqlite/kv-store`), where Wave keeps its settings. */
const KEY_VALUE_STORE = "ExpoSQLiteStorage";

/** Database files to push before the tour is answered and both files are assigned to the app. */
export const seedDatabases = (
  directory: string,
  library: string,
  settings?: string,
): [string, string][] => {
  const files: [string, string][] = [[library, `${directory}/wave.db`]];
  if (settings !== undefined) files.push([settings, `${directory}/${KEY_VALUE_STORE}`]);
  return files;
};

/**
 * The welcome tour, answered: the account invitation and each tour card (`firstRun.*`, as
 * `src/sync/signInInvitation.tsx` keeps them). The seed opens Wave with all-files access, which Wave
 * takes for a phone that used it before the tour, so it owes that phone the Open song links card
 * (`dueOnUpdate`). A snapshot keeps it owed on every run, and the card opened over Home before a
 * lane's first tap, which closed it instead of switching tabs (#1649).
 */
export const answeredTourSql =
  "CREATE TABLE IF NOT EXISTS storage (key TEXT PRIMARY KEY NOT NULL, value TEXT);" +
  " INSERT OR REPLACE INTO storage (key, value) VALUES " +
  ["signInInvitation", ...FIRST_RUN_TOUR_CARDS]
    .map((key) => `('firstRun.${key}', 'done')`)
    .join(", ") +
  ";";

/** The root shell command that writes [answeredTourSql] into [pkg]'s key-value store. */
/**
 * Favorites' sorts a seed can save (`--favorites-sort`), as Core's `writeSongSort` writes them
 * under `settings.songSort.favorites`. A build that doesn't offer one reads its default instead.
 */
export const FAVORITES_SORTS = {
  "date-favorited": { key: "starred", descending: true },
  "last-played-oldest": { key: "lastPlayed", descending: false },
  "last-played-newest": { key: "lastPlayed", descending: true },
} as const;
export type FavoritesSort = keyof typeof FAVORITES_SORTS;

export const isFavoritesSort = (name: string): name is FavoritesSort =>
  Object.hasOwn(FAVORITES_SORTS, name);

/**
 * [sort]'s value as an SQL expression: the shell command is double-quoted, so the JSON's quotes
 * are spelled out with `char(34)`.
 */
const favoritesSortSql = (sort: FavoritesSort): string => jsonSql(FAVORITES_SORTS[sort]);

/** [value]'s JSON as an SQL expression, its quotes spelled out (see `favoritesSortSql`). */
const jsonSql = (value: unknown): string =>
  `replace('${JSON.stringify(value).replaceAll('"', "~")}', '~', char(34))`;

/** An SQL statement saving [value]'s JSON under [key] in the key-value store. */
const settingSql = (key: string, value: unknown): string =>
  ` INSERT OR REPLACE INTO storage (key,value) VALUES ('${key}',${jsonSql(value)});`;

/**
 * Home's arrangement with [first] at its top, the rest in the default order (`--home-first`), as
 * Edit Home would save it. A build that doesn't know a section leaves it out.
 */
const homeFirstSql = (first: readonly string[]): string => {
  const ids = first.map((id) => {
    const known = storedHomeSectionId(id);
    if (known === null) throw new Error(`--home-first: no Home section ${id}`);
    return known;
  });
  const rest = parseHomeArrangement(null).sections.filter((id) => !ids.includes(id));
  const sections: HomeSectionId[] = [...ids, ...rest];
  const stored = storedHomeArrangement({ sections, discoverRows: [] });
  return stored === null ? "" : settingSql(HOME_ARRANGEMENT_SETTING, JSON.parse(stored));
};

export const seedAnsweredTour = ({
  pkg,
  fullGlass,
  qaTabs,
  favoritesSort,
  homeFirst,
  smartShown,
  normalizeOff,
}: {
  pkg: string;
  fullGlass?: boolean;
  qaTabs?: boolean;
  favoritesSort?: FavoritesSort;
  /** Home's sections to put first (`--home-first`), so a run's taps find them on screen. */
  homeFirst?: readonly string[];
  /** Smart playlists to show in Playlists (`--smart-shown`), by id in that order. */
  smartShown?: readonly string[];
  /**
   * Normalize Volume off (#2436): its loudness meter keeps a core busy on the seed's files, and an
   * A/B arm whose Wave never idles has nothing to compare (docs/agents/emulator-checks.md).
   */
  normalizeOff?: boolean;
}): string => {
  // A weak verdict can otherwise change the effects between scenarios on the same install.
  const effects = fullGlass
    ? " INSERT OR REPLACE INTO storage (key,value) VALUES ('wave.phoneEffects.fullGlass','on');"
    : "";
  const tabs = qaTabs
    ? " INSERT OR REPLACE INTO storage (key,value) VALUES ('settings.tabBar','index,library,playlists,artists,search');"
    : "";
  const sort =
    favoritesSort === undefined
      ? ""
      : ` INSERT OR REPLACE INTO storage (key,value) VALUES ('settings.songSort.favorites',${favoritesSortSql(favoritesSort)});`;
  const home = homeFirst === undefined ? "" : homeFirstSql(homeFirst);
  const shown =
    smartShown === undefined ? "" : settingSql(SMART_PLAYLISTS_SHOWN_SETTING, smartShown);
  const normalize = normalizeOff
    ? " INSERT OR REPLACE INTO storage (key,value) VALUES ('settings.normalizeVolume','off');"
    : "";
  return `sqlite3 /data/data/${pkg}/files/SQLite/${KEY_VALUE_STORE} "${answeredTourSql}${effects}${tabs}${sort}${home}${shown}${normalize}"`;
};
