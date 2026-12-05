import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  canvasDevice,
  canvasManifest,
  canvasParams,
  canvasScenarios,
  canvasTarget,
} from "./index.ts";
import type { CanvasParams, CanvasRow, CanvasSongRow, CanvasTargetRule } from "./index.ts";

const params = (search: string): CanvasParams => {
  const result = canvasParams(search);
  assert.ok(result.ok, `expected ${search} to be valid`);
  return result.params;
};

const error = (search: string) => {
  const result = canvasParams(search);
  assert.ok(!result.ok, `expected ${search} to be an error`);
  return result.error;
};

describe("canvasParams", () => {
  test("gives the defaults for an empty query", () => {
    const defaults: CanvasParams = {
      state: null,
      lang: "pt-BR",
      theme: "dark",
      fontScale: 1,
      device: "s24plus",
      db: "snapshot",
      hold: null,
    };
    assert.deepEqual(params(""), defaults);
    assert.deepEqual(params("?"), defaults);
  });

  test("reads a query with or without its leading ?", () => {
    assert.equal(params("?lang=en").lang, "en");
    assert.equal(params("lang=en").lang, "en");
  });

  test("reads each valid value", () => {
    assert.equal(params("?state=song-card-open").state, "song-card-open");
    assert.equal(params("?lang=en").lang, "en");
    assert.equal(params("?lang=pt-BR").lang, "pt-BR");
    assert.equal(params("?theme=light").theme, "light");
    assert.equal(params("?theme=dark").theme, "dark");
    assert.equal(params("?fontScale=0.85").fontScale, 0.85);
    assert.equal(params("?fontScale=1.3").fontScale, 1.3);
    assert.equal(params("?fontScale=2").fontScale, 2);
    assert.equal(params("?device=s24plus").device, "s24plus");
    assert.equal(params("?device=xiaomi").device, "xiaomi");
    assert.equal(params("?db=snapshot").db, "snapshot");
    assert.equal(params("?db=empty").db, "empty");
    assert.equal(params("?hold=reads").hold, "reads");
  });

  test("reads several parameters together, decoding them", () => {
    assert.deepEqual(params("?lang=pt%2DBR&theme=light&fontScale=1.5&device=xiaomi&db=empty"), {
      state: null,
      lang: "pt-BR",
      theme: "light",
      fontScale: 1.5,
      device: "xiaomi",
      db: "empty",
      hold: null,
    });
  });

  test("leaves parameters it doesn't own to the route", () => {
    assert.equal(params("?id=42&lang=en").lang, "en");
  });

  test("names the parameter and value of an unknown value", () => {
    assert.deepEqual(error("?lang=fr"), {
      parameter: "lang",
      value: "fr",
      expected: ["en", "pt-BR"],
    });
    assert.deepEqual(error("?theme=sepia"), {
      parameter: "theme",
      value: "sepia",
      expected: ["light", "dark"],
    });
    assert.deepEqual(error("?device=pixel"), {
      parameter: "device",
      value: "pixel",
      expected: ["s24plus", "xiaomi"],
    });
    assert.deepEqual(error("?db=full"), {
      parameter: "db",
      value: "full",
      expected: ["snapshot", "empty"],
    });
    assert.deepEqual(error("?hold=writes"), {
      parameter: "hold",
      value: "writes",
      expected: ["reads"],
    });
  });

  test("refuses a font scale outside 0.85 to 2, or not a number", () => {
    for (const value of ["0.8", "2.1", "big", "", "1e9", "NaN", "Infinity"]) {
      assert.deepEqual(error(`?fontScale=${value}`), {
        parameter: "fontScale",
        value,
        expected: ["0.85 to 2"],
      });
    }
  });

  test("refuses an empty value or a state name that isn't kebab-case", () => {
    assert.equal(error("?lang=").parameter, "lang");
    assert.equal(error("?state=").parameter, "state");
    assert.equal(error("?state=Song_Card").parameter, "state");
  });

  test("refuses a parameter given twice", () => {
    assert.deepEqual(error("?theme=light&theme=dark"), {
      parameter: "theme",
      value: "light, dark",
      expected: ["one value"],
    });
  });

  test("reports the first error in the query", () => {
    assert.equal(error("?theme=x&lang=y").parameter, "theme");
  });
});

describe("canvasDevice", () => {
  test("gives each phone's frame in dp and its insets", () => {
    for (const name of ["s24plus", "xiaomi"] as const) {
      const device = canvasDevice(name);
      assert.equal(device.name, name);
      assert.ok(device.width > 300 && device.width < 500, `${name} width`);
      assert.ok(device.height > device.width, `${name} is portrait`);
      assert.ok(device.insets.top > 0, `${name} has a status bar`);
      assert.ok(device.insets.bottom > 0, `${name} has a gesture bar`);
      assert.ok(device.pixelRatio >= 2, `${name} pixel ratio`);
    }
  });

  test("gives the S24+ at its default display size", () => {
    const device = canvasDevice("s24plus");
    assert.equal(device.width, 384);
    assert.equal(device.height, 832);
  });

  test("tells the two phones apart", () => {
    assert.notDeepEqual(canvasDevice("s24plus"), canvasDevice("xiaomi"));
  });
});

describe("canvasScenarios", () => {
  const entry = (name: string, extra: Partial<{ route: string; shows: string }> = {}) => ({
    name,
    route: "/library/songs",
    shows: "A song's card open over its row",
    ...extra,
  });

  test("finds an entry by name, keeping the entry as given", () => {
    const open = { ...entry("song-card-open"), open: () => undefined };
    const registry = canvasScenarios([open, entry("album-card-open")]);
    assert.ok(registry.ok);
    assert.equal(registry.find("song-card-open"), open);
    assert.equal(registry.find("album-card-open")?.name, "album-card-open");
    assert.equal(registry.find("nothing-here"), null);
  });

  test("accepts an empty registry", () => {
    const registry = canvasScenarios([]);
    assert.ok(registry.ok);
    assert.equal(registry.find("song-card-open"), null);
  });

  test("lists every problem: duplicate names, bad names, missing routes and lines", () => {
    const registry = canvasScenarios([
      entry("song-card-open"),
      entry("song-card-open"),
      entry("SongCard"),
      entry("-lead"),
      entry("trail-"),
      entry("double--dash"),
      entry("no-route", { route: "" }),
      entry("relative-route", { route: "library" }),
      entry("no-line", { shows: "  " }),
    ]);
    assert.ok(!registry.ok);
    assert.deepEqual(registry.errors, [
      { name: "song-card-open", problem: "duplicate" },
      { name: "SongCard", problem: "name" },
      { name: "-lead", problem: "name" },
      { name: "trail-", problem: "name" },
      { name: "double--dash", problem: "name" },
      { name: "no-route", problem: "route" },
      { name: "relative-route", problem: "route" },
      { name: "no-line", problem: "shows" },
    ]);
  });

  test("accepts digits in a name", () => {
    assert.ok(canvasScenarios([entry("kind-cards-2")]).ok);
  });
});

describe("canvasManifest", () => {
  test("lists each scenario's name, route and line, dropping what only the app runs", () => {
    // The app's entries carry more than Core reads, such as the opener.
    const withOpener = {
      name: "song-card-open",
      route: "/library/songs",
      shows: "A song's card.",
      open: () => undefined,
    };
    const manifest = canvasManifest([
      withOpener,
      { name: "search", route: "/search", shows: "Search." },
    ]);
    assert.deepEqual(manifest.scenarios, [
      { name: "song-card-open", route: "/library/songs", shows: "A song's card." },
      { name: "search", route: "/search", shows: "Search." },
    ]);
  });

  test("gives every phone's frame and the variants a bare URL gets", () => {
    const manifest = canvasManifest([]);
    assert.deepEqual(manifest.devices, {
      s24plus: canvasDevice("s24plus"),
      xiaomi: canvasDevice("xiaomi"),
    });
    assert.deepEqual(manifest.defaults, {
      lang: "pt-BR",
      theme: "dark",
      fontScale: 1,
      device: "s24plus",
      db: "snapshot",
    });
  });

  test("survives JSON, as the boot publishes it", () => {
    const manifest = canvasManifest([{ name: "search", route: "/search", shows: "Search." }]);
    assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifest);
  });
});

describe("canvasTarget", () => {
  const song = (
    id: string,
    title: string,
    flags: Partial<{
      playing: boolean;
      missing: boolean;
      favorite: boolean;
      hasLyrics: boolean;
    }> = {},
  ): CanvasSongRow => ({
    kind: "song",
    id,
    title,
    playing: false,
    missing: false,
    favorite: false,
    ...flags,
  });
  const group = (
    kind: "album" | "playlist" | "artist" | "genre",
    id: string,
    songCount: number,
  ): CanvasRow => ({ kind, id, title: `${kind} ${id}`, songCount });

  const rules: CanvasTargetRule[] = [
    "song",
    "lyrics-song",
    "plain-song",
    "longest-title-song",
    "playing-song",
    "favorite-song",
    "album",
    "playlist",
    "artist",
    "genre",
  ];

  test("returns null on empty rows, for every rule", () => {
    for (const rule of rules) assert.equal(canvasTarget(rule, []), null, rule);
  });

  test("the plain song is not playing, not missing, not a favorite, with a short title", () => {
    const rows = [
      song("1", "Playing", { playing: true }),
      song("2", "Missing", { missing: true }),
      song("3", "Favorite", { favorite: true }),
      song("4", "A title far too long to read as a plain row in a list"),
      song("5", "Blue"),
    ];
    assert.equal(canvasTarget("plain-song", rows)?.id, "5");
  });

  test("returns null when no row fits the rule", () => {
    const rows = [song("1", "Playing", { playing: true }), group("album", "a", 3)];
    assert.equal(canvasTarget("plain-song", rows), null);
    assert.equal(canvasTarget("favorite-song", rows), null);
    assert.equal(canvasTarget("playlist", rows), null);
  });

  test("picks the song with the longest title that isn't missing", () => {
    const rows = [
      song("1", "Short"),
      song("2", "The very longest title of them all, missing", { missing: true }),
      song("3", "A much longer title than the rest"),
      song("4", "Medium title"),
    ];
    assert.equal(canvasTarget("longest-title-song", rows)?.id, "3");
  });

  test("picks the playing song and a favorite one", () => {
    const rows = [
      song("1", "A"),
      song("2", "B", { playing: true }),
      song("3", "C", { favorite: true }),
    ];
    assert.equal(canvasTarget("playing-song", rows)?.id, "2");
    assert.equal(canvasTarget("favorite-song", rows)?.id, "3");
  });

  test("screen targets include missing songs, and lyrics targets require indexed lyrics", () => {
    const rows: CanvasRow[] = [
      song("1", "Missing", { missing: true }),
      song("2", "Lyrics", { missing: true, hasLyrics: true }),
    ];
    assert.equal(canvasTarget("song", rows)?.id, "1");
    assert.equal(canvasTarget("lyrics-song", rows)?.id, "2");
    assert.equal(canvasTarget("lyrics-song", [song("1", "No lyrics")]), null);
    assert.equal(canvasTarget("song", []), null);
  });

  test("picks the album, playlist, artist or genre with the most songs", () => {
    const rows = [
      group("album", "a", 3),
      group("album", "b", 12),
      group("playlist", "p", 1),
      group("playlist", "q", 40),
      group("artist", "x", 7),
      group("artist", "y", 2),
      group("genre", "g", 9),
      group("genre", "h", 30),
      song("1", "Blue"),
    ];
    assert.equal(canvasTarget("album", rows)?.id, "b");
    assert.equal(canvasTarget("playlist", rows)?.id, "q");
    assert.equal(canvasTarget("artist", rows)?.id, "x");
    assert.equal(canvasTarget("genre", rows)?.id, "h");
  });

  test("gives the same pick for the same rows, whatever their order", () => {
    const rows = [
      song("b", "Same length", { hasLyrics: true }),
      song("a", "Same length", { hasLyrics: true }),
      song("c", "Same length"),
      group("album", "z", 5),
      group("album", "y", 5),
    ];
    const reversed = [...rows].reverse();
    for (const rule of rules) {
      assert.deepEqual(canvasTarget(rule, rows), canvasTarget(rule, reversed), rule);
    }
    assert.equal(canvasTarget("plain-song", rows)?.id, "a");
    assert.equal(canvasTarget("lyrics-song", rows)?.id, "a");
    assert.equal(canvasTarget("longest-title-song", rows)?.id, "a");
    assert.equal(canvasTarget("album", rows)?.id, "y");
  });
});
