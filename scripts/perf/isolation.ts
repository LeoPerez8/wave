// Run in a clean, exclusively held lane, at the measured experimental revision.
// node scripts/perf/isolation.ts <arm> [timing|stall|bytes|download] [out.json executable ...args]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const baseline = "5df9301322df4819805af1a37fcf30ad919f8b70";
const mobile = "apps/mobile/src/";
const tabs = mobile + "chrome/tabScreens.tsx";
const sourcesBefore = {
  "old-search": ["search/searchIndex.ts", "search/useLocalResults.ts", "library/libraryChanges.ts"]
    .map((p) => mobile + p)
    .concat(["packages/core/src/search.ts", "packages/core/src/searchCatalog.ts"]),
  "old-dates": [
    "library/releaseAnswerStore.ts",
    "library/releaseAnswers.ts",
    "library/sqliteDriver.ts",
  ].map((p) => mobile + p),
  "old-threshold": [mobile + "native/NativeVisibilitySurface.tsx"],
};
const arms = [
  "react",
  "tabs",
  "library",
  "menus",
  "list",
  "detail",
  "shows",
  "magic",
  "home",
  "old-related",
  ...Object.keys(sourcesBefore),
  "log-off",
  "log-today",
  "combined",
];
type Change = { path: string; before: string; after: string };
type Source = { path: string; from?: string; replace?: readonly [string, string] };

/** A single integration revision, varying only the factor under test. */
export function isolatedArm(name: string, mode = "timing") {
  if (!arms.includes(name)) throw new Error("Unknown arm. Choose " + arms.join(", "));
  if (!["timing", "stall", "bytes", "download"].includes(mode))
    throw new Error("Expected timing, stall, bytes or download");
  const sources: Source[] = [];
  if (mode === "download")
    sources.push(
      {
        path: "apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/download/AndroidDownloads.kt",
        replace: [
          "private val ytAudio by lazy { YtAudioDownload(ytStreams) }",
          readFileSync(new URL("fixtureStreams.kt.txt", import.meta.url), "utf8").trim(),
        ],
      },
      {
        path: mobile + "ytmusic/YtDownloads.ts",
        replace: [
          "const saved = yield* optional(store.savedLyrics(song.videoId));",
          `if (song.videoId === "WaveLab2254") return { ...ytDownloadTags(song, null, null, null), releaseDate: null };
    const saved = yield* optional(store.savedLyrics(song.videoId));`,
        ],
      },
      {
        path: mobile + "services.ts",
        replace: [
          'afterFirstSettled("downloads", () => startDownloads(true));',
          `afterFirstSettled("downloads", () => {
      startDownloads(true);
      (require("@/ytmusic/YtDownloads") as typeof import("@/ytmusic/YtDownloads")).downloadYtSong({
        videoId: "WaveLab2254", title:"Transfer 2254", artists:["Lab"], album:null, albumId:null,
        durationMs:180000, artworkUrl:null, explicit:false, videoType:"MUSIC_VIDEO_TYPE_ATV"
      });
    });`,
        ],
      },
    );
  // What the speed log costs (#3390): everything else as in "combined", which has the log of every
  // other build.
  const speedLog = name === "log-off" ? "off" : name === "log-today" ? "today" : "new";
  const active = (...names: string[]) =>
    name === "combined" || speedLog !== "new" || names.includes(name);
  if (!active("library"))
    sources.push({
      path: tabs,
      replace: [
        "library: ComponentType | null = nativeTabs ? NativeLibrary : null,",
        "library: ComponentType | null = null,",
      ],
    });
  if (name === "old-related")
    sources.push({
      path: mobile + "nowPlaying/NowPlayingSheet.tsx",
      replace: ["item !== null && related.panel && (", "item !== null && relatedShowing && ("],
    });
  if (name === "list")
    sources.push({
      path: mobile + "library/PlaylistItems.tsx",
      replace: ['process.env.EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT === "1"', "false"],
    });
  if (name === "magic" || name === "shows")
    sources.push({
      path: mobile + (name === "magic" ? "app/(tabs)/index.tsx" : "home/HomeSection.tsx"),
      replace: ['process.env.EXPO_PUBLIC_WAVE_NATIVE_HOME === "1"', "false"],
    });
  if (Object.hasOwn(sourcesBefore, name))
    for (const path of sourcesBefore[name as keyof typeof sourcesBefore])
      sources.push({ path, from: baseline });
  return {
    name,
    mode,
    sources,
    env: {
      EXPO_PUBLIC_WAVE_PERF: "1",
      EXPO_PUBLIC_WAVE_PERF_STALL_MS: mode === "stall" ? "250" : "0",
      EXPO_PUBLIC_WAVE_PERF_PAYLOAD_BYTES: mode === "bytes" ? "1" : "0",
      EXPO_PUBLIC_WAVE_TABS: name === "react" ? "js-switch" : "ui-switch",
      EXPO_PUBLIC_WAVE_NATIVE_HOME: active("magic", "shows", "home") ? "1" : "0",
      EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT: active("list", "detail") ? "1" : "0",
      EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST: "0",
      EXPO_PUBLIC_WAVE_NATIVE_MENUS: active("menus") ? "1" : "0",
      EXPO_PUBLIC_WAVE_SPEED_LOG: speedLog,
    },
  };
}

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trimEnd();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function materialize({ path, replace, from }: Source): Change {
  const before = readFileSync(path, "utf8");
  let after;
  if (from)
    after = execFileSync("git", ["show", from + ":" + path], {
      encoding: "utf8",
      windowsHide: true,
    });
  else if (replace && before.split(replace[0]).length === 2) after = before.replace(...replace);
  else throw new Error("Expected one substitution in " + path);
  if (before.replaceAll("\r\n", "\n") === after.replaceAll("\r\n", "\n"))
    throw new Error("No change in " + path);
  return { path, before, after };
}

export function withReplacements(changes: Change[], run: () => void) {
  const applied: Change[] = [];
  const conflicts: string[] = [];
  let failure: { error: unknown } | undefined;
  try {
    for (const change of changes) {
      if (readFileSync(change.path, "utf8") !== change.before)
        throw new Error("Source changed: " + change.path);
      writeFileSync(change.path, change.after);
      applied.push(change);
    }
    run();
  } catch (error) {
    failure = { error };
  } finally {
    for (const { path, before, after } of applied.toReversed()) {
      try {
        if (readFileSync(path, "utf8") === after) writeFileSync(path, before);
        else conflicts.push(path);
      } catch {
        conflicts.push(path);
      }
    }
  }
  const message = "Source changed during build, inspect " + conflicts.join(", ");
  if (failure && conflicts.length) throw new AggregateError([failure.error], message);
  if (failure) throw failure.error;
  if (conflicts.length) throw new Error(message);
}

function main() {
  const [, , name = "", mode = "timing", receipt, command, ...args] = process.argv;
  const arm = isolatedArm(name, mode);
  const changes = arm.sources.map(materialize);
  const plan = {
    ...arm,
    commit: git("rev-parse", "HEAD"),
    sources: changes.map(({ path, before, after }) => ({
      path,
      before: sha(before),
      after: sha(after),
    })),
  };
  if (!receipt && !command) return console.log(JSON.stringify(plan, null, 2));
  if (!receipt || !command)
    throw new Error("Expected both a new receipt path and a bundler command");
  if (existsSync(receipt)) throw new Error("Use a new receipt path");
  if (args[0] === "scripts/perf/lab-repack.sh") {
    const [, baseFile, baseApk] = args;
    if (!baseFile || !baseApk) throw new Error("Expected a native build receipt and APK");
    const base = JSON.parse(readFileSync(baseFile, "utf8"));
    if (
      base.args?.[0] !== "scripts/perf/lab-x86.sh" ||
      base.args[1] !== baseApk ||
      !/^[a-f0-9]{40}$/.test(base.commit)
    )
      throw new Error("Expected the original native build's APK path");
    checkNativeBase(
      base,
      plan.commit,
      arm,
      () =>
        git(
          "diff",
          "--name-only",
          base.commit,
          plan.commit,
          "--",
          "apps",
          "packages",
          "pnpm-lock.yaml",
          "scripts/perf/labActivity.ts",
          "scripts/perf/fixtureStreams.kt.txt",
        ) === "",
    );
  }
  const lock = git("rev-parse", "--git-path", "perf-arm.lock");
  const fd = openSync(lock, "wx");
  try {
    if (git("status", "--porcelain")) throw new Error("Use a clean lane");
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("EXPO_PUBLIC_WAVE_")),
    );
    withReplacements(changes, () =>
      execFileSync(command, args, {
        env: { ...env, ...arm.env, EXPO_PUBLIC_WAVE_COMMIT: plan.commit },
        windowsHide: true,
        stdio: "inherit",
      }),
    );
    writeFileSync(receipt, JSON.stringify({ ...plan, command, args }, null, 2) + "\n", {
      flag: "wx",
    });
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();

export function checkNativeBase(
  base: { commit: string; mode: string },
  revision: string,
  arm: { mode: string },
  sameCode = () => false,
) {
  if (base.commit !== revision && !sameCode()) throw new Error("Mismatched application revision");
  if ((base.mode === "download") !== (arm.mode === "download"))
    throw new Error("Different native download source");
}
