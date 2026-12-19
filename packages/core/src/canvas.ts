/**
 * The canvas's decisions (`docs/canvas.md`): which variant a URL asks for,
 * each phone's frame, the scenario registry, and which row a scenario opens
 * on. The canvas's web stand-ins only glue these to the browser. The fake
 * player's list uses `applyPlayerSync` from `playerSync.ts`.
 */

export type CanvasLang = "en" | "pt-BR";
export type CanvasTheme = "light" | "dark";
export type CanvasDeviceName = "s24plus" | "xiaomi";
export type CanvasDb = "snapshot" | "empty";
export type CanvasHold = "reads";

/** The variants a canvas URL asks for, read once at boot. */
export interface CanvasParams {
  /** The scenario to run on top of the route, or null for the route alone. */
  readonly state: string | null;
  readonly lang: CanvasLang;
  readonly theme: CanvasTheme;
  readonly fontScale: number;
  readonly device: CanvasDeviceName;
  /** `empty` is a freshly migrated database: a first run. */
  readonly db: CanvasDb;
  /** `reads`: database reads never answer, to show loading states. */
  readonly hold: CanvasHold | null;
}

/** A parameter the canvas can't use: the frame shows it rather than falling back. */
export interface CanvasParamError {
  readonly parameter: string;
  /** The value given; a repeated parameter's values joined with ", ". */
  readonly value: string;
  /** What the parameter takes. */
  readonly expected: readonly string[];
}

export type CanvasParamsResult =
  | { readonly ok: true; readonly params: CanvasParams }
  | { readonly ok: false; readonly error: CanvasParamError };

const LANGS: readonly CanvasLang[] = ["en", "pt-BR"];
const THEMES: readonly CanvasTheme[] = ["light", "dark"];
const DEVICES: readonly CanvasDeviceName[] = ["s24plus", "xiaomi"];
const DBS: readonly CanvasDb[] = ["snapshot", "empty"];
const HOLDS: readonly CanvasHold[] = ["reads"];

const FONT_SCALE_MIN = 0.85;
const FONT_SCALE_MAX = 2;

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const decode = (part: string): string => {
  const text = part.replace(/\+/g, " ");
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Each parameter's values and where it first appears, in the order the query gives them. */
const readQuery = (search: string): Map<string, { at: number; values: string[] }> => {
  const query = new Map<string, { at: number; values: string[] }>();
  const text = search.startsWith("?") ? search.slice(1) : search;
  text.split("&").forEach((pair, at) => {
    if (pair === "") return;
    const split = pair.indexOf("=");
    const name = decode(split < 0 ? pair : pair.slice(0, split));
    const value = split < 0 ? "" : decode(pair.slice(split + 1));
    const entry = query.get(name);
    if (entry === undefined) query.set(name, { at, values: [value] });
    else entry.values.push(value);
  });
  return query;
};

/**
 * The variants [search] (a URL's query, with or without its `?`) asks for,
 * with the defaults for what it leaves out, or the first parameter in the
 * query it gets wrong. Parameters the canvas doesn't own belong to the route
 * and are left alone.
 */
export const canvasParams = (search: string): CanvasParamsResult => {
  const query = readQuery(search);
  const errors: { at: number; error: CanvasParamError }[] = [];
  const fail = (parameter: string, value: string, expected: readonly string[]): undefined => {
    errors.push({ at: query.get(parameter)?.at ?? 0, error: { parameter, value, expected } });
    return undefined;
  };
  const one = (parameter: string): string | undefined => {
    const values = query.get(parameter)?.values;
    if (values === undefined) return undefined;
    if (values.length > 1) return fail(parameter, values.join(", "), ["one value"]);
    return values[0];
  };
  const choice = <T extends string>(parameter: string, allowed: readonly T[]): T | undefined => {
    const value = one(parameter);
    if (value === undefined) return undefined;
    return allowed.find((option) => option === value) ?? fail(parameter, value, allowed);
  };
  const scenario = (): string | undefined => {
    const value = one("state");
    if (value === undefined || KEBAB.test(value)) return value;
    return fail("state", value, ["a scenario's name"]);
  };
  const scale = (): number | undefined => {
    const value = one("fontScale");
    if (value === undefined) return undefined;
    const number = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
    if (number >= FONT_SCALE_MIN && number <= FONT_SCALE_MAX) return number;
    return fail("fontScale", value, [`${FONT_SCALE_MIN} to ${FONT_SCALE_MAX}`]);
  };
  const params: CanvasParams = {
    state: scenario() ?? null,
    lang: choice("lang", LANGS) ?? "pt-BR",
    theme: choice("theme", THEMES) ?? "dark",
    fontScale: scale() ?? 1,
    device: choice("device", DEVICES) ?? "s24plus",
    db: choice("db", DBS) ?? "snapshot",
    hold: choice("hold", HOLDS) ?? null,
  };
  const first = errors.reduce<(typeof errors)[number] | undefined>(
    (pick, next) => (pick === undefined || next.at < pick.at ? next : pick),
    undefined,
  );
  return first === undefined ? { ok: true, params } : { ok: false, error: first.error };
};

/** A phone's frame: its size in dp and its simulated safe-area insets in dp. */
export interface CanvasDevice {
  readonly name: CanvasDeviceName;
  readonly width: number;
  readonly height: number;
  /** Physical pixels per dp (`wm density` / 160). */
  readonly pixelRatio: number;
  /** `top` is the status bar, `bottom` the gesture bar. */
  readonly insets: { readonly top: number; readonly bottom: number };
}

/*
 * PROVISIONAL. Neither phone was attached when these were written (#1720), so
 * the values come from the phones' published specs at their default display
 * size and Android's usual bar heights. Re-measure each phone and replace
 * them, noting the date and the commands' output here:
 *   adb shell wm size          (physical px)
 *   adb shell wm density       (dpi; dp = px * 160 / dpi)
 *   adb shell dumpsys window | grep -E "statusBars|navigationBars"  (insets, px)
 *
 * s24plus: Galaxy S24+ at its default FHD+ resolution, 1080x2340 px at 450 dpi
 *   (2.8125 px per dp) = 384x832 dp; status bar about 36 dp, gesture bar 16 dp.
 * xiaomi: Xiaomi 25118PC98G (`kunzite`), assumed an HD+ 720x1600 px panel at
 *   320 dpi (2 px per dp) = 360x800 dp; status bar about 32 dp, gesture bar
 *   16 dp. Its panel wasn't confirmed from a published spec.
 */
const DEVICE_FRAMES: Readonly<Record<CanvasDeviceName, CanvasDevice>> = {
  s24plus: {
    name: "s24plus",
    width: 384,
    height: 832,
    pixelRatio: 2.8125,
    insets: { top: 36, bottom: 16 },
  },
  xiaomi: {
    name: "xiaomi",
    width: 360,
    height: 800,
    pixelRatio: 2,
    insets: { top: 32, bottom: 16 },
  },
};

/** [name]'s frame size and insets. */
export const canvasDevice = (name: CanvasDeviceName): CanvasDevice => DEVICE_FRAMES[name];

/** What the registry needs of a scenario; the app's entries add their target and `open`. */
export interface CanvasScenarioEntry {
  /** Opt into a freshly migrated Library for a first-run screen. */
  readonly db?: "empty";
  /** kebab-case, unique: the URL's `state`. */
  readonly name: string;
  /** The expo-router route it opens on, starting with "/". */
  readonly route: string;
  /** One line on what it shows. */
  readonly shows: string;
}

/** What a canvas page outside the app (the gallery, the smoke) needs to lay out its frames. */
export interface CanvasManifest {
  readonly scenarios: readonly CanvasScenarioEntry[];
  readonly devices: Readonly<Record<CanvasDeviceName, CanvasDevice>>;
  /** The variants a URL without them gets. */
  readonly defaults: Omit<CanvasParams, "state" | "hold">;
}

/**
 * The registry's [entries] and the canvas's devices and default variants, as
 * plain data: the boot publishes it so pages outside the app read the compiled
 * registry rather than a second list.
 */
export const canvasManifest = (entries: readonly CanvasScenarioEntry[]): CanvasManifest => {
  const defaults = canvasParams("");
  if (!defaults.ok) throw new Error("A bare canvas URL must parse.");
  const { lang, theme, fontScale, device, db } = defaults.params;
  return {
    scenarios: entries.map(({ name, route, shows, db }) => ({
      name,
      route,
      shows,
      ...(db && { db }),
    })),
    devices: { s24plus: canvasDevice("s24plus"), xiaomi: canvasDevice("xiaomi") },
    defaults: { lang, theme, fontScale, device, db },
  };
};

export interface CanvasScenarioError {
  readonly name: string;
  readonly problem: "duplicate" | "name" | "route" | "shows";
}

export type CanvasScenarios<E extends CanvasScenarioEntry> =
  | { readonly ok: true; readonly find: (name: string) => E | null }
  | { readonly ok: false; readonly errors: readonly CanvasScenarioError[] };

/**
 * The registry, once every entry has a unique kebab-case name, a route and a
 * line on what it shows; otherwise every problem, in the entries' order (a
 * duplicate is reported once, at its second entry).
 */
export const canvasScenarios = <E extends CanvasScenarioEntry>(
  entries: readonly E[],
): CanvasScenarios<E> => {
  const errors: CanvasScenarioError[] = [];
  const byName = new Map<string, E>();
  const duplicates = new Set<string>();
  for (const entry of entries) {
    const { name } = entry;
    if (byName.has(name)) {
      if (!duplicates.has(name)) errors.push({ name, problem: "duplicate" });
      duplicates.add(name);
      continue;
    }
    byName.set(name, entry);
    if (!KEBAB.test(name)) errors.push({ name, problem: "name" });
    if (!entry.route.startsWith("/")) errors.push({ name, problem: "route" });
    if (entry.shows.trim() === "") errors.push({ name, problem: "shows" });
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, find: (name) => byName.get(name) ?? null };
};

/** A song as the canvas reads it from the database. */
export interface CanvasSongRow {
  readonly kind: "song";
  readonly id: string;
  readonly title: string;
  /** The fake player's current song. */
  readonly playing: boolean;
  /** Its file is gone. */
  readonly missing: boolean;
  readonly favorite: boolean;
  /** Nonempty lyrics kept in the snapshot's search index. */
  readonly hasLyrics?: boolean;
}

/** An album, playlist or artist as the canvas reads it from the database. */
export interface CanvasGroupRow {
  readonly kind: "album" | "playlist" | "artist";
  readonly id: string;
  readonly title: string;
  readonly songCount: number;
}

export type CanvasRow = CanvasSongRow | CanvasGroupRow;

/** A scenario's target, given as a rule over the database. */
export type CanvasTargetRule =
  /** Any Library song, including one with no file on this device. */
  | "song"
  | "lyrics-song"
  /** Not playing, not missing, not a favorite, with a short title. */
  | "plain-song"
  /** The song with the longest title that isn't missing. */
  | "longest-title-song"
  | "playing-song"
  | "favorite-song"
  /** The album, playlist or artist with the most songs. */
  | "album"
  | "playlist"
  | "artist";

/** A title this long or shorter reads in full on a row. */
const SHORT_TITLE = 24;

/** Orders rows by [score] (higher first), then by id, so the pick never depends on row order. */
const best = <R extends CanvasRow>(rows: readonly R[], score: (row: R) => number): R | null => {
  let pick: R | null = null;
  for (const row of rows) {
    if (pick === null) {
      pick = row;
      continue;
    }
    const diff = score(row) - score(pick);
    if (diff > 0 || (diff === 0 && row.id < pick.id)) pick = row;
  }
  return pick;
};

const songs = (rows: readonly CanvasRow[]): CanvasSongRow[] =>
  rows.filter((row): row is CanvasSongRow => row.kind === "song");

const groups = (rows: readonly CanvasRow[], kind: CanvasGroupRow["kind"]): CanvasGroupRow[] =>
  rows.filter((row): row is CanvasGroupRow => row.kind === kind);

/** The row [rule] picks among [rows], or null when none fits. */
export const canvasTarget = (
  rule: CanvasTargetRule,
  rows: readonly CanvasRow[],
): CanvasRow | null => {
  switch (rule) {
    case "song":
      return best(songs(rows), () => 0);
    case "lyrics-song":
      return best(
        songs(rows).filter((row) => row.hasLyrics === true),
        () => 0,
      );
    case "plain-song":
      return best(
        songs(rows).filter(
          (row) => !row.playing && !row.missing && !row.favorite && row.title.length <= SHORT_TITLE,
        ),
        () => 0,
      );
    case "longest-title-song":
      return best(
        songs(rows).filter((row) => !row.missing),
        (row) => row.title.length,
      );
    case "playing-song":
      return best(
        songs(rows).filter((row) => row.playing),
        () => 0,
      );
    case "favorite-song":
      return best(
        songs(rows).filter((row) => row.favorite),
        () => 0,
      );
    case "album":
    case "playlist":
    case "artist":
      return best(groups(rows, rule), (row) => row.songCount);
  }
};
