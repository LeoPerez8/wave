import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

// Load on first use (docs/spec.md, Performance rules): what the first screen
// doesn't need is required when it's first used. Metro's inline requires make
// an import load where its binding is first read, so these guards check that
// the startup path reads no binding of what it should load later.

const app = join(import.meta.dirname, "..", "..");
const src = join(app, "src");
const read = (path: string): string => readFileSync(join(src, path), "utf8");

/** The module specifiers [source] imports at its top level, type-only imports left out. */
const imports = (source: string): string[] =>
  [...source.matchAll(/^import\s+(?!type\s)[^;]*?from\s+"([^"]+)";/gms)].map((match) => match[1]!);

test("Metro inlines requires, so an import loads where it's first used", async () => {
  const require = createRequire(import.meta.url);
  const config = require(join(app, "metro.config.js")) as {
    transformer: { getTransformOptions: (...args: unknown[]) => Promise<unknown> };
  };
  const options = (await config.transformer.getTransformOptions([], {}, () => {})) as {
    transform: { inlineRequires: boolean };
  };
  assert.equal(options.transform.inlineRequires, true);
});

test("the root layout mounts the share, cropper and picker hosts, not their screens", () => {
  const root = imports(read("app/_layout.tsx"));
  for (const heavy of [
    "@/share/SongSharePreview",
    "@/library/PhotoCropper",
    "@/library/YtLibraryPicker",
  ]) {
    assert.ok(!root.includes(heavy), `the root layout imports ${heavy}`);
  }
});

test("Now Playing draws without Skia and mounts the lyrics card's host, not its preview", () => {
  const nowPlaying = readdirSync(join(src, "nowPlaying"))
    .filter((name) => name.endsWith(".tsx") || name.endsWith(".ts"))
    .map((name) => [name, imports(read(`nowPlaying/${name}`))] as const);
  for (const heavy of ["@shopify/react-native-skia", "@/share/LyricCardPreview"]) {
    const importers = nowPlaying.filter(([, from]) => from.includes(heavy)).map(([name]) => name);
    assert.deepEqual(importers, [], `nowPlaying/ imports ${heavy}`);
  }
});

test("the Library's layer build leaves its upkeep for after the first screen settles", () => {
  const store = read("library/LibraryStore.ts");
  const make = store.slice(
    store.indexOf("const make = Effect.gen"),
    store.indexOf("return LibraryStore.of("),
  );
  assert.ok(make.length > 0, "LibraryStore's make moved: update this guard");
  // Each subject's part runs as the layer builds too, up to the operations it returns.
  const subjects = [...store.matchAll(/\.\.\.(\w+Store)\(/g)].map(([, name]) => {
    const source = read(`library/${name}.ts`);
    const part = source.slice(source.indexOf(`export const ${name} = `));
    const end = part.indexOf("\n  return {\n");
    assert.ok(end > 0, `${name} moved: update this guard`);
    return part.slice(0, end);
  });
  assert.ok(subjects.length > 0, "LibraryStore joins no subject: update this guard");
  // An effect only runs when asked: the taste store's two hold the upkeep.
  const onBuild = [make, ...subjects]
    .join("\n")
    .replace(/\n  const (?:watchTaste|startupUpkeep) = Effect\.[\s\S]*?\n  \}\);\n/g, "\n");
  // Relinking credits and keying recordings and titles stay in the opening, which reads them
  // (docs/performance/1359-emulator-block-check.md).
  for (const step of [
    "watchTasteSources",
    "keyFollowArtists",
    "keyPlaylistMatchTitles",
    // A backlog of 14,684 playlist entries held Home's first frame for 22 s.
    "linkPlaylistItemSongs",
  ])
    assert.doesNotMatch(
      onBuild,
      new RegExp(`\\b${step}\\b`),
      `${step} runs while the layer builds`,
    );
  assert.match(read("app/_layout.tsx"), /afterFirstSettled\("libraryUpkeep", runLibraryUpkeep\)/);
});

test("the downloads' resume and the background fill leave no Library-sized step to one task (#1453)", () => {
  // The resume's finder is built in slices before its first use: built there, it held the
  // thread for the whole Library in `startup downloads`.
  const downloads = read("ytmusic/YtDownloads.ts");
  assert.doesNotMatch(downloads, /\bcurrentLibraryFinder\(/);
  for (const resume of ["forgetSettledFailures", "requeueThrottledFailures"]) {
    const body = downloads.slice(downloads.indexOf(`const ${resume} = `));
    const step = body.slice(0, body.indexOf("\n};\n"));
    assert.match(step, /await freeTurn\(RESUME_WORK\)/, `${resume} starts on a free turn`);
    assert.match(step, /currentLibraryFinderInSlices\(RESUME_WORK\)/, `${resume}'s finder`);
  }
  // The fill indexes what it read in slices, and names them.
  const input = read("library/backgroundFillInput.ts");
  assert.match(input, /runSteps\(\s*indexFillPlaylistsSteps\(/);
  assert.doesNotMatch(input, /\bindexFillPlaylists\(/);
  assert.match(read("library/backgroundFill.ts"), /namedWork\(FILL_WORK\)/);
});

test("Search's screen is built hidden in idle time, so its first tap shows a kept tab (#1438)", () => {
  // A first tap that builds Search held the thread 100–500 ms with a scan running; warmed, it
  // shows a kept tab. Since #1607 the prebuilder warms it first, in its own startup slot, and the
  // bar's other tabs and Settings after it, each on a quiet turn. Every build is a transition,
  // so a touch in the meantime goes first.
  const layout = read("app/_layout.tsx");
  const start = layout.indexOf('afterFirstSettled("prebuiltDestinations"');
  assert.ok(start >= 0, "nothing is built ahead after startup");
  assert.match(layout.slice(start, start + 200), /startPrebuiltDestinations\(\)/);
  // Before the scan, so the first build doesn't share the thread with it.
  assert.ok(
    start < layout.indexOf('afterFirstSettled(\n        "scan"'),
    "warm Search before the scan",
  );
  const wiring = read("chrome/prebuiltDestinations.ts");
  assert.match(wiring, /startTransition\(\(\) => warmTabScreen\(step\.tab\)\)/);
  assert.match(wiring, /startTransition\(\(\) => router\.prefetch\(/);
  // Later steps wait for Home's quiet on a weak phone (#1593), never between taps.
  assert.match(wiring, /homeWork\.quietTurn/);
});

test("Settings' account reads run when it shows, not when it's built ahead (#1607)", () => {
  // A preloaded screen isn't focused: reads in a focus effect wait for the push that shows it.
  const summary = read("settings/accountsSummary.ts");
  const focus = summary.indexOf("useFocusEffect(");
  assert.ok(focus >= 0, "the account reads run on focus");
  const reads = [
    "askYtMusic((ytMusic) => ytMusic.session)",
    "WaveAccount.session()",
    "askSpotify((account) => account.session)",
  ];
  for (const call of reads) {
    const at = summary.indexOf(call);
    assert.ok(at > focus, `${call} runs in the focus effect`);
    assert.equal(summary.indexOf(call, at + 1), -1, `${call} runs nowhere else`);
  }
});

test("mood features are read only for a session with a mood, never on Home's start (#1532)", () => {
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (path) => /\.tsx?$/.test(path) && !path.includes(".test."),
  );
  let reads = 0;
  for (const path of files) {
    const source = read(path);
    for (const match of source.matchAll(
      /\.(djMoodFeatures|djCatalogMoodFeatures|djLibraryMoodFeatures)\(/g,
    )) {
      reads++;
      // The read sits in the empty-mood branch's other arm: `mood.length === 0 ? new Map() : …`.
      const before = source.slice(Math.max(0, match.index - 240), match.index);
      assert.match(
        before,
        /mood \?\? \[\]\)?\.length === 0|moods?\.length === 0/,
        `${path} reads ${match[1]} without a mood`,
      );
    }
  }
  assert.ok(reads >= 5, "the DJ's and the stand-ins' mood reads were found");
});

test("Home's DJ card reads the Wave account only when it's left in Jam (#1607)", () => {
  // The card is on Home, so an account read there runs on every start; it shows the owner's
  // photo only in Jam, so DJ mode reads nothing.
  assert.match(read("home/DjCard.tsx"), /usePersonLook\(jam !== null\)/);
  assert.match(read("dj/jamPersonLook.ts"), /useOwnAccount\(wanted\)/);
  const own = read("sync/ownAccount.ts");
  const effect = own.slice(own.indexOf("useEffect("));
  assert.ok(
    effect.indexOf("if (!wanted) return;") >= 0 &&
      effect.indexOf("if (!wanted) return;") < effect.indexOf("WaveAccount.session()"),
    "the account is read only while wanted",
  );
});

test("background release-date lookups start after the first screen settles", () => {
  const services = read("services.ts");
  assert.match(
    services,
    /if \(by === "app"\) afterFirstSettled\("releaseDates", startReleaseDates\);/,
  );
});
